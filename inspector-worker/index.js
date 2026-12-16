import { calculateInspectorScore } from "../inspector/scoring.js";

const MAX_REQUEST_BYTES = 4096;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_PAGE_COUNT = 5;
const FETCH_TIMEOUT_MS = 9000;
const MAX_SCAN_TIME_MS = 25000;
const MAX_REDIRECTS = 3;
const MAX_TEXT_CHARS = 12000;
const ALLOWED_ORIGIN = "https://studiocalx.pages.dev";
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

const ROUTES = {
  identity: /about|profile|company|access|会社|概要|プロフィール|代表|アクセス/i,
  services: /service|menu|product|plan|事業|サービス|メニュー|商品|制作|プラン/i,
  guide: /faq|question|guide|process|flow|よくある質問|質問|ご利用|流れ/i,
  price: /price|料金|費用|価格|メニュー|プラン/i,
  contact: /contact|inquiry|reservation|reserve|booking|apply|quote|お問い合わせ|問合せ|相談|予約|申込|申し込み|見積|資料請求/i,
  reassurance: /faq|question|guide|process|flow|price|料金|費用|価格|privacy|policy|access|profile|company|よくある質問|流れ|個人情報|アクセス|会社概要/i,
  action: /contact|inquiry|reservation|reserve|booking|apply|quote|お問い合わせ|問合せ|相談|予約|申込|申し込み|見積|資料請求|無料相談/i,
  generic: /こちら|詳しく|詳細|click here|read more|more/i,
};

// Legal/terms pages are not service-detail routes, even when their titles
// contain words such as "Service" (for example "Terms of Service").
const LEGAL_ROUTE = /terms|tos|privacy|policy|利用規約|規約|約款|個人情報/i;

// One-page sites often carry identity/service/FAQ/price as heading sections
// on the homepage instead of separate pages. Only near-exact heading text
// counts; body copy and footer text never do.
const SECTION_HEADINGS = {
  identity: /^(会社概要|事業者概要|事業者情報|店舗概要|店舗情報|プロフィール|代表紹介|代表者紹介|スタッフ紹介|私たちについて|当店について|当院について|about(\s*us)?)$/i,
  services: /^(サービス|サービス内容|提供サービス|事業内容|メニュー|施術メニュー|診療案内|商品|商品案内|プラン|料金プラン)$/i,
  guide: /^(よくある質問|faq|ご利用の流れ|ご利用案内|利用の流れ|流れ|進め方)$/i,
  price: /^(料金|料金表|料金案内|価格|価格表|費用)$/i,
};

// External inquiry/reservation destinations common for small businesses.
// The destination is never fetched; the link's existence is the evidence.
// Plain SNS follow links never count as a contact method.
const EXTERNAL_CONTACT_HOSTS = /(^|\.)(lin\.ee|line\.me|forms\.gle|docs\.google\.com|calendly\.com|airreserve\.net|reserva\.be|coubic\.com|tol-app\.com)$/i;
const SNS_HOSTS = /(^|\.)(instagram\.com|facebook\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com|threads\.net)$/i;

function sectionHeading(home, regex) {
  return home.headings.find((heading) => {
    const text = heading.text.replace(/[\s　・:：|｜\-—_]+/g, " ").trim();
    return regex.test(text) || regex.test(text.replace(/\s/g, ""));
  }) || null;
}

function externalContactLink(pages, rootOrigin) {
  for (const page of pages) {
    for (const link of page.links) {
      let url;
      try { url = new URL(link.href, page.url); } catch { continue; }
      if (!["http:", "https:"].includes(url.protocol)) continue;
      if (url.origin === rootOrigin) continue;
      const host = url.hostname.toLowerCase();
      if (SNS_HOSTS.test(host)) continue;
      const text = (link.text || "").trim();
      if (!text) continue;
      if (EXTERNAL_CONTACT_HOSTS.test(host) && (ROUTES.action.test(text) || /line|ライン/i.test(text))) {
        return { href: url.href, text, page: page.url };
      }
      if (isActionText(text)) return { href: url.href, text, page: page.url };
    }
  }
  return null;
}

