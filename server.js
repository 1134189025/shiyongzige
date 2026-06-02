import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT || 5173);
const DIST_DIR = join(process.cwd(), "dist");
const CHECK_ENDPOINT = process.env.CHECK_ENDPOINT || "https://cha.nerver.cc/api/v1/check";
const MAX_BODY_BYTES = 256 * 1024;

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(new Error("请求内容过大"));
        request.destroy();
      }
    });

    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("请求 JSON 格式不正确"));
      }
    });
    request.on("error", reject);
  });
}

function normalizeCheckResponse(payload) {
  const results = Array.isArray(payload.results) ? payload.results : [payload];

  return results.map((item, index) => ({
    id: index + 1,
    account: item.email || item.account_id || `账号 ${index + 1}`,
    status: item.eligible ? "eligible" : item.reason === "jwt-expired" ? "jwt-expired" : item.token_ok ? "not-eligible" : "invalid",
    reason: item.reason || "",
    couponState: item.coupon_state || "",
  }));
}

async function handleCheck(request, response) {
  if (request.method !== "POST") {
    sendJson(response, 405, { ok: false, error: "只支持 POST 请求" });
    return;
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, 400, { ok: false, error: error.message });
    return;
  }

  const tokens = Array.isArray(body.tokens) ? body.tokens.filter(Boolean) : [];
  if (!tokens.length) {
    sendJson(response, 400, { ok: false, error: "未识别到有效 Token" });
    return;
  }

  try {
    const upstreamResponse = await fetch(CHECK_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(tokens.length === 1 ? { token: tokens[0] } : { tokens }),
      signal: AbortSignal.timeout(35000),
    });
    const upstreamPayload = await upstreamResponse.json();

    sendJson(response, upstreamResponse.ok ? 200 : upstreamResponse.status, {
      ok: upstreamResponse.ok,
      results: normalizeCheckResponse(upstreamPayload),
      raw: upstreamPayload,
    });
  } catch (error) {
    sendJson(response, 502, {
      ok: false,
      error: "真实检测接口请求失败",
      detail: error.message,
    });
  }
}

async function serveStatic(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const requestedPath = decodeURIComponent(url.pathname);
  const safePath = normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = requestedPath === "/" ? join(DIST_DIR, "index.html") : join(DIST_DIR, safePath);

  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath)) {
    const indexHtml = await readFile(join(DIST_DIR, "index.html"));
    response.writeHead(200, { "content-type": contentTypes[".html"] });
    response.end(indexHtml);
    return;
  }

  response.writeHead(200, {
    "content-type": contentTypes[extname(filePath)] || "application/octet-stream",
  });
  createReadStream(filePath).pipe(response);
}

const server = createServer((request, response) => {
  if (request.url?.startsWith("/api/check")) {
    void handleCheck(request, response);
    return;
  }

  void serveStatic(request, response);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Trial eligibility server running at http://127.0.0.1:${PORT}/`);
  console.log(`Using check endpoint: ${CHECK_ENDPOINT}`);
});
