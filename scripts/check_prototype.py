"""Headless check of dist/itinera-prototype.html (Phase 0).

    python3 scripts/check_prototype.py [--shots DIR]

Drives the three sample routes in headless Chrome at 1280 px and 400 px and
checks: no console errors or page errors; the Lisbon plans show the spec's
numbers; changing the flight or stay updates the total; links open in a new
tab on the sample sites; no "package"/"bundle" text; no page-wide horizontal
overflow on a phone. Prints one line per check and exits 1 on any failure.
Needs: playwright for Python and a Chrome/Chromium binary.
"""
import pathlib
import re
import shutil
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = (ROOT / "dist" / "itinera-prototype.html").as_uri()
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
CHROME = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail and not ok else ''}")


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def start(page, starter):
    page.goto(PAGE)
    page.get_by_role("button", name=starter).click()
    page.get_by_role("button", name="Plan it →").click()
    page.wait_for_selector("h2:has-text('Got it'), h2:has-text(\"Here's your trip\")")


def find_plans(page):
    page.get_by_role("button", name="Find plans →").click()
    page.wait_for_url(re.compile(r"#/plans$"), timeout=8000)
    page.wait_for_selector("main h2")


def comparison_totals(page):
    return [c.inner_text().split("\n")[0].strip() for c in page.locator("table.cmp tbody tr").first.locator("td").all()]