// A form counts as an inquiry form only when its purpose is plausibly an
// inquiry: it carries a free-text message field, or it belongs to a contact
// route (its action or its page URL matches the contact pattern). Search,
// login (password field), and other utility forms never count.
function isInquiryForm(form, pageUrl) {
  if (!form || form.hasPassword) return false;
  if ((form.role || "").toLowerCase() === "search") return false;
  if (form.hasTextarea) return true;
  if (form.action && ROUTES.contact.test(form.action)) return true;
  if (pageUrl && ROUTES.contact.test(pageUrl)) return true;
  return false;
}

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

async function hashClientKey(clientIp, pepper) {
  const input = new TextEncoder().encode(`${pepper}:${clientIp}`);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readRequestText(request, limit) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function responseHeaders(origin) {
  const headers = {};
  if (origin === ALLOWED_ORIGIN) {
    headers["access-control-allow-origin"] = ALLOWED_ORIGIN;
    headers["access-control-allow-methods"] = "POST, OPTIONS";
    headers["access-control-allow-headers"] = "content-type";
    headers["vary"] = "Origin";
  }
  return headers;
}

function publicWebUrl(raw) {
  if (typeof raw !== "string" || raw.length < 8 || raw.length > 2048) return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;
  if (url.username || url.password) return null;
  if (url.port && !["80", "443"].includes(url.port)) return null;
  if (!url.hostname || !url.hostname.includes(".")) return null;

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".test") ||
    hostname.endsWith(".invalid") ||
    hostname.endsWith(".onion") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) ||
    hostname.startsWith("[")
  ) return null;

  url.hash = "";
  return url;
}

function safeRedirectUrl(location, currentUrl, trustedHostname) {
  let next;
  try {
    next = new URL(location, currentUrl);
  } catch {
    return null;
  }
  const safe = publicWebUrl(next.href);
  if (!safe || safe.hostname.toLowerCase() !== trustedHostname) return null;
  if (currentUrl.protocol === "https:" && safe.protocol !== "https:") return null;
  return safe;
}

async function readLimited(response) {
  const statedLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(statedLength) && statedLength > MAX_PAGE_BYTES) {
    await response.body?.cancel();
    throw new Error("page-too-large");
  }
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PAGE_BYTES) {
        await reader.cancel();
        throw new Error("page-too-large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function fetchPublicHtml(initialUrl, trustedHostname, deadline) {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) throw new Error("timeout");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(FETCH_TIMEOUT_MS, remainingMs));
    try {
      const response = await fetch(current.href, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "accept": "text/html,application/xhtml+xml;q=0.9",
          "accept-language": "ja,en;q=0.5",
          "user-agent": "studioCALX-Inspector/0.1 (+https://studiocalx.pages.dev/inspector-guide.html)",
        },
      });

      if (REDIRECT_CODES.has(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || hop === MAX_REDIRECTS) throw new Error("redirect-limit");
        const next = safeRedirectUrl(location, current, trustedHostname);
        if (!next) throw new Error("redirect-blocked");
        current = next;
        continue;
      }

      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("unavailable");
      }
      const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!HTML_TYPES.has(type)) {
        await response.body?.cancel();
        throw new Error("not-html");
      }
      const bytes = await readLimited(response);
      const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      return {
        url: current,
        html,
        robotsHeader: response.headers.get("x-robots-tag") || "",
        status: response.status,
      };
    } catch (error) {
      const knownErrors = new Set(["page-too-large", "unavailable", "not-html", "redirect-limit", "redirect-blocked"]);
      if (knownErrors.has(error?.message)) throw error;
      throw new Error(error?.name === "AbortError" ? "timeout" : "unreachable");
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error("redirect-limit");
}

