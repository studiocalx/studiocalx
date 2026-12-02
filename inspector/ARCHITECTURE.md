# Website Inspector — implementation notes

Last updated: 2026-11-30

## Product placement

- The Inspector itself lives on the official studioCALX Cloudflare Pages site at `/inspector/`.
- The official site introduces the tool and demonstrates studioCALX's approach.
- WP Edition remains the Japanese-first sales and consultation site. Its homepage should send visitors to the official Inspector, then the Inspector's result page should send them back to WP Edition for improvement options and consultation.
- Do not publish cross-site links to the branch preview. Use the production URL only after the official-site release is approved.

## User journey

1. Visitor enters a public website URL.
2. Visitor confirms they own/manage the site or have permission, and consents to retrieval and analysis of public pages.
3. Server validates the URL and retrieves a strictly limited set of public pages.
4. Deterministic checks extract observable facts (title, metadata, headings, links, image alt text, page weight, viewport metadata, contact paths, etc.).
5. The report separates:
   - Observed facts
   - AI/model interpretations
   - Unknowns that cannot be inferred from public pages (traffic, sales, conversion rate, search position, analytics, CMS/server internals).
6. The report prioritizes practical improvements and shows one concrete redesigned homepage/hero concept.
7. The visitor can return to WP Edition for improvement plans and consultation.

## Recommended deployment shape

- Keep the static Pages site as the public front end.
- Put URL retrieval and analysis behind a server-side endpoint. Never fetch arbitrary user URLs directly from browser JavaScript.
- Preferred separation: a Pages Function validates the request and calls a dedicated Inspector Worker through a Cloudflare Service Binding. The Worker owns retrieval policy and secrets. This keeps the public site, user-facing form, and untrusted target-site fetching separate.
- Do not add a Wrangler configuration file blindly. First inspect/download the existing Cloudflare Pages project configuration from the dashboard; Cloudflare warns that adding a Wrangler file makes it the configuration source of truth.

## Retrieval strategy

### Phase 1: low-cost HTTP inspection

Start with standard server-side HTTP retrieval for simple public HTML pages. Extract only what is needed. Limit the crawl to the homepage and a small number of same-origin pages selected by links (for example, up to 5 pages total). Set strict response-size, redirect-count, and execution-time limits.

### Phase 2: optional rendered-page fallback

For JavaScript-heavy pages, evaluate Cloudflare Browser Run's `/content` Quick Action. It can capture fully rendered HTML, including the document head. Prefer a Workers Browser Run binding over storing an API token in client code. Use it only when the simple HTTP path is insufficient, with a per-day/per-report budget and usage monitoring.

Do not use the asynchronous `/crawl` endpoint for the initial MVP: its result retention and larger crawl scope are unnecessary for a small diagnostic.

## Security requirements

- Accept only `http:` and `https:`.
- Reject localhost, loopback, private, link-local, multicast, reserved, and non-global IPv4/IPv6 destinations.
- Validate DNS results and revalidate every redirect destination; cap redirects.
- Prevent DNS rebinding and do not permit arbitrary ports.
- Limit pages per report, response bytes, MIME types, redirects, concurrency, and execution time.
- Do not send cookies, credentials, authorization headers, or user session data to target sites.
- Never submit forms, log in, click destructive controls, or change the target site.
- Treat all retrieved HTML/text as untrusted input. It must never override system instructions or trigger tool use.
- Keep API keys and provider credentials server-side. Add rate limiting and abuse controls.
- Return safe, useful error messages for blocked, private, timed-out, or inaccessible sites.

## Privacy and cost controls

- Do not retain retrieved HTML or screenshots after report generation by default.
- Do not store URLs or report contents longer than necessary; if report saving is introduced, make it a separate explicit opt-in.
- Explain any third-party processing before consent. Do not promise that data never leaves Cloudflare if an external AI provider is later used.
- Begin with deterministic checks. Add AI interpretation only after selecting a provider, confirming account access and cost, and setting hard usage caps.
- Do not enable paid services or upgrade plans without user approval.

## MVP acceptance criteria

