# Inspector provisional score model

Last updated: 2026-12-02
Status: implemented on the draft Inspector branch; uncalibrated and intentionally unavailable to public users.

## What the score means

Display the result as 「公開ページの簡易点検スコア」. It summarizes only the checks that the Inspector could verify from the permitted public HTML pages. It is not a rating of the business, website design quality as a whole, search ranking, accessibility compliance, security, visitor traffic, leads, sales, or conversion performance.

The score is a transparent checklist summary, not an AI opinion. Interpretive observations and recommendations appear separately and must show their evidence.

## Scale and weighting

- Four domains receive equal weight: 25 points each (100 points total).
- Each domain starts with five candidate checks. A confirmed positive check earns 5 raw points; a confirmed issue earns 0.
- A check marked 判定対象外 is removed from that domain's denominator. Examples: price visibility for a business that does not publish prices, local-area details for a non-local service, or metadata that the HTML retrieval could not inspect.
- Normalize each domain as raw points / applicable maximum × 25, then add the four domain scores.
- Round the total to the nearest whole number. Always show each domain subtotal, how many checks were applicable, and every excluded check with its reason.
- If any domain has fewer than three applicable checks, show 「総合点は算出できません」. Show the observed facts and available domain checks instead. Never substitute zero for missing evidence.
- If a page fetch fails, is blocked, or is incomplete, do not infer missing markup. Mark the affected checks unverified and exclude them.
- Use neutral status labels such as 確認できた / 要確認 / 判定対象外. Do not use letter grades, percentiles, or comparisons with other sites.

The arithmetic is intentionally simple and auditable. This provisional score must remain marked 試作スコア until the calibration gate below passes.

## Candidate checks

Only checks with a deterministic, documented rule may affect points. Text interpretation is not scored.

### 1. Design and usability

| Check | 5 points when | 0 points when |
|---|---|---|
| Mobile viewport declaration | Retrieved homepage declares a valid responsive viewport (width=device-width) | Retrieved homepage has no viewport declaration or a clearly fixed-width declaration |
| Document language | Retrieved homepage has a valid html[lang] value | Retrieved homepage has no usable language value |
| Page title | A non-empty title is present | The retrieved page has no title or an empty title |
| Main heading | At least one non-empty H1 is present | No non-empty H1 is present |
| Image alternative attributes | Every retrieved img element has an alt attribute; empty alt is allowed for decorative images | One or more retrieved img elements lack an alt attribute |

This checks markup presence only; it does not claim the layout works on a real device or that alternative text is meaningful.

### 2. Information architecture and content

| Check | 5 points when | 0 points when |
|---|---|---|
| Business identity route | A same-origin page linked from the inspected pages has a label/URL indicating about, profile, company, or equivalent | The retrieved page set contains no such route |
| Service details route | A same-origin page linked from the inspected pages has a label/URL indicating services, menu, products, or equivalent | The retrieved page set contains no such route |
| FAQ / guide route | A same-origin page linked from the inspected pages has a label/URL indicating FAQ, guide, process, or equivalent | The retrieved page set contains no such route |
| Price route, when applicable | Price information is linked or visible in retrieved text where the owner/business type indicates that published pricing is relevant | No price information is found after it has been marked applicable |
| Key-page reachability | At least one of the applicable identity, service, FAQ, or price routes is reachable within the five-page same-origin crawl | None is reachable within the allowed crawl |

Do not decide price applicability from industry stereotypes alone. If relevance cannot be determined from public evidence, ask the owner in a future, optional question or exclude this check.

### 3. Acquisition and marketing foundations

| Check | 5 points when | 0 points when |
|---|---|---|
| Search description | A non-empty meta description is present | It is absent or empty |
| Canonical declaration | A syntactically valid canonical URL is present | It is absent or invalid |
| Indexing directive | Retrieved robots metadata does not explicitly block indexing | It explicitly includes noindex |
| Social sharing title | A non-empty og:title is present | It is absent or empty |
| Social sharing description | A non-empty og:description is present | It is absent or empty |

These are page-level publishing signals only. They do not predict or prove ranking, reach, clicks, or customer acquisition. Robots rules that cannot be resolved from the retrieved pages are unverified, not passed.

### 4. Inquiry and conversion paths

| Check | 5 points when | 0 points when |
|---|---|---|
| Contact route | A mailto:/tel: link is present, an inquiry form is retrieved, or a same-origin contact/reservation/application page was successfully retrieved | No contact route or method is found in the permitted page set |
| Direct contact method | Retrieved HTML includes a mailto:, tel:, or inquiry form element | None is found |
| Action wording | A visible action link/button names a concrete next action (for example, contact, reserve, request a quote) | Retrieved action links are only generic labels or no action link is found |
| Contact reachability | A contact method is present on the homepage, or a same-origin path is successfully retrieved within two clicks | No route is found within that limit; if a candidate route exists but its page was not retrieved, mark unverified and exclude it |
| Reassurance route | A linked FAQ, process, pricing, privacy, access, or profile route is present before/alongside the contact path | No such route is found in the inspected pages |

Calibration note (2026-12-02): "form" above means an *inquiry* form. A form counts only when it plausibly exists for inquiries: it contains a free-text message field (textarea), or its action or page URL matches the contact pattern. Search forms, login forms (any form containing a password field), and other utility forms never count. Likewise, legal pages such as terms of service or privacy policies never count as service-details or identity routes, even when their titles contain words such as "Service".

A linked same-origin contact URL is evidence that a route is offered, but does not prove the destination works. If its target page was not successfully retrieved, keep route status distinct from endpoint reachability; do not treat the path as a confirmed contact method. Mark destination-dependent checks unverified when the page is missing from the retrieved set. Never submit forms, inspect private inboxes, or claim the path converts visitors.

## Evidence and exclusions

Every scored check must carry its own retrieved page URL, selector or link text, observed value, and retrieval status. The result screen must allow the visitor to open that page. Do not expose full retrieved HTML.

Where text interpretation is useful (audience clarity, differentiation, reassurance, readability), show a separate 「読み取りメモ（AIの解釈）」 with quoted or concise evidence and a confidence label. Interpretation never changes the numeric score.

Do not add a point deduction based on subjective design, business model, page length, color contrast inferred from source alone, perceived trustworthiness, or the absence of an optional business practice.

## Calibration gate

Before displaying scores publicly:

1. Complete all eight listed cases: the six representative site categories plus the two studioCALX sites.
2. Manually verify each scored observation, exclusion, and domain subtotal against the retrieved source.
3. Record false positives, false negatives, incomplete-fetch cases, and disagreements about applicability.
4. Adjust labels/rules and repeat until the score is reproducible by a second reviewer.
5. Keep the score labeled provisional if the sample remains small; do not describe it as an industry benchmark.

The score and report must not be used to produce public aggregate claims until URL-statistics consent, retention/deletion behavior, and minimum publication thresholds are separately implemented and verified.
