// WinNet Tunnel — HTTPS server for the Next.js panel (native TLS + secret entry path)
import https from "node:https";
import fs from "node:fs";
import crypto from "node:crypto";
import next from "next";

const DIR = process.env.WINNET_DIR || "/etc/winnet-tunnel";
const CERT_FILE = `${DIR}/cert/fullchain.pem`;
const KEY_FILE = `${DIR}/cert/key.pem`;
const CONF_FILE = `${DIR}/panel.json`;
const SECRET_FILE = `${DIR}/secret.key`;
const COOKIE = "wn_gate";
const PATH_COOKIE = "wn_path";
const PATH_RE = /^[A-Za-z0-9]{6,64}$/;
// Bridge → portal report endpoint. Bridges call it with POST and no browser cookies,
// and their saved URL may contain an old panel path. The route checks the node token,
// so any path ending in /api/bridge-report is accepted for POST, with or without a patch.
const REPORT_API = "/api/bridge-report";
const REPORT_RE = /^(?:\/[A-Za-z0-9]{6,64})?(\/api\/bridge-report)(\?.*)?$/;

// ── panel.json: { "port": number, "path": string, "host": string } ──────────
let conf = { port: Number(process.env.PANEL_PORT) || 8088, path: "" };
let confMtime = -1;

function readConf() {
  try {
    const st = fs.statSync(CONF_FILE);
    if (st.mtimeMs !== confMtime) {
      const j = JSON.parse(fs.readFileSync(CONF_FILE, "utf8"));
      const p = String(j.path ?? "");
      if (p && !PATH_RE.test(p)) throw new Error("invalid panel path");
      conf = { port: Number(j.port) || conf.port, path: p };
      confMtime = st.mtimeMs;
    }
  } catch {
    // keep the previous valid configuration
  }
  return conf;
}

// ── secret entry path (gate) ─────────────────────────────────────────────────
// The secret is persisted so that gate cookies stay valid across restarts and updates.
let secret;
try {
  secret = fs.readFileSync(SECRET_FILE);
} catch {
  secret = crypto.randomBytes(32);
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  } catch (e) {
    console.error(`[winnet] could not persist gate secret (${e.message})`);
  }
}

function token(p) {
  return crypto.createHmac("sha256", secret).update(`wn-gate:${p}`).digest("hex");
}

function getCookie(req, name) {
  const h = req.headers.cookie;
  if (!h) return "";
  for (const part of h.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

function same(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function notFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end("Not Found");
  return false;
}

/** Bridge report: any POST to .../api/bridge-report (old or current patch) goes to the route. */
function reportRoute(req) {
  if (req.method !== "POST") return false;
  const m = REPORT_RE.exec(req.url || "");
  if (!m) return false;
  req.url = REPORT_API + (m[2] || "");
  return true;
}

/** Returns true when the request may continue to Next.js. */
function gate(req, res) {
  if (reportRoute(req)) return true;

  const c = readConf();
  if (!c.path) return true;

  const url = req.url || "/";
  const pre = `/${c.path}`;
  const authed = same(getCookie(req, COOKIE), token(c.path));
  const prefixed = url === pre || url.startsWith(`${pre}/`) || url.startsWith(`${pre}?`);

  if (prefixed) {
    let target = url.slice(pre.length);
    if (!target.startsWith("/")) target = `/${target}`;
    req.url = target;
    if (authed) return true;

    if (req.method !== "GET" && req.method !== "HEAD") return notFound(res);

    // First visit through the secret path: set the gate cookie and reload the same
    // secret URL so the address bar keeps the path.
    const cookie = `${COOKIE}=${token(c.path)}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
    const pathCookie = `${PATH_COOKIE}=${c.path}; Path=/; Max-Age=31536000; Secure; SameSite=Lax`;
    res.writeHead(302, { Location: url, "Set-Cookie": [cookie, pathCookie], "Cache-Control": "no-store" });
    res.end();
    return false;
  }

  if (authed) return true;
  return notFound(res);
}

// ── TLS ──────────────────────────────────────────────────────────────────────
function loadTls() {
  return { key: fs.readFileSync(KEY_FILE), cert: fs.readFileSync(CERT_FILE) };
}

let tls;
try {
  tls = loadTls();
} catch (e) {
  console.error(`[winnet] TLS certificate not found in ${DIR}/cert (${e.message})`);
  process.exit(1);
}

// ── Next.js ──────────────────────────────────────────────────────────────────
const first = readConf();
const app = next({ dev: false, dir: process.cwd(), hostname: "127.0.0.1", port: first.port });
await app.prepare();
const handle = app.getRequestHandler();

const server = https.createServer({ ...tls, minVersion: "TLSv1.2" }, (req, res) => {
  // Never trust a client-supplied forwarded address: the login lockout and event
  // logs use it. Next.js only fills this header when it is missing.
  req.headers["x-forwarded-for"] = req.socket.remoteAddress || "local";
  delete req.headers["x-real-ip"];
  if (!gate(req, res)) return;
  handle(req, res).catch((err) => {
    console.error("[winnet] request error:", err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

server.on("tlsClientError", () => {});
server.on("clientError", (_err, socket) => {
  if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});
server.on("error", (err) => {
  console.error("[winnet] server error:", err.message);
  process.exit(1);
});

// Hot-reload renewed certificates without restarting the panel.
let certMtime = 0;
try {
  certMtime = fs.statSync(CERT_FILE).mtimeMs;
} catch {}
setInterval(() => {
  try {
    const m = fs.statSync(CERT_FILE).mtimeMs;
    if (m !== certMtime) {
      server.setSecureContext(loadTls());
      certMtime = m;
      console.log("[winnet] TLS certificate reloaded");
    }
  } catch {}
}, 30000).unref();

server.listen(first.port, () => {
  console.log(`[winnet] panel listening on https://0.0.0.0:${first.port}`);
});
