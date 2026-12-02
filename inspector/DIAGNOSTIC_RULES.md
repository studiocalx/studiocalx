# Website Inspector — deterministic diagnostic rules

Last updated: 2026-12-01

This document defines the first usable diagnostic layer. It deliberately avoids paid APIs, opaque scores, and claims that cannot be supported by public-page evidence.

## Product rule

The first release is an evidence-led inspection. A provisional checklist score may be shown only under the rules in SCORING_MODEL.md and only after its calibration gate passes. It summarizes observable checks; it is not an AI judgement of the business or a prediction of outcomes.

Each finding must show:
- what was observed;
- where it was observed (page URL and relevant element/text);
- why it may matter to a visitor or site operator;
- a practical improvement;
- priority and confidence;
- whether the finding is a direct observation or an interpretation.

Never score an interpretation. Keep observations, interpretations, and unknowns visibly separate.

## Crawl boundary

- Start at the user-supplied public homepage.
- Follow only same-origin links.
- Maximum 5 HTML pages per report, including the homepage.
- Prefer links whose visible text or URL suggests important visitor tasks: service/menu, price, about/access, contact/reservation.
- Do not crawl query-string variants, calendars, search results, pagination, file downloads, or arbitrary external domains.
- Record skipped pages and the reason.
- Fetching must happen server-side in the Inspector Worker. Never use browser-side fetch to retrieve the visitor's arbitrary URL.
- Apply all URL, DNS, redirect, IP-range, port, MIME, byte, timeout, concurrency and rate limits in ARCHITECTURE.md before parsing content.

## Observable checks

### 1. Design and usability

| Check | Observable evidence | Initial interpretation |
|---|---|---|
| Mobile viewport | presence/value of viewport meta | Missing or unusual viewport may impair mobile layout |
| Document language | html lang attribute | Missing language can reduce accessibility and assistive-technology accuracy |
| Page title | title text and length | Empty/duplicated titles weaken page identification in tabs and search snippets |
| Heading structure | H1 count; H1/H2 order | Missing or multiple H1s are review prompts, not automatic defects |
| Image alternatives | total images and meaningful alt coverage | Missing alt text can make informative images inaccessible |
| Link clarity | count of generic labels such as 「こちら」「詳しく」 | Generic labels may obscure destination/task, especially to screen-reader users |
| Page weight | downloaded HTML bytes only in phase 1 | Do not infer total page weight, image weight, or load speed from HTML bytes alone |

### 2. Information architecture and content

| Check | Observable evidence | Initial interpretation |
|---|---|---|
| Core identity | title, H1, opening text | Can a first-time visitor identify the business and offer? |
| Service explanation | headings and text mentioning services/products | Are the main offers discoverable and understandable? |
| Price information | visible text and links containing price/料金/費用/menu | Is there a route to understand cost? Absence is not automatically a defect |
| Trust information | access, profile, company, staff, FAQ, policy links | Are reassurance and decision-support details discoverable? |
| Page coverage | same-origin pages discovered by relevant links | Are key visitor questions represented in the accessible page set? |

### 3. Acquisition and marketing

| Check | Observable evidence | Initial interpretation |
|---|---|---|
| Audience and value proposition | homepage title, H1, lead copy | Is the intended audience or customer benefit explicit? |
| Differentiation | claims, features, service descriptions | Is there a concrete reason to choose this business? Interpretation must cite the text |
| Local relevance | address, area names, access details when present | For location-based services, is service area discoverable? |
| Search metadata | title, description, canonical, robots | Are basic page-level metadata present? Do not claim search ranking |
| Content freshness | visible dates only when clearly published/updated | Never infer freshness from copyright year or file timestamps |

### 4. Inquiry and conversion

| Check | Observable evidence | Initial interpretation |
|---|---|---|
| Contact path | contact page/link, mailto, tel, form element | Is there a visible way to take the next step? |
| CTA clarity | button/link text and destination | Does the action say what happens next? |
| Friction | number of navigation steps to contact; visible required fields if form markup is public | Possible friction, not a conversion-rate claim |
| Mobile contact | tel links and visible contact CTA in HTML | Potentially easier mobile action; visual position requires rendered inspection |
| Reassurance before contact | FAQ, process, pricing, privacy, access links | Are common concerns addressed before asking the visitor to contact? |

## Priority model

Use labels rather than pseudo-precise percentages:

- **High**: a core visitor task appears blocked, missing, or materially difficult based on direct evidence.
- **Medium**: a meaningful clarity, accessibility, or navigation improvement is supported by evidence.
- **Consider**: a contextual opportunity that depends on the business model or audience.

Confidence:
- **High**: directly observed structural fact (for example, no viewport meta tag in retrieved HTML).
- **Medium**: interpretation supported by visible copy or links.
- **Low**: context-dependent judgement; show as a question for the site owner, not a defect.

Do not use a rule to infer sales, traffic, leads, search ranking, conversion rate, customer satisfaction, security posture, or legal compliance.

## Evidence format

Every finding should be stored in this shape before rendering:

```json
{
  "id": "mobile-viewport-missing",
  "domain": "design-usability",
  "title": "スマートフォン表示の基本設定を確認できません",
  "observation": "取得したトップページのhead内にviewport metaが見つかりませんでした。",
  "evidence": {
    "page": "https://example.com/",
    "selector": "head meta[name=viewport]",
    "value": null
  },
  "interpretation": "スマートフォンで意図した幅に表示されない可能性があります。",
  "recommendation": "レスポンシブ表示を前提にviewport設定と実機表示を確認してください。",
  "priority": "high",
  "confidence": "high",
  "kind": "observed"
}
```

The example is illustrative only. Never emit a finding unless its evidence was actually collected.

## Report composition

1. State inspected URL, date/time, number of pages inspected, and retrieval limitations.
2. Start with 2–3 strengths supported by evidence. If no reliable strength is found, say so rather than inventing one.
3. Show at most 3 high-priority findings, then medium and consider items.
4. Include a separate "確認できなかったこと" section (analytics, sales, conversion, rankings, server/CMS internals, pages blocked or not retrieved).
5. Give one concrete improvement direction for the homepage/hero. Label it as a concept proposal, not a measured outcome.
6. Link to WP Edition for a human review and improvement consultation.

## Calibration before public launch

Test at least:
- a small local business site;
- a service business with multiple pages;
- a restaurant or shop site;
- a portfolio/creative site;
- a site with very little text;
- a JavaScript-heavy site that phase 1 cannot fully inspect;
- studioCALX official site and WP Edition.

For every test, manually verify false positives, missed issues, evidence accuracy, mobile rendering limitations, and usefulness of recommendations. Keep the report in Draft until findings are trustworthy.