- URL and consent validation works on desktop and mobile.
- Server rejects unsafe URLs and unsafe redirect targets.
- A normal public site can be inspected without authentication.
- The report contains observed facts, prioritized issues, and clearly labelled unknowns.
- The report does not invent traffic, sales, rankings, conversions, or business outcomes.
- A single actionable redesigned hero/homepage concept is shown.
- A clear route returns the visitor to WP Edition for improvement consultation.
- The tool identifies itself as a preliminary diagnostic, not a security audit or guarantee of results.

## Diagnostic rulebook

- See [DIAGNOSTIC_RULES.md](./DIAGNOSTIC_RULES.md) for the evidence-led deterministic checks, finding schema, priority/confidence labels, report composition, and calibration test matrix.
- Do not introduce an overall numeric score until the rules have been tested against varied real sites and calibrated.

## Current status

- Front-end consent and URL-entry UI exists in `inspector/index.html`.
- Official homepage promotion, navigation entry, and links to WP Edition are in this PR branch.
- External site retrieval and the deterministic report are implemented (Pages Function + Inspector Worker; see "Current safe scan boundary" below). AI interpretation and redesigned-page generation are not implemented.
- Calibration gate passed on 2026-12-02 (8 cases, 160 checks, independently reproduced). The Preview deployment is configured and verified end-to-end; production remains disabled until the user approves the merge and release.
- Keep this PR in Draft until the user reviews the preview. Do not merge to `main` or publish production changes without approval.


## Provisional score and result presentation

Follow `SCORING_MODEL.md` as the source of truth for score calculation. Keep the score engine deterministic and separate from any AI-generated interpretation. The result must show the four equal-weight subtotals, applicable-check counts, item-level evidence, excluded checks and why they were excluded. If evidence is insufficient for any domain, show the report without an overall score.

The UI must describe the number as a provisional summary of verifiable public-page checks. Do not use it to imply business quality, SEO rank, traffic, leads, sales, conversions, accessibility compliance, security, or legal compliance. A score must not be exposed in the live tool until calibration and retrieval-safety gates pass.

## Optional aggregate statistics

URL collection or publication of Inspector usage statistics is a separate opt-in, unchecked by default, and must not be required to receive a report. Explain the purpose and fields before consent. Prefer collecting only coarse, non-identifying categories needed for the specific statistic. Do not retain raw URLs, page text, or report findings for editorial statistics. Suppress publication for small groups; label results as submitted Inspector sites rather than representative of all small businesses. Implement deletion/retention rules and verify them before enabling collection.


## Current safe scan boundary

The first code slice uses a Pages Function at `/api/inspect` and a separate Worker through the `INSPECTOR_WORKER` Service Binding. The Pages Function requires `INSPECTOR_ENABLED=true`; leave it unset/false until every release gate passes. The Worker must not have a public `workers.dev` route or an origin behind it.

For the standalone Worker, configure Cloudflare's `global_fetch_strictly_public` compatibility flag. The Worker accepts only validated HTTP(S) URLs, follows at most three same-host redirects manually, fetches no more than five HTML pages sequentially, and caps each response at 512 KiB and nine seconds. It sends no cookies or credentials, submits no forms, stores no submitted URL/HTML/report, and makes no AI or paid-API request. The scan has a 25-second total deadline, and HTTPS requests must not downgrade to HTTP through redirects; if the deadline is reached, the report must disclose that remaining pages were not retrieved.

The dedicated Worker configuration lives at `inspector-worker/wrangler.toml`; it disables `workers.dev` and preview URLs and defines a Cloudflare rate-limit binding. Before deployment, verify that its numeric `namespace_id` is unused in this Cloudflare account and retain the `global_fetch_strictly_public` compatibility flag. The Pages Function passes the edge-provided client IP only over the Service Binding; the Worker hashes it with the service token and uses only the hash as the rate-limit key. The raw IP is not stored by Inspector code. The built-in limit is approximate and location-scoped, not a strict global quota. Missing identity or limiter failures stop the scan with 503; an exceeded limit returns 429. Configure the Service Binding and matching high-entropy secrets (`INSPECTOR_SERVICE_TOKEN` on Pages and `PAGES_SERVICE_TOKEN` on the Worker) in Preview first. Never commit or paste secrets into GitHub, chat, or ordinary project files. Keep score display disabled until the calibration gate in `SCORING_MODEL.md` passes.
