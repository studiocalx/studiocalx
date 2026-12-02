# Inspector scan Worker

This Worker is the server-side fetch boundary for the static Pages UI. It fetches public HTML only, calculates deterministic checks, and returns a report. It does not call a paid API, use an AI service, or write to a database.

## Required deployment shape

Do not expose this Worker through a public workers.dev URL or custom route. Deploy it as a standalone service with no origin behind it and call it only through a Cloudflare Pages Service Binding named `INSPECTOR_WORKER`. The Pages Function at `functions/api/inspect.js` is the public entry point.

Before deployment:

1. Inspect the existing Pages project and its current build configuration. Do not add a Wrangler config until the existing deployment source of truth is known.
2. Configure the Worker with the `global_fetch_strictly_public` compatibility flag. It must have no private origin or route that could be reached through its own hostname. Cloudflare documents that this makes global fetch behave as public-Internet traffic; its Worker guidance identifies standalone Workers without an origin as SSRF-safe. Verify the actual account/project behavior before enabling.
3. Keep the Worker reachable only by the Pages Service Binding. A browser-supplied `Origin` check is not authentication.
4. Set one high-entropy service token as a Cloudflare secret on both sides: Pages `INSPECTOR_SERVICE_TOKEN`, Worker `PAGES_SERVICE_TOKEN`. Never commit or paste its value into GitHub, chat, or ordinary project notes.
5. Add an edge rate limit for `POST /api/inspect` before setting `INSPECTOR_ENABLED=true`.
6. Confirm the Pages binding and the `INSPECTOR_ENABLED` environment flag in a preview first. This flag must remain unset/false until retrieval safeguards, score calibration, privacy copy, and PC/mobile review are complete.
7. Do not enable paid services or billing upgrades without the user's prior approval.

## Retrieval and data handling

- Accept only HTTP(S) URLs with no credentials, non-standard ports, IP literals, or local/reserved-looking hostnames.
- Follow at most three redirects, and only when the hostname remains the submitted hostname. Cloudflare's public-only fetch boundary must also be active.
- Fetch only HTML/XHTML, at most five same-origin pages, sequentially, with 512 KiB maximum per page and a nine-second timeout per request.
- Never send cookies, authorization, or user credentials. Never submit forms.
- Do not persist the submitted URL, HTML, or report. Do not log request bodies or target URLs.
- Treat retrieved markup as untrusted. No model is called and no text from the target can trigger tool use.
- This version does not store aggregate statistics. Aggregate-only storage and an admin view are a later, separate opt-in feature.

## Known work still required

The Pages UI now calls a gated Pages Function, and the Worker source is ready to be bound to it. The Cloudflare Service Binding and enable flag have not been configured; the scan is not deployed or publicly usable. Retrieval checks, HTTP error behavior, SSRF boundary, route discovery, rate limiting, privacy policy, scoring calibration, and responsive report view require review before public use. No automated tests have been run.