function makePageExtractor(pageUrl, robotsHeader) {
  const page = {
    url: pageUrl,
    robotsHeader,
    lang: "",
    title: "",
    viewport: "",
    description: "",
    canonical: "",
    robots: robotsHeader,
    ogTitle: "",
    ogDescription: "",
    headings: [],
    images: [],
    imageCount: 0,
    imagesMissingAlt: 0,
    links: [],
    forms: 0,
    inquiryForms: 0,
    buttons: [],
    text: "",
  };
  let activeHeading = null;
  let activeAnchor = null;
  let activeForm = null;
  let activeButton = null;
  const headingHandler = {
    element(element) {
      activeHeading = {
        level: element.tagName.toLowerCase(),
        text: "",
      };
      if (page.headings.length < 200) page.headings.push(activeHeading);
      element.onEndTag(() => {
        activeHeading = null;
      });
    },
    text(chunk) {
      append(activeHeading, chunk.text, 500);
    },
  };

  const append = (target, value, max = 500) => {
    if (target) target.text = (target.text + value).slice(0, max);
  };

  const rewriter = new HTMLRewriter()
    .on("html", {
      element(element) {
        page.lang = element.getAttribute("lang") || "";
      },
    })
    .on("title", {
      text(chunk) {
        page.title = (page.title + chunk.text).slice(0, 300);
      },
    })
    .on("meta", {
      element(element) {
        const name = (element.getAttribute("name") || "").toLowerCase();
        const property = (element.getAttribute("property") || "").toLowerCase();
        const value = element.getAttribute("content") || "";
        if (name === "viewport") page.viewport = value;
        if (name === "description") page.description = value;
        if (name === "robots" || name === "googlebot") page.robots += " " + value;
        if (property === "og:title") page.ogTitle = value;
        if (property === "og:description") page.ogDescription = value;
      },
    })
    .on("link", {
      element(element) {
        const rel = (element.getAttribute("rel") || "").toLowerCase().split(/\s+/);
        if (rel.includes("canonical")) page.canonical = element.getAttribute("href") || "";
      },
    })
    .on("h1", headingHandler)
    .on("h2", headingHandler)
    .on("img", {
      element(element) {
        const hasAlt = element.hasAttribute("alt");
        page.imageCount += 1;
        if (!hasAlt) page.imagesMissingAlt += 1;
        const alt = (element.getAttribute("alt") || "").slice(0, 300);
        if (page.images.length < 250) {
          page.images.push({ hasAlt, alt });
        }
        // Image-only links: the alt text is the link's visible wording.
        if (activeAnchor && alt) append(activeAnchor, " " + alt, 300);
      },
    })
    .on("a", {
      element(element) {
        const anchor = page.links.length < 500 ? {
          href: (element.getAttribute("href") || "").slice(0, 2048),
          text: "",
        } : null;
        if (anchor) page.links.push(anchor);
        activeAnchor = anchor;
        element.onEndTag(() => {
          if (activeAnchor === anchor) activeAnchor = null;
        });
      },
      text(chunk) {
        append(activeAnchor, chunk.text, 300);
      },
    })
    .on("form", {
      element(element) {
        page.forms += 1;
        const form = {
          action: (element.getAttribute("action") || "").slice(0, 2048),
          role: element.getAttribute("role") || "",
          hasTextarea: false,
          hasPassword: false,
        };
        activeForm = form;
        element.onEndTag(() => {
          if (isInquiryForm(form, pageUrl)) page.inquiryForms += 1;
          if (activeForm === form) activeForm = null;
        });
      },
    })
    .on("input", {
      element(element) {
        const type = (element.getAttribute("type") || "").toLowerCase();
        if ((type === "submit" || type === "button") && page.buttons.length < 100) {
          const value = (element.getAttribute("value") || "").trim();
          if (value) page.buttons.push({ text: value.slice(0, 300) });
        }
        if (!activeForm) return;
        if (type === "password") activeForm.hasPassword = true;
      },
    })
    .on("textarea", {
      element() {
        if (activeForm) activeForm.hasTextarea = true;
      },
    })
    .on("button", {
      element(element) {
        const button = page.buttons.length < 100 ? { text: "" } : null;
        if (button) page.buttons.push(button);
        activeButton = button;
        element.onEndTag(() => {
          if (activeButton === button) activeButton = null;
        });
      },
      text(chunk) {
        append(activeButton, chunk.text, 300);
      },
    })
    .on("body", {
      text(chunk) {
        page.text = (page.text + chunk.text).slice(0, MAX_TEXT_CHARS);
      },
    });

  return {
    page,
    async parse(html) {
      const response = new Response(html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      await rewriter.transform(response).arrayBuffer();
      page.title = page.title.trim();
      page.description = page.description.trim();
      page.ogTitle = page.ogTitle.trim();
      page.ogDescription = page.ogDescription.trim();
      page.text = page.text.replace(/\s+/g, " ").trim();
      page.headings.forEach((heading) => {
        heading.text = heading.text.replace(/\s+/g, " ").trim();
      });
      page.links.forEach((link) => {
        link.text = link.text.replace(/\s+/g, " ").trim();
      });
      page.buttons.forEach((button) => {
        button.text = button.text.replace(/\s+/g, " ").trim();
      });
      return page;
    },
  };
}

function normalizePageLink(rawHref, currentUrl, rootOrigin) {
  if (!rawHref || /^(?:mailto:|tel:|javascript:|data:)/i.test(rawHref.trim())) return null;
  let url;
  try {
    url = new URL(rawHref, currentUrl);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== rootOrigin) return null;
  if (url.search) return null;
  url.hash = "";
  url.username = "";
  url.password = "";
  if (/\.(?:pdf|zip|png|jpe?g|gif|webp|svg|mp4|mp3|docx?|xlsx?|pptx?)$/i.test(url.pathname)) return null;
  return url;
}

function safeCanonical(raw) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function discoverableLinks(page, rootOrigin) {
  return page.links.map((link) => {
    const url = normalizePageLink(link.href, page.url, rootOrigin);
    return url ? { url, text: link.text, rawHref: link.href } : null;
  }).filter(Boolean);
}

function relevance(link) {
  const value = link.text + " " + link.url.pathname;
  if (ROUTES.contact.test(value)) return 100;
  if (ROUTES.services.test(value) && !LEGAL_ROUTE.test(value)) return 80;
  if (ROUTES.identity.test(value)) return 70;
  if (ROUTES.guide.test(value)) return 60;
  if (ROUTES.price.test(value)) return 50;
  return 0;
}

function valueForRoute(links, regex, exclude = null) {
  return links.find((link) => {
    const value = link.text + " " + link.url.pathname;
    if (!regex.test(value)) return false;
    if (exclude && exclude.test(value)) return false;
    return true;
  }) || null;
}

function record(id, domain, status, page, selector, value, reason = null, note = null) {
  return {
    id,
    domain,
    status,
    evidence: {
      page,
      selector,
      value,
      note,
      retrievalStatus: "complete",
    },
    reason,
  };
}

function isActionText(text) {
  const trimmed = (text || "").trim();
  return Boolean(trimmed && ROUTES.action.test(trimmed) && !ROUTES.generic.test(trimmed));
}

function contactWithinTwoClicks(pages, rootOrigin, reachableUrls) {
  const root = pages[0];
  const byUrl = new Map(pages.map((page) => [page.url, page]));
  const queue = [{ url: root.url, depth: 0 }];
  const seen = new Set();
  let unverifiedRoute = false;

  while (queue.length) {
    const current = queue.shift();
    if (seen.has(current.url) || current.depth > 2) continue;
    seen.add(current.url);
    const page = byUrl.get(current.url);
    if (!page) continue;
    if (page.inquiryForms > 0) {
      return { href: page.url, text: "公開ページに問い合わせフォーム要素を確認", depth: current.depth };
    }

    for (const link of page.links) {
      if (/^(?:mailto:|tel:)/i.test(link.href)) {
        return { href: link.href, text: link.text, depth: current.depth };
      }
      const target = normalizePageLink(link.href, page.url, rootOrigin);
      if (!target) continue;
      const routeText = link.text + " " + target.pathname;
      if (ROUTES.contact.test(routeText) && current.depth < 2) {
        if (reachableUrls.has(target.href)) {
          return { href: target.href, text: link.text, depth: current.depth + 1 };
        }
        unverifiedRoute = true;
      }
      if (current.depth < 2 && byUrl.has(target.href) && !seen.has(target.href)) {
        queue.push({ url: target.href, depth: current.depth + 1 });
      }
    }
  }
  return unverifiedRoute ? { unverified: true } : null;
}

function buildChecks(pages, rootUrl, allLinks, reachableUrls) {
  const home = pages[0];
  const design = "design-usability";
  const information = "information-content";
  const acquisition = "acquisition-marketing";
  const inquiry = "inquiry-conversion";
  const checks = [];

  const viewportOk = /(?:^|[,;\s])width\s*=\s*device-width/i.test(home.viewport);
  checks.push(record("mobile-viewport", design, viewportOk ? "confirmed" : "needs-review", home.url, 'meta[name="viewport"]', home.viewport || null));
  const languageOk = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(home.lang.trim());
  checks.push(record("document-language", design, languageOk ? "confirmed" : "needs-review", home.url, "html[lang]", home.lang || null));
  checks.push(record("page-title", design, home.title ? "confirmed" : "needs-review", home.url, "title", home.title || null));
  const h1 = home.headings.filter((heading) => heading.level === "h1" && heading.text);
  checks.push(record("main-heading", design, h1.length ? "confirmed" : "needs-review", home.url, "h1", h1.map((item) => item.text)));
  if (!home.imageCount) {
    checks.push(record("image-alt-attributes", design, "not-applicable", home.url, "img[alt]", "ページ内に画像要素がありません。", "対象ページに画像要素がありません。"));
  } else {
    checks.push(record("image-alt-attributes", design, home.imagesMissingAlt ? "needs-review" : "confirmed", home.url, "img[alt]", { images: home.imageCount, missingAlt: home.imagesMissingAlt }));
  }

  const identityLink = valueForRoute(allLinks, ROUTES.identity);
  const serviceLink = valueForRoute(allLinks, ROUTES.services, LEGAL_ROUTE);
  const guideLink = valueForRoute(allLinks, ROUTES.guide);
  const priceLink = valueForRoute(allLinks, ROUTES.price);
  // One-page sites: a clear heading section on the homepage counts as the
  // route when no separate page link exists.
  const identitySection = identityLink ? null : sectionHeading(home, SECTION_HEADINGS.identity);
  const serviceSection = serviceLink ? null : sectionHeading(home, SECTION_HEADINGS.services);
  const guideSection = guideLink ? null : sectionHeading(home, SECTION_HEADINGS.guide);
  const priceSection = priceLink ? null : sectionHeading(home, SECTION_HEADINGS.price);
  const sectionNote = (heading) => `トップページ内の見出し「${heading.text}」で確認しました（別ページではなく、同一ページ内のセクションです。内容の十分さまでは判定していません）。`;
  const routeCheck = (id, link, section) => record(
    id, information,
    link || section ? "confirmed" : "needs-review",
    link?.page || home.url,
    link ? "a[href]" : "h1, h2",
    link ? { href: link.url.href, text: link.text } : section ? { heading: section.text } : null,
    null,
    section ? sectionNote(section) : null,
  );
  checks.push(routeCheck("business-identity-route", identityLink, identitySection));
  checks.push(routeCheck("service-details-route", serviceLink, serviceSection));
  checks.push(routeCheck("faq-guide-route", guideLink, guideSection));
  checks.push(record("price-route", information, priceLink || priceSection ? "confirmed" : "unverified", priceLink?.page || home.url, priceLink ? "a[href]" : "h1, h2", priceLink ? { href: priceLink.url.href, text: priceLink.text } : priceSection ? { heading: priceSection.text } : null, priceLink || priceSection ? null : "料金公開が事業に適しているか、公開HTMLだけでは判断できないため除外しました。", priceSection ? sectionNote(priceSection) : null));
  const keyRoutes = [identityLink, serviceLink, guideLink, priceLink].filter(Boolean);
  const keySections = [identitySection, serviceSection, guideSection, priceSection].filter(Boolean);
  const reachableKeyRoutes = keyRoutes.filter((link) => reachableUrls.has(link.url.href));
  const reachabilityStatus = reachableKeyRoutes.length || keySections.length
    ? "confirmed"
    : keyRoutes.length
      ? "unverified"
      : "needs-review";
  checks.push(record(
    "key-page-reachability",
    information,
    reachabilityStatus,
    reachableKeyRoutes[0]?.url.href || keyRoutes[0]?.page || home.url,
    "retrieved same-origin pages linked from the inspected site",
    [
      ...reachableKeyRoutes.map((link) => ({ url: link.url.href, linkedFrom: link.page })),
      ...keySections.map((heading) => ({ heading: heading.text, page: home.url })),
    ],
    reachabilityStatus === "unverified"
      ? "関連するページ候補は見つかりましたが、許可された取得範囲内で到達を確認できませんでした。"
      : null,
  ));

  const descriptionOk = Boolean(home.description);
  const canonical = safeCanonical(home.canonical);
  const indexBlocked = /\bnoindex\b/i.test(home.robots);
  checks.push(record("search-description", acquisition, descriptionOk ? "confirmed" : "needs-review", home.url, 'meta[name="description"]', home.description || null));
  checks.push(record("canonical-declaration", acquisition, canonical ? "confirmed" : "needs-review", home.url, 'link[rel~="canonical"]', canonical || home.canonical || null));
  checks.push(record("indexing-directive", acquisition, indexBlocked ? "needs-review" : "confirmed", home.url, 'meta[name="robots"], meta[name="googlebot"], X-Robots-Tag', home.robots || "no explicit noindex directive observed"));
  checks.push(record("social-sharing-title", acquisition, home.ogTitle ? "confirmed" : "needs-review", home.url, 'meta[property="og:title"]', home.ogTitle || null));
  checks.push(record("social-sharing-description", acquisition, home.ogDescription ? "confirmed" : "needs-review", home.url, 'meta[property="og:description"]', home.ogDescription || null));

  const contact = valueForRoute(allLinks, ROUTES.contact);
  const directContact = pages.flatMap((page) => page.links.map((link) => ({ ...link, page: page.url })))
    .find((link) => /^(?:mailto:|tel:)/i.test(link.href)) || null;
  const formPage = pages.find((page) => page.inquiryForms > 0) || null;
  const formFound = Boolean(formPage);
  const directMethod = directContact || (formFound ? { href: null, text: "公開ページに問い合わせフォーム要素を確認", page: formPage.url } : null);
  const actionLink = allLinks.find((link) => isActionText(link.text));
  const actionButton = actionLink ? null
    : pages.flatMap((page) => page.buttons.map((button) => ({ ...button, page: page.url })))
        .find((button) => isActionText(button.text)) || null;
  const rootOrigin = new URL(home.url).origin;
  const externalContact = externalContactLink(pages, rootOrigin);
  const externalNote = externalContact
    ? `「${externalContact.text}」という外部リンクを確認しました（遷移先の動作確認はしていません）。`
    : null;
  const contactPath = contactWithinTwoClicks(pages, rootOrigin, reachableUrls)
    || (externalContact ? { href: externalContact.href, text: externalContact.text, depth: externalContact.page === home.url ? 1 : 2, external: true } : null);
  const reassurance = valueForRoute(allLinks, ROUTES.reassurance);
  const contactRouteConfirmed = Boolean(directContact || formFound || externalContact || (contact && reachableUrls.has(contact.url.href)));
  const contactRouteStatus = contactRouteConfirmed ? "confirmed" : contact ? "unverified" : "needs-review";
  checks.push(record(
    "contact-route",
    inquiry,
    contactRouteStatus,
    contact?.page || directContact?.page || formPage?.url || externalContact?.page || home.url,
    "a[href] / form",
    contact ? { href: contact.url.href, text: contact.text } : directContact ? { href: directContact.href, text: directContact.text } : formPage ? { page: formPage.url, text: "公開ページに問い合わせフォーム要素を確認" } : externalContact ? { href: externalContact.href, text: externalContact.text, external: true } : null,
    contactRouteStatus === "unverified" ? "問い合わせ先候補のページを取得できず、到達性を確認できませんでした。" : null,
    !contact && !directContact && !formPage ? externalNote : null,
  ));
  const contactRouteUnverified = Boolean(contact && !reachableUrls.has(contact.url.href) && !externalContact);
  checks.push(record(
    "direct-contact-method",
    inquiry,
    directMethod || externalContact ? "confirmed" : contactRouteUnverified ? "unverified" : "needs-review",
    directMethod?.page || externalContact?.page || contact?.page || home.url,
    "a[href^=mailto:] / a[href^=tel:] / form / 外部導線リンク",
    directMethod ? { href: directMethod.href || null, text: directMethod.text || null, forms: formFound } : externalContact ? { href: externalContact.href, text: externalContact.text, external: true } : contactRouteUnverified ? { href: contact.url.href, text: contact.text, forms: "未取得" } : { forms: 0 },
    contactRouteUnverified && !directMethod ? "問い合わせ先候補のページを取得できず、フォームの有無を確認できませんでした。" : null,
    !directMethod ? externalNote : null,
  ));
  checks.push(record("action-wording", inquiry, actionLink || actionButton ? "confirmed" : "needs-review", actionLink?.page || actionButton?.page || home.url, actionLink ? "a" : "button", actionLink ? { href: actionLink.url.href, text: actionLink.text } : actionButton ? { button: actionButton.text } : allLinks.slice(0, 8).map((link) => link.text), null, actionButton ? `ボタン「${actionButton.text}」を確認しました。` : null));
  checks.push(record(
    "contact-reachability",
    inquiry,
    contactPath?.unverified ? "unverified" : contactPath ? "confirmed" : "needs-review",
    home.url,
    "same-origin links / mailto / tel",
    contactPath && !contactPath.unverified ? { href: contactPath.href, text: contactPath.text, clicks: contactPath.depth } : null,
    contactPath?.unverified ? "問い合わせ先候補は見つかりましたが、対象ページを取得できず到達性を確認できませんでした。" : null,
    contactPath?.external ? externalNote : null,
  ));
  checks.push(record("reassurance-route", inquiry, reassurance ? "confirmed" : "needs-review", reassurance?.page || home.url, "a[href]", reassurance ? { href: reassurance.url.href, text: reassurance.text } : null));

  return checks;
}

function pageLinks(pages, rootOrigin) {
  const seen = new Set();
  const links = [];
  for (const page of pages) {
    for (const link of discoverableLinks(page, rootOrigin)) {
      const key = link.url.href;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ ...link, page: page.url });
    }
  }
  return links;
}

