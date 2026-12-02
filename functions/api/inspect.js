async function readLimitedText(request, limit) {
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

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("origin");
  const requestOrigin = new URL(request.url).origin;
  if (origin !== requestOrigin) {
    return json({ error: "origin-not-allowed" }, 403);
  }

  const mediaType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return json({ error: "json-required" }, 415);
  }

  if (env.INSPECTOR_ENABLED !== "true") {
    return json({
      error: "not-ready",
      message: "Inspectorは現在準備中です。診断機能の公開までお待ちください。",
    }, 503);
  }

  if (!env.INSPECTOR_SERVICE_TOKEN) {
    return json({ error: "service-not-configured" }, 503);
  }

  if (!env.INSPECTOR_WORKER || typeof env.INSPECTOR_WORKER.fetch !== "function") {
    return json({ error: "service-not-configured" }, 503);
  }

  let body;
  try {
    const raw = await readLimitedText(request, 4096);
    if (raw === null) return json({ error: "request-too-large" }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "invalid-request" }, 400);
  }

  if (body?.authorized !== true || body?.consentPublicPages !== true || typeof body.url !== "string") {
    return json({ error: "consent-required" }, 400);
  }

  const clientIp = request.headers.get("cf-connecting-ip") || "";
  if (!clientIp || clientIp.length > 64) {
    return json({ error: "client-identity-unavailable" }, 503);
  }

  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-inspector-service-token": env.INSPECTOR_SERVICE_TOKEN,
    "x-inspector-client-ip": clientIp,
  });
  const upstream = new Request("https://inspector-service.internal/scan", {
    method: "POST",
    headers,
    body: JSON.stringify({
      url: body.url,
      authorized: true,
      consentPublicPages: true,
    }),
  });

  try {
    return await env.INSPECTOR_WORKER.fetch(upstream);
  } catch {
    return json({
      error: "service-unavailable",
      message: "点検サービスに接続できませんでした。時間をおいて再度お試しください。",
    }, 503);
  }
}
