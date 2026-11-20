"""Headless check of the Itinera page.

    python3 scripts/check_prototype.py [--shots DIR] [--url http://localhost:3100/]

Default: the Phase 0 file dist/itinera-prototype.html. With --url: the Phase 1
Next.js app running locally (`npm run build && npm start`), which must have
paid calls off so it serves the same sample data.

Drives the three sample routes in headless Chrome at 1280 px and 400 px and
checks: no console errors or page errors; the Lisbon plans show the spec's
numbers; changing the flight or stay updates the total; links open in a new
tab on the sample sites; no "package"/"bundle" text; no page-wide horizontal
overflow on a phone. Prints one line per check and exits 1 on any failure.
Needs: playwright for Python and a Chrome/Chromium binary (Google Chrome on a
Mac is found too; otherwise Playwright's own Chromium is used).

Updated in loop 3 (D-25) to the loop-1 copy ("Lowest price", "Three ways to
go.", "See this plan →", "Swap in …") and the 2-tap flow: the answer to the
last question starts the search, and a brief with nothing to ask, guess or
flag (Osaka) goes straight to it. Also checks the loop-3 items (PM-3, PM-4,
D-3, D-4, D-5). Copy owned by the loop-2 build (the R20 "why only N" suffix)
is checked by its prefix only.
"""
import pathlib
import re
import shutil
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = sys.argv[sys.argv.index("--url") + 1] if "--url" in sys.argv else (ROOT / "dist" / "itinera-prototype.html").as_uri()
ORIGIN = re.match(r"(https?://[^/]+)", PAGE).group(1) if PAGE.startswith("http") else "file:"
SHOTS = pathlib.Path(sys.argv[sys.argv.index("--shots") + 1]) if "--shots" in sys.argv else None
MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
CHROME = (shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
          or (MAC_CHROME if pathlib.Path(MAC_CHROME).exists() else None))

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  — ' + detail if detail and not ok else ''}")


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)


def start(page, starter):
    """Home → a sample sentence → "Plan it →". Lands on Check your trip, or straight on the search."""
    page.goto(PAGE)
    page.get_by_role("button", name=starter).click()
    page.get_by_role("button", name="Plan it →").click()
    page.wait_for_url(re.compile(r"#/(trip|search|plans)$"), timeout=8000)
    page.wait_for_selector("main h2")


def wait_plans(page):
    """The search runs by itself after the last answer (loop-1 flow); wait for the Plans page."""
    page.wait_for_url(re.compile(r"#/plans$"), timeout=8000)
    page.wait_for_selector("main h2")
    page.wait_for_timeout(300)


def pick_dates(page, start):
    """The dates question's date panel (decision #55): Pick exact dates → tap the start
    (the end is proposed at start + nights) → "Find plans →" starts the search."""
    page.locator("#dpInline .dp-exact").click()
    page.locator(f'#dpInline [data-day="{start}"]').click()
    page.locator("#dpInline [data-use]").click()
    wait_plans(page)


def answer(page, label):
    """Tap a question answer; the last answer starts the search (tap 2 of 2)."""
    page.get_by_role("button", name=label).click()
    wait_plans(page)


def comparison_totals(page):
    return [c.inner_text().split("\n")[0].strip() for c in page.locator("table.cmp tbody tr").first.locator("td").all()]