function skippedPageReason(error) {
  const reasons = {
    "page-too-large": "ページ容量の上限を超えました。",
    timeout: "取得が時間内に完了しませんでした。",
    unreachable: "ページに接続できませんでした。",
    unavailable: "ページを取得できませんでした。",
    "not-html": "HTMLページではありませんでした。",
    "redirect-limit": "転送回数が上限を超えました。",
    "redirect-blocked": "同じサイト内の安全な転送先を確認できませんでした。",
  };
  return reasons[error?.message] || "ページを取得できませんでした。";
}

async function inspectSite(inputUrl) {
  const initial = publicWebUrl(inputUrl);
  if (!initial) throw new Error("invalid-url");
  const trustedHostname = initial.hostname.toLowerCase().replace(/\.$/, "");
  const scanDeadline = Date.now() + MAX_SCAN_TIME_MS;
  const first = await fetchPublicHtml(initial, trustedHostname, scanDeadline);
  const rootOrigin = first.url.origin;
  const pages = [];
  const seen = new Set();
  const reachableUrls = new Set([initial.href, first.url.href]);
  const skippedPages = [];

  const parseResult = async (result) => {
    const extractor = makePageExtractor(result.url.href, result.robotsHeader);
    const parsed = await extractor.parse(result.html);
    pages.push(parsed);
    seen.add(result.url.href);
  };

  await parseResult(first);
  const queue = discoverableLinks(pages[0], rootOrigin)
    .filter((link) => relevance(link) > 0)
    .sort((a, b) => relevance(b) - relevance(a));
  const attempted = new Set([first.url.href]);
  let pageAttempts = 1;

  while (queue.length && pageAttempts < MAX_PAGE_COUNT) {
    const next = queue.shift();
    if (attempted.has(next.url.href)) continue;
    attempted.add(next.url.href);
    pageAttempts += 1;
    try {
      const result = await fetchPublicHtml(next.url, trustedHostname, scanDeadline);
      if (result.url.origin !== rootOrigin) {
        skippedPages.push({
          url: next.url.href,
          reason: "別のサイトへ転送されたため取得しませんでした。",
        });
        continue;
      }
      await parseResult(result);
      reachableUrls.add(next.url.href);
      reachableUrls.add(result.url.href);
      for (const link of discoverableLinks(pages[pages.length - 1], rootOrigin)) {
        if (!seen.has(link.url.href) && relevance(link) > 0 && !queue.some((item) => item.url.href === link.url.href)) {
          queue.push(link);
        }
      }
      queue.sort((a, b) => relevance(b) - relevance(a));
    } catch (error) {
      skippedPages.push({
        url: next.url.href,
        reason: skippedPageReason(error),
      });
      if (Date.now() >= scanDeadline) break;
    }
  }

  const links = pageLinks(pages, rootOrigin);
  const checks = buildChecks(pages, initial.href, links, reachableUrls);
  const score = calculateInspectorScore(checks);
  return {
    inspectedAt: new Date().toISOString(),
    requestedUrl: initial.href,
    inspectedPages: pages.map((page) => ({
      url: page.url,
      title: page.title,
      retrievalStatus: "complete",
      linksFound: page.links.length,
      formsFound: page.forms,
    })),
    skippedPages,
    score,
    limitations: [
      "公開HTMLを対象にした簡易点検です。画面の実際の見え方、アクセス解析、売上、検索順位、問い合わせ成果は確認できません。",
      "取得できなかったページは採点対象から除外しています。料金情報が必要な事業かどうかも、公開情報だけでは判断しません。",
      "点数は試作段階のチェックリスト集計で、事業やホームページ全体の評価ではありません。",
      ...(Date.now() >= scanDeadline ? ["安全上の時間上限に達したため、残りのページは取得していません。"] : []),
    ],
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin") || "";
    const headers = responseHeaders(origin);
    const presentedToken = request.headers.get("x-inspector-service-token") || "";
    if (!env.PAGES_SERVICE_TOKEN || !constantTimeEqual(presentedToken, env.PAGES_SERVICE_TOKEN)) {
      return json({ error: "unauthorized-service-call" }, 403);
    }

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: "method-not-allowed" }, 405, headers);
    if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "origin-not-allowed" }, 403);
    if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return json({ error: "json-required" }, 415, headers);
    }

    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      return json({ error: "request-too-large" }, 413, headers);
    }

    let body;
    try {
      const raw = await readRequestText(request, MAX_REQUEST_BYTES);
      if (raw === null) return json({ error: "request-too-large" }, 413, headers);
      body = JSON.parse(raw);
    } catch {
      return json({ error: "invalid-request" }, 400, headers);
    }

    if (body?.authorized !== true || body?.consentPublicPages !== true) {
      return json({ error: "consent-required" }, 400, headers);
    }

    const clientIp = request.headers.get("x-inspector-client-ip") || "";
    if (!clientIp || clientIp.length > 64 || !env.INSPECTOR_RATE_LIMITER || !env.PAGES_SERVICE_TOKEN) {
      return json({ error: "rate-limit-unavailable" }, 503, headers);
    }

    let rateLimit;
    try {
      const key = await hashClientKey(clientIp, env.PAGES_SERVICE_TOKEN);
      rateLimit = await env.INSPECTOR_RATE_LIMITER.limit({ key });
    } catch {
      return json({ error: "rate-limit-unavailable" }, 503, headers);
    }
    if (!rateLimit || typeof rateLimit.success !== "boolean") {
      return json({ error: "rate-limit-unavailable" }, 503, headers);
    }
    if (!rateLimit.success) {
      return json({ error: "rate-limited" }, 429, { ...headers, "retry-after": "60" });
    }

    try {
      const report = await inspectSite(body.url);
      return json(report, 200, headers);
    } catch (error) {
      const messages = {
        "invalid-url": "URLをご確認ください。公開サイトのhttpまたはhttps URLを入力してください。",
        "page-too-large": "ページ容量が上限を超えたため点検できませんでした。",
        timeout: "サイトへの接続が時間内に完了しませんでした。",
        unreachable: "サイトに接続できませんでした。",
        unavailable: "サイトが応答しないか、公開ページを取得できませんでした。",
        "not-html": "HTMLの公開ページを確認できませんでした。",
        "redirect-limit": "転送回数が上限を超えたか、転送先を確認できませんでした。",
        "redirect-blocked": "安全確認のため、この転送先は点検できませんでした。",
      };
      const code = messages[error?.message] ? error.message : "inspection-failed";
      return json({ error: code, message: messages[code] || "点検中に問題が発生しました。時間をおいて再度お試しください。" }, 422, headers);
    }
  },
};
