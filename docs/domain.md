# Own domain: itinera.io

Goal: Itinera on https://itinera.io (and www). The code is ready: nothing in it is tied to the run.app address. Steps marked **Kamal** need his accounts; **PL** steps are commands on his Mac.

## Route: Cloud Run domain mapping (recommended)
- Free, no new resource beyond the mapping itself; us-west1 supports it (checked 2026-12-16 in Google's docs).
- Google labels it Preview ("limited availability, latency issues, not recommended for production"). Fine for an invite beta; if it ever hurts, the upgrade is a global external load balancer (about $18+/month: new cost, Kamal's call).
- **Not Firebase Hosting:** it passes only a cookie named `__session` to Cloud Run (our sign-in cookie is `itinera_session`, so sign-in would break) and cuts requests at 60 s (a long search runs longer).
- The mapping follows the service's traffic, exactly like the main URL: promoting a revision moves both. The `next`/`classic`/`stable` tag URLs stay on run.app.

## Steps
1. **Kamal: buy itinera.io.** Cloudflare Registrar (at cost), Porkbun or Namecheap. Take the free WHOIS privacy; skip every add-on (hosting, email, SSL, "protection"). Auto-renew on.
2. **Kamal: prove ownership to Google** with the Google account that owns project `itinera-514907`: open https://search.google.com/search-console → Add property → **Domain** → `itinera.io` → it shows a `TXT` record (`google-site-verification=…`). Add it at the registrar's DNS (name `@`), wait a few minutes, press Verify. Keep the TXT record forever.
3. **PL: create the mappings** (once; `beta` is a local gcloud component, not installed today):
   ```
   gcloud components install beta
   gcloud domains list-user-verified            # must list itinera.io
   gcloud beta run domain-mappings create --service itinera --domain itinera.io --region us-west1
   gcloud beta run domain-mappings create --service itinera --domain www.itinera.io --region us-west1
   gcloud beta run domain-mappings describe --domain itinera.io --region us-west1   # resourceRecords = the DNS to add
   ```
4. **Kamal: add the DNS records** at the registrar, exactly as `describe` prints. Normally:

   | Name | Type | Value |
   |---|---|---|
   | `@` | A | `216.239.32.21`, `216.239.34.21`, `216.239.36.21`, `216.239.38.21` (4 records) |
   | `@` | AAAA | `2001:4860:4802:32::15`, `2001:4860:4802:34::15`, `2001:4860:4802:36::15`, `2001:4860:4802:38::15` (4 records) |
   | `www` | CNAME | `ghs.googlehosted.com.` |

   On Cloudflare: set each record to **DNS only** (grey cloud), or the certificate never issues. Remove any parking A/CNAME the registrar added. If there are CAA records, they must allow `pki.goog` and `letsencrypt.org`. The certificate comes on its own in about 15 minutes, up to 24 hours; `describe` shows `CertificateProvisioned: True` when done.
5. **Kamal: Google sign-in** (Console → Google Auth Platform, project `itinera-514907`; see docs/runbook.md):
   - Clients → `Itinera web` → Authorized JavaScript origins: add `https://itinera.io` and `https://www.itinera.io` (keep the run.app ones). Redirect URIs: still none (the button uses a popup).
   - Branding: home page `https://itinera.io`, privacy `https://itinera.io/privacy`, terms `https://itinera.io/terms`; Authorized domains: add `itinera.io` (works once step 2 is verified).
6. **PL: set the public address** (a new revision with no traffic, then the usual check and promote on Kamal's "release"):
   ```
   gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_PUBLIC_URL=https://itinera.io --no-traffic --tag next
   ```
   Effect: share links, the calendar file's link, canonical / Open Graph tags and `sitemap.xml` use https://itinera.io (the `next---` preview keeps its own address). Later deploys carry it over (deploy/deploy.sh prints it).
7. **PL: after a check, the redirect.** Check first: https://itinera.io opens with a valid certificate; sign in (password and Google) and out work there; a share link opens; `curl -sI https://itinera.io/robots.txt` is 200. Then:
   ```
   gcloud run services update itinera --region us-west1 --update-env-vars ITINERA_REDIRECT_TO_PUBLIC=true --no-traffic --tag next
   ```
   and promote. Page loads on the plain run.app address (and www.itinera.io) get a 301 to itinera.io; `/api/*` calls and the tagged `next---` / `classic---` / `stable---` addresses never redirect. People signed in on run.app sign in once more on itinera.io (cookies belong to one host). Off again: `ITINERA_REDIRECT_TO_PUBLIC=false`.
8. **Kamal (optional): Search Console** → the itinera.io property → Sitemaps → submit `https://itinera.io/sitemap.xml`.

## What the code does (lib/public-url.ts)
- `ITINERA_PUBLIC_URL` empty (today): every link uses the address the page was opened on, as before.
- `robots.txt` allows `/`, `/sample`, `/privacy`, `/terms` only; tagged preview hosts answer `Disallow: /` and their pages are `noindex`.
- The sign-in cookie has no `Domain`, is `Secure`, `HttpOnly`, `SameSite=Lax`: it works on any host. Sign-in, guest sign-in and sign-out use relative paths only.
- Cost: none. Rollback: unset the two env vars (`--remove-env-vars`), or delete the mappings; run.app keeps working throughout.