def run(width):
    tag = f"[{width}px]"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": width, "height": 900})
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        external = []
        page.on("request", lambda r: external.append(r.url) if not r.url.startswith(("file:", "data:", "https://fonts.googleapis.com", "https://fonts.gstatic.com")) else None)

        # --- Seattle → Lisbon: question, three plans, swaps, book ---------------
        page.goto(PAGE)
        shot(page, f"{width}-1-home")
        start(page, "Seattle to Lisbon, early October →")
        check(f"{tag} Lisbon read-back asks one question", page.locator("main h2").inner_text() == "Got it. One quick question.")
        chips = page.locator(".heard .chip").all_inner_texts()
        check(f"{tag} chips show route, guesses and defaults", any("Seattle → Lisbon" in c for c in chips) and any("Prefer no overnight flights" in c for c in chips), str(chips))
        shot(page, f"{width}-2-trip")
        page.get_by_role("button", name="Oct 4 – 11").click()
        check(f"{tag} answering the question gives Here's your trip.", page.locator("main h2").inner_text() == "Here's your trip.")
        find_plans(page)
        check(f"{tag} three plans titled", page.locator("main h2").inner_text() == "Three good ways to go.")
        totals = comparison_totals(page)
        check(f"{tag} Lisbon totals $2,613 / $2,719 / $3,089", totals == ["$2,613", "$2,719", "$3,089"], str(totals))
        body = page.locator("main").inner_text()
        check(f"{tag} overnight fallback note shown", "No daytime flights on this route; showing overnight options." in body)
        check(f"{tag} why-this-one cells", "+$106: 4 h 15 m less travel" in body and "+$476: 10 min closer to Chiado" in body)
        check(f"{tag} prices labeled sample", "Sample data" in body)
        shot(page, f"{width}-3-plans")

        page.get_by_role("link", name="Open plan").first.click()
        page.wait_for_selector("#tot")
        check(f"{tag} plan total $2,613", page.locator("#tot").inner_text() == "$2,613")
        check(f"{tag} journey table has 7 rows", page.locator("table.itin tbody tr").count() == 7)
        check(f"{tag} sources say Sample data, not real prices", page.locator("#fT").inner_text().count("Sample data, not real prices") >= 1)
        page.get_by_role("button", name="Show the Fastest plan's flight").click()
        page.locator("#fT [data-choose]").first.click()
        check(f"{tag} choosing the Fastest flight updates total to $2,719", page.locator("#tot").inner_text() == "$2,719")
        check(f"{tag} change note", page.locator("#chg").inner_text() == "+$106 vs. Cheapest good · the other part is unchanged", page.locator("#chg").inner_text())
        check(f"{tag} flight is now Air Canada, stay unchanged",
              "Air Canada" in page.locator("#fT tbody.cur").inner_text() and "Casa Graça" in page.locator("#hT tbody.cur").inner_text())
        page.get_by_role("button", name="Show the Best located plan's stay").click()
        page.locator("#hT [data-choose]").first.click()
        check(f"{tag} choosing the Best located stay updates total to $3,195", page.locator("#tot").inner_text() == "$3,195")
        check(f"{tag} both parts changed: no 'other part is unchanged'", page.locator("#chg").inner_text() == "+$582 vs. Cheapest good", page.locator("#chg").inner_text())
        page.get_by_role("button", name="Book →").click()
        page.wait_for_timeout(600)  # let the drawer finish opening before the screenshot
        book = page.locator("#book")
        links = book.locator("a").all()
        check(f"{tag} book drawer: flight first, two links", len(links) == 2 and book.locator("tbody tr").first.inner_text().startswith("Flight"))
        shot(page, f"{width}-4-plan")

        all_links = page.locator(".panel a.ext").all()
        bad = [a.get_attribute("href") for a in all_links
               if a.get_attribute("target") != "_blank" or "noopener" not in (a.get_attribute("rel") or "")
               or not re.match(r"https://(faresite|staysite)\.example/", a.get_attribute("href") or "")]
        check(f"{tag} every row/book link opens a new tab on the sample source", len(all_links) >= 4 and not bad, str(bad))
        texts = " ".join(a.inner_text() for a in all_links)
        check(f"{tag} no Compare-on links", "Compare on" not in texts)

        page.go_back()
        page.wait_for_url(re.compile(r"#/plans$"))
        check(f"{tag} Back returns to the plans", page.locator("main h2").inner_text() == "Three good ways to go.")

        # --- AC28b: traveler sets No overnight flights → no plans + relaxation ---
        page.goto(PAGE + "#/")
        start(page, "Seattle to Lisbon, early October →")
        page.get_by_role("button", name="Oct 4 – 11").click()
        page.get_by_role("button", name="More options").click()
        sw = page.locator('[data-switch="no_overnight"]')
        sw.click()  # inferred on → set off
        page.locator('[data-switch="no_overnight"]').click()  # set on: now a hard choice
        find_plans(page)
        body = page.locator("main").inner_text()
        check(f"{tag} AC28b: set toggle → no plan, blocking named",
              "No plan passes every check." in body and "No overnight flights ruled out every flight." in body, body[:200])
        check(f"{tag} AC28b: relaxation 'Allow overnight flights' from $2,613", re.search(r"Allow overnight flights\s+3\s+\$2,613", body) is not None)

        # --- Denver → Mexico City: one plan ------------------------------------
        start(page, "Denver to Mexico City, solo →")
        check(f"{tag} Denver asks which week in March", "Which week in March?" in page.locator("main").inner_text())
        page.locator(".q .seg button").first.click()
        find_plans(page)
        body = page.locator("main").inner_text()
        check(f"{tag} Denver: one good way to go, $724", page.locator("main h2").inner_text() == "One good way to go." and comparison_totals(page) == ["$724"], str(comparison_totals(page)))
        check(f"{tag} Denver: fewer-plans notes", "No faster flight saves 2 hours or more." in body)

        # --- Boston → Osaka: no plan, relax, three plans ------------------------
        start(page, "Boston to Osaka, family of four →")
        find_plans(page)
        body = page.locator("main").inner_text()
        check(f"{tag} Osaka: Nonstop only ruled out every flight", "Nonstop only ruled out every flight." in body)
        shot(page, f"{width}-5-noplan")
        page.get_by_role("button", name="Try this").first.click()
        page.wait_for_url(re.compile(r"#/plans$"), timeout=8000)
        page.wait_for_selector("table.cmp")
        check(f"{tag} Osaka after 'Allow 1 stop': $4,775 / $5,635 / $5,391", comparison_totals(page) == ["$4,775", "$5,635", "$5,391"], str(comparison_totals(page)))

        # --- Page-wide checks ----------------------------------------------------
        for hash_ in ["#/how", "#/about"]:
            page.goto(PAGE + hash_)
        text_everywhere = page.locator("body").inner_text()
        check(f"{tag} no 'package'/'bundle' wording", not re.search(r"package|bundle", text_everywhere, re.I))
        if width <= 640:
            page.goto(PAGE)
            start(page, "Seattle to Lisbon, early October →")
            page.get_by_role("button", name="Oct 4 – 11").click()
            find_plans(page)
            over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            check(f"{tag} no page-wide horizontal scroll on plans", over <= 1, f"overflow {over}px")
            page.get_by_role("link", name="Open plan").first.click()
            page.wait_for_selector("#tot")
            over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            check(f"{tag} no page-wide horizontal scroll on plan", over <= 1, f"overflow {over}px")

        check(f"{tag} no requests beyond the page and Google Fonts", not external, str(external[:5]))
        font_errors = [e for e in errors if "fonts.g" in e]
        other_errors = [e for e in errors if "fonts.g" not in e]
        check(f"{tag} no console or page errors", not other_errors, "; ".join(other_errors[:5]))
        if font_errors:
            print(f"NOTE  {tag} Google Fonts could not load here (offline sandbox?): {font_errors[0][:120]}")
        browser.close()


for w in (1280, 400):
    run(w)
passed = sum(results)
print(f"\n{passed} passed, {len(results) - passed} failed")
sys.exit(0 if passed == len(results) else 1)