def run(width):
    tag = f"[{width}px]"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"]) if CHROME else p.chromium.launch()
        ctx = browser.new_context(viewport={"width": width, "height": 900})
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text} @ {m.location.get('url', '')}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("response", lambda r: errors.append(f"HTTP {r.status}: {r.url}") if r.status >= 400 and "fonts.g" not in r.url else None)
        external = []
        page.on("request", lambda r: external.append(r.url) if not r.url.startswith(("file:", "data:", ORIGIN, "https://fonts.googleapis.com", "https://fonts.gstatic.com")) else None)

        # --- Seattle → Lisbon: question, three plans, swaps, book ---------------
        page.goto(PAGE)
        shot(page, f"{width}-1-home")
        start(page, "Seattle to Lisbon, early October →")
        check(f"{tag} Lisbon read-back asks one question", page.locator("main h2").inner_text() == "One thing to check.")
        chips = page.locator(".heard .chip").all_inner_texts()
        check(f"{tag} chips show route, guesses and defaults", any("Seattle → Lisbon" in c for c in chips) and any("Prefer no overnight flights" in c for c in chips), str(chips))
        shot(page, f"{width}-2-trip")
        pick_dates(page, "2027-10-04")
        check(f"{tag} 2 taps: answering the week starts the search", page.url.endswith("#/plans"))
        check(f"{tag} three plans titled", page.locator("main h2").inner_text() == "Three ways to go.")
        heads = page.locator("table.cmp thead th.pc").all_inner_texts()
        names = [h.split("\n")[0] for h in heads]
        check(f"{tag} plan names: Lowest price, Fastest, Best located", names == ["Lowest price", "Fastest", "Best located"], str(names))
        check(f"{tag} R30: headers say what differs",
              [h.split("\n")[1:] for h in heads] == [[], ["Other flight, same stay"], ["Same flight, other stay"]], str(heads))
        check(f"{tag} R32: price key line under the table", page.locator(".pricekey").inner_text().startswith("Seen: a price saved from the site"))
        check(f"{tag} D-16: '16 h 00 m back' in the comparison", "14 h 05 m out · 16 h 00 m back" in page.locator("table.cmp").inner_text())
        totals = comparison_totals(page)
        check(f"{tag} Lisbon totals $2,492 / $2,598 / $2,900 (stay Oct 5 – 11)", totals == ["$2,492", "$2,598", "$2,900"], str(totals))
        body = page.locator("main").inner_text()
        check(f"{tag} overnight fallback note shown", "No daytime flights on this route; showing overnight options." in body)
        check(f"{tag} why-this-one cells", "+$106: 4 h 15 m less travel" in body and "+$408: 10 min closer to Chiado" in body)
        check(f"{tag} prices labeled sample", "Sample data" in body)
        shot(page, f"{width}-3-plans")

        if width <= 640:
            hint, table = page.locator("#cmpHint"), page.locator("#cmpScroll")
            check(f"{tag} D-4: swipe hint visible directly above the comparison",
                  hint.is_visible() and hint.bounding_box()["y"] < table.bounding_box()["y"])
            check(f"{tag} D-4: right-edge fade while the table can scroll", "more" in (table.get_attribute("class") or ""))
            table.evaluate("e => { e.scrollLeft = e.scrollWidth; e.dispatchEvent(new Event('scroll')); }")
            page.wait_for_timeout(100)
            check(f"{tag} D-4: no fade at the end of the table", "more" not in (table.get_attribute("class") or ""))
        else:
            check(f"{tag} D-4: no swipe hint when the table fits", not page.locator("#cmpHint").is_visible())
        cls_cell = page.locator("table.cmp tr", has=page.locator("th", has_text="Hotel class")).locator("td").nth(2)
        check(f"{tag} D-3: class cell '4★' with the source as a subline",
              cls_cell.inner_text().split("\n")[0] == "4★" and cls_cell.locator("small").inner_text() == "as listed on StaySite", cls_cell.inner_text())

        page.get_by_role("link", name="See this plan →").first.click()
        page.wait_for_selector("#tot")
        check(f"{tag} plan total $2,492", page.locator("#tot").inner_text() == "$2,492")
        # Polish 4 (P4-2): the header line is now the trip strip (When / Who / Stay / Getting there).
        meta = page.locator(".pbody .tripstrip").inner_text()
        check(f"{tag} AC32: trip strip says 2 adults and 6 nights at the stay",
              "2 adults" in meta and "6 nights at the stay" in meta and "Getting there" in meta, meta)
        check(f"{tag} AC32: stay column head says 6 nights", "6 nights, incl. taxes" in page.locator("#hT thead").inner_text())
        check(f"{tag} AC32: journey says 'Check-in from 2:00 pm · 6 nights.'", "Check-in from 2:00 pm · 6 nights." in page.locator("table.itin").inner_text())
        if width <= 640:
            first = page.locator("table.itin tbody tr").nth(1)
            check(f"{tag} D-23: phone journey row reads 'Mon Oct 4 · 7:05 am' with no Time label",
                  first.locator("td.head").inner_text().strip() == "Mon Oct 4 · 7:05 am" and not first.locator("td.time").is_visible(),
                  first.inner_text())
            ext = page.locator(".panel a.ext").first
            h = page.evaluate("e => getComputedStyle(e, '::after').height", ext.element_handle())
            check(f"{tag} D-13: text links have a 44 px tap area", h == "44px", h)
        src = page.locator("#fT tbody.cur td").nth(6)
        check(f"{tag} D-02: source cell has a Sample tag, no per-row 'Sample link'",
              src.locator(".stag").count() == 1 and "Sample link" not in page.locator(".panel").inner_text())
        check(f"{tag} journey table has 7 rows", page.locator("table.itin tbody tr").count() == 7)
        page.get_by_role("button", name="Swap in the Fastest plan's flight").click()
        page.locator("#fT [data-choose]").first.click()
        check(f"{tag} choosing the Fastest flight updates total to $2,598", page.locator("#tot").inner_text() == "$2,598")
        check(f"{tag} D-03: header becomes 'Your plan' after a swap", page.locator(".ph span").first.inner_text() == "Your plan")
        check(f"{tag} change note", page.locator("#chg").inner_text() == "+$106 vs. Lowest price · the other part is unchanged", page.locator("#chg").inner_text())
        check(f"{tag} flight is now Air Canada, stay unchanged",
              "Air Canada" in page.locator("#fT tbody.cur").inner_text() and "Casa Graça" in page.locator("#hT tbody.cur").inner_text())
        page.get_by_role("button", name="Swap in the Best located plan's stay").click()
        page.locator("#hT [data-choose]").first.click()
        check(f"{tag} choosing the Best located stay updates total to $3,006", page.locator("#tot").inner_text() == "$3,006")
        check(f"{tag} both parts changed: no 'other part is unchanged'", page.locator("#chg").inner_text() == "+$514 vs. Lowest price", page.locator("#chg").inner_text())
        toggle = page.locator('[data-alts="fT"]').inner_text()
        check(f"{tag} D-04: toggle reads 'Swap in another plan's flight' when rows come from 2 plans", toggle == "Swap in another plan's flight", toggle)
        stay_class = page.locator("#hT tbody.cur td").nth(1)
        check(f"{tag} D-3: Stay table class cell '4★' + 'as listed on StaySite'",
              stay_class.inner_text().split("\n")[0] == "4★" and stay_class.locator("small").inner_text() == "as listed on StaySite", stay_class.inner_text())
        book_text = page.locator("#book").inner_text()
        check(f"{tag} AC32: Book row says Second, for Oct 5 – 11", "Second, for Oct 5 – 11" in book_text)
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
        check(f"{tag} D-14: the swap announcement is cleared on leaving the plan", page.locator("#announce").inner_text() == "")
        check(f"{tag} Back returns to the plans", page.locator("main h2").inner_text() == "Three ways to go.")

        # --- AC28b: traveler sets No overnight flights → no plans + relaxation ---
        # The week answer starts the search, so set the switch first.
        page.goto(PAGE + "#/")
        start(page, "Seattle to Lisbon, early October →")
        page.get_by_role("button", name="More options").click()
        sw = page.locator('[data-switch="no_overnight"]')
        sw.click()  # inferred on → set off
        page.locator('[data-switch="no_overnight"]').click()  # set on: now a hard choice
        bags = page.locator(".switch", has=page.locator('[data-switch="checked_bags"]'))
        check(f"{tag} D-5: a week-long trip shows Checked bag On, assumed",
              bags.locator(".st").inner_text() == "On · assumed for a week or more"
              and page.locator('[data-switch="checked_bags"]').get_attribute("aria-checked") == "true", bags.inner_text())
        page.locator('[data-switch="checked_bags"]').click()
        defaults = page.locator("[data-defaults]").inner_text()
        check(f"{tag} D-5: switching it off → Off, and the Assumed chip drops the checked bag",
              bags.locator(".st").inner_text() == "Off" and "checked bag" not in defaults, defaults)
        page.locator('[data-switch="checked_bags"]').click()  # back on, as before
        pick_dates(page, "2027-10-04")
        body = page.locator("main").inner_text()
        check(f"{tag} AC28b: set toggle → no plan, blocking named",
              "No plan passes every check." in body and "No overnight flights ruled out every flight." in body, body[:200])
        check(f"{tag} AC28b: relaxation 'Allow overnight flights' from $2,492", re.search(r"Allow overnight flights\s+3\s+\$2,492", body) is not None)

        # --- Denver → Mexico City: one plan ------------------------------------
        start(page, "Denver to Mexico City, solo →")
        check(f"{tag} Denver asks which week in March", "Which week in March?" in page.locator("main").inner_text())
        page.locator("#dpInline .dp-week").first.click()  # the date panel (decision #55)
        wait_plans(page)
        body = page.locator("main").inner_text()
        check(f"{tag} Denver: two ways to go, Lowest price $724 + More comfort $854",
              page.locator("main h2").inner_text() == "Two ways to go." and comparison_totals(page) == ["$724", "$854"], str(comparison_totals(page)))
        # The end of this R20 line is the loop-2 build's copy (D-2); only its start is checked here.
        check(f"{tag} Denver: one 'why only 2' line", "Only 2 plans: no flight is 2 h faster, and no stay is 10 min closer" in body)
        check(f"{tag} D-08: no-budget copy", "within your budget" not in body)

        # --- Boston → Osaka: no plan, relax, three plans ------------------------
        start(page, "Boston to Osaka, family of four →")
        wait_plans(page)  # nothing to ask, guess or flag: straight to the search (1 tap)
        body = page.locator("main").inner_text()
        check(f"{tag} Osaka: Nonstop only ruled out every flight", "Nonstop only ruled out every flight." in body)
        near = page.locator(".nearfl")
        check(f"{tag} R31: 'Closest flights', 3 rows missing Nonstop only, no 'Book'",
              near.locator("h3").inner_text() == "Closest flights" and near.locator("tbody tr").count() == 3
              and near.inner_text().count("Nonstop only") == 3 and "Book" not in near.inner_text(), near.inner_text()[:200])
        shot(page, f"{width}-5-noplan")
        page.get_by_role("button", name="Try this").first.click()
        page.wait_for_url(re.compile(r"#/plans$"), timeout=8000)
        page.wait_for_selector("table.cmp")
        check(f"{tag} Osaka after 'Allow 1 stop': $4,610 / $5,470 / $5,138", comparison_totals(page) == ["$4,610", "$5,470", "$5,138"], str(comparison_totals(page)))
        check(f"{tag} D-09: 'Showing plans with 1 stop allowed · Undo'", "Showing plans with 1 stop allowed · Undo" in page.locator("main").inner_text())
        page.get_by_role("button", name="Undo").click()
        body = page.locator("main").inner_text()
        check(f"{tag} D-09: Undo restores the no-plan state", "No plan passes every check." in body and "Nonstop only ruled out every flight." in body and "Undo" not in body)

        # --- Home and brief: D-07, D-11, D-10, PM-1 -------------------------------
        page.goto(PAGE + "#/")
        page.reload()
        page.wait_for_timeout(3500)  # let the Home sample finish animating
        check(f"{tag} L6-1: the sample is only a placeholder; Plan it disabled",
              page.locator("#t1").input_value() == "" and page.locator("#planIt").is_disabled() and "Lisbon" in page.locator("#t1").get_attribute("placeholder"))
        page.locator("#t1").click()
        page.keyboard.type("Boston to Osaka in April")
        check(f"{tag} L6-1: typing after the sample gives exactly the typed text", page.locator("#t1").input_value() == "Boston to Osaka in April", page.locator("#t1").input_value())
        page.locator("#t1").fill("From Seattle, a week in Lisbon in early October with my wife.")
        page.wait_for_timeout(300)
        home_chips = page.locator("#heard1 .chip").all_inner_texts()
        check(f"{tag} D-07: Home shows only heard chips (no default 'Near Chiado')", home_chips and not any("Near" in c or "Economy" in c for c in home_chips), str(home_chips))
        outline = page.evaluate("getComputedStyle(document.querySelector('.sheetbox')).outlineStyle")
        check(f"{tag} D-11: the writing sheet shows a focus ring", outline == "solid", outline)
        page.locator("#t1").fill("Lisbon and Rome from Seattle, Mar 12–16, 2 adults")
        page.get_by_role("button", name="Plan it →").click()
        page.wait_for_selector("main h2")
        body = page.locator("main").inner_text()
        check(f"{tag} PM-1: 'Lisbon and Rome' → not supported yet, with what we read",
              "Itinera can plan one destination" in body and "We read 2 destinations: Lisbon and Rome." in body and page.locator("#find").is_disabled(), body[:300])
        page.goto(PAGE + "#/")
        page.locator("#t1").fill("from seattle, a week in lisbon and rome in early october for two")
        page.get_by_role("button", name="Plan it →").click()
        page.wait_for_selector("main h2")
        body = page.locator("main").inner_text()
        check(f"{tag} PM-4: lower-case 'lisbon and rome' → not supported yet, both named",
              "Itinera can plan one destination" in body and "We read 2 destinations: Lisbon and Rome." in body, body[:300])
        check(f"{tag} PM-3: 'for two' → 2 adults, no travelers question",
              "2 adults" in page.locator(".heard").inner_text() and "How many travelers?" not in body)
        start(page, "Seattle to Lisbon, early October →")
        page.locator("[data-defaults]").click()
        check(f"{tag} D-10: the defaults chip opens More options", page.locator("#moreBox").is_visible() and page.locator("#more").get_attribute("aria-expanded") == "true")

        # --- AC34: cabin class read from the text, shown as its own chip, editable ---
        page.goto(PAGE + "#/")
        page.locator("#t1").click()
        page.locator("#t1").fill("From Seattle, a week in Lisbon in early October with my wife. I prefer premium economy.")
        page.get_by_role("button", name="Plan it →").click()
        page.wait_for_selector("[data-chip='cabin']")
        chips = page.locator(".heard .chip").all_inner_texts()
        check(f"{tag} AC34: 'premium economy' → a 'Premium economy' chip; the defaults chip no longer says Economy",
              "Premium economy" in chips and not any(c.startswith("Economy") for c in chips), str(chips))
        page.locator("[data-chip='cabin']").click()
        page.locator("#pop [data-item]", has_text="Business").click()
        check(f"{tag} AC34: the cabin chip menu changes the cabin", page.locator("[data-chip='cabin']").inner_text() == "Business")

        # --- PM-5: the cursor stays put while the brief is re-read ------------------
        start(page, "Seattle to Lisbon, early October →")
        box = page.locator("#t2")
        box.click()
        page.keyboard.press("Control+End")
        page.keyboard.type(" Two")
        page.wait_for_timeout(1200)  # the 800 ms re-read redraws the screen
        page.keyboard.type("XYZ")
        v = page.locator("#t2").input_value()
        check(f"{tag} PM-5: typing after a re-read continues at the end", v.endswith("please. TwoXYZ") and v.startswith("From Seattle"), repr(v[:12] + " … " + v[-16:]))
        page.evaluate("() => { const t = document.getElementById('t2'); t.focus(); t.setSelectionRange(5, 5); }")
        page.keyboard.type("Q")
        page.wait_for_timeout(1200)
        page.keyboard.type("R")
        v = page.locator("#t2").input_value()
        check(f"{tag} PM-5: typing mid-text after a re-read stays mid-text", v.startswith("From QRSeattle"), repr(v[:20]))

        # --- Page-wide checks ----------------------------------------------------
        for hash_ in ["#/how", "#/about"]:
            page.goto(PAGE + hash_)
        text_everywhere = page.locator("body").inner_text()
        check(f"{tag} no 'package'/'bundle' wording", not re.search(r"package|bundle", text_everywhere, re.I))
        if width <= 640:
            page.goto(PAGE)
            start(page, "Seattle to Lisbon, early October →")
            pick_dates(page, "2027-10-04")
            over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            check(f"{tag} no page-wide horizontal scroll on plans", over <= 1, f"overflow {over}px")
            page.get_by_role("link", name="See this plan →").first.click()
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
