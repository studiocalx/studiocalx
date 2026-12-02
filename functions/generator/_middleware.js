// studioCALX Generator — access gate.
// Server-side password check for everything under /generator/.
// The password lives only in the GENERATOR_ACCESS_PASSWORD secret
// binding (Cloudflare Pages env). If it is not set, the gate fails
// closed (503) rather than letting the Generator open.
// A successful login sets an HMAC-signed, HttpOnly session cookie
// (30 days). The HMAC key is the password itself; the cookie never
// contains the password and cannot be reversed into it.

const COOKIE_NAME = "calx_gen_session";
const SESSION_DAYS = 30;

const enc = new TextEncoder();

function base64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(keyText, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(keyText),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return base64url(new Uint8Array(sig));
}

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return new Uint8Array(digest);
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function passwordMatches(submitted, expected) {
  const [a, b] = await Promise.all([sha256(submitted), sha256(expected)]);
  return constantTimeEqual(a, b);
}

async function makeSession(password) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 24 * 60 * 60;
  const sig = await hmac(password, `calx-generator:${exp}`);
  return `${exp}.${sig}`;
}

async function sessionValid(cookieHeader, password) {
  if (!cookieHeader) return false;
  const match = cookieHeader.match(
    new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`),
  );
  if (!match) return false;
  const [expText, sig] = decodeURIComponent(match[1]).split(".");
  const exp = Number(expText);
  if (!exp || !sig || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmac(password, `calx-generator:${exp}`);
  const [a, b] = await Promise.all([sha256(sig), sha256(expected)]);
  return constantTimeEqual(a, b);
}

function loginPage(error) {
  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>studioCALX / GENERATOR — Private Session</title>
<style>
:root{--paper:#F5F2EB;--ink:#242521;--acid:#D5F05B;--muted:#62635B;--line:#24252126}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--paper);color:var(--ink);font-family:Manrope,"Noto Sans JP",system-ui,sans-serif;display:grid;place-items:center;padding:24px}
.card{width:min(430px,100%);border:1px solid var(--line);background:#FBF9F5;padding:clamp(28px,5vw,44px)}
.eyebrow{font-family:"DM Mono",ui-monospace,monospace;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:10px}
.eyebrow:before{content:"";width:22px;height:1px;background:currentColor}
h1{font-size:30px;letter-spacing:-.04em;margin:18px 0 6px}
h1 .mark{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--acid);transform:rotate(-12deg);font-size:16px;vertical-align:middle;margin-right:8px}
.sub{font-family:"DM Mono",ui-monospace,monospace;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 30px}
label{display:block;font-size:12px;font-weight:700;margin-bottom:9px}
input[type=password]{width:100%;border:1px solid var(--line);background:#fff;padding:14px;font:inherit;font-size:15px;outline:none}
input[type=password]:focus{outline:2px solid var(--acid);outline-offset:2px}
button{margin-top:18px;width:100%;border:0;background:var(--ink);color:#fff;padding:15px 20px;min-height:52px;font-size:12px;font-weight:700;letter-spacing:.08em;cursor:pointer;display:flex;justify-content:space-between;align-items:center}
button:hover{background:#42443B}
.error{margin:0 0 16px;padding:12px 14px;border:1px solid #D6A28F;background:#FFF5EF;color:#773D2D;font-size:12px}
.note{margin-top:20px;font-size:11px;color:var(--muted);line-height:1.7}
</style>
</head>
<body>
<main class="card">
<p class="eyebrow">studioCALX / Generator</p>
<h1><span class="mark">✳</span>GENERATOR</h1>
<p class="sub">A private creative session</p>
${error ? '<p class="error">アクセスキーが違います。もう一度お試しください。</p>' : ""}
<form method="post" action="/generator/login">
<label for="access-key">ENTER YOUR ACCESS KEY</label>
<input id="access-key" name="access_key" type="password" autocomplete="current-password" required autofocus>
<button type="submit">UNLOCK GENERATOR <span aria-hidden="true">→</span></button>
</form>
<p class="note">このページは関係者専用です。アクセスキーはstudioCALXの管理者のみが共有します。</p>
</main>
</body>
</html>`;
  return new Response(html, {
    status: error ? 401 : 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

function lockedPage() {
  return new Response(
    "Generator is currently locked. Please contact studioCALX.",
    { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } },
  );
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const password = env.GENERATOR_ACCESS_PASSWORD;

  // Fail closed when the secret is not configured.
  if (!password) return lockedPage();

  if (path === "/generator/login") {
    if (request.method === "POST") {
      const form = await request.formData().catch(() => null);
      const submitted = form ? String(form.get("access_key") || "") : "";
      if (submitted && (await passwordMatches(submitted, password))) {
        const session = await makeSession(password);
        return new Response(null, {
          status: 302,
          headers: {
            location: "/generator/",
            "set-cookie": `${COOKIE_NAME}=${encodeURIComponent(session)}; Path=/generator; Max-Age=${SESSION_DAYS * 24 * 60 * 60}; HttpOnly; Secure; SameSite=Lax`,
            "cache-control": "no-store",
          },
        });
      }
      return loginPage(true);
    }
    return loginPage(false);
  }

  if (path === "/generator/logout") {
    return new Response(null, {
      status: 302,
      headers: {
        location: "/generator/login",
        "set-cookie": `${COOKIE_NAME}=; Path=/generator; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
        "cache-control": "no-store",
      },
    });
  }

  if (await sessionValid(request.headers.get("cookie"), password)) {
    return next();
  }
  return new Response(null, {
    status: 302,
    headers: { location: "/generator/login", "cache-control": "no-store" },
  });
}
