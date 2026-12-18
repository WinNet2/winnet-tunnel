import net from "node:net";
import { sh } from "./system";
import type { PingMode } from "./routing";

export interface PingResult {
  ok: boolean;
  ms: number | null;
  ip: string | null;
  error?: string;
}

export interface Probe {
  ok: boolean;
  ms: number | null;
  code: number;
}

interface TcpResult {
  ok: boolean;
  ms: number | null;
  error?: string;
}

const HTTPS_GEN = "https://www.gstatic.com/generate_204";
const HTTP_GEN = "http://www.gstatic.com/generate_204";
const REAL_SAMPLES = 3;

/** اتصال TCP مستقیم از همین سرور (برای Direct). */
function tcp(host: string, port: number, timeoutMs = 4000): Promise<TcpResult> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const s = net.connect({ host, port });
    let settled = false;
    const end = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      s.destroy();
      resolve({ ok, ms: ok ? Date.now() - t0 : null, error });
    };
    s.setTimeout(timeoutMs);
    s.once("connect", () => end(true));
    s.once("timeout", () => end(false, "timeout"));
    s.once("error", (e) => end(false, e.message));
  });
}

/**
 * TCP از طریق خروجی SOCKS5: فقط تا برقراری CONNECT به مقصد اندازه‌گیری می‌شود.
 * هیچ TLS و هیچ درخواست HTTP انجام نمی‌شود.
 */
function socksTcp(socksPort: number, host: string, port: number, timeoutMs = 8000): Promise<TcpResult> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const s = net.connect({ host: "127.0.0.1", port: socksPort });
    const hostBuf = Buffer.from(host, "utf8");
    let buf = Buffer.alloc(0);
    let stage = 0;
    let settled = false;
    const end = (ok: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      s.destroy();
      resolve({ ok, ms: ok ? Date.now() - t0 : null, error });
    };
    s.setTimeout(timeoutMs);
    s.once("connect", () => s.write(Buffer.from([0x05, 0x01, 0x00])));
    s.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 0) {
        if (buf.length < 2) return;
        if (buf[0] !== 0x05 || buf[1] !== 0x00) return end(false, "SOCKS auth");
        buf = buf.subarray(2);
        stage = 1;
        s.write(
          Buffer.concat([
            Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]),
            hostBuf,
            Buffer.from([(port >> 8) & 0xff, port & 0xff]),
          ]),
        );
      }
      if (stage === 1) {
        if (buf.length < 4) return;
        if (buf[0] !== 0x05) return end(false, "SOCKS");
        if (buf[1] !== 0x00) return end(false, `SOCKS ${buf[1]}`);
        end(true);
      }
    });
    s.on("timeout", () => end(false, "timeout"));
    s.on("error", (e) => end(false, e.message));
  });
}

const proxyArg = (socksPort: number | null) => (socksPort ? `--socks5-hostname 127.0.0.1:${Number(socksPort)} ` : "");

async function curl(socksPort: number | null, url: string): Promise<Probe> {
  const r = await sh(`curl -s ${proxyArg(socksPort)}--max-time 10 -o /dev/null -w '%{http_code} %{time_total}' '${url}'`, 15000);
  const [c, t] = r.stdout.trim().split(/\s+/);
  const code = Number(c) || 0;
  return { ok: code === 204 || code === 200, ms: code && t ? Math.round(Number(t) * 1000) : null, code };
}

/**
 * یک نمونه‌ی Real Delay: دو درخواست HTTPS در یک پروسه‌ی curl (و یک اتصال).
 * زمان درخواست دوم ملاک است؛ هزینه‌ی handshake اول در آن نیست.
 */
async function realSample(socksPort: number | null): Promise<Probe> {
  const get = "-o /dev/null -w '%{http_code} %{time_total}\\n'";
  const r = await sh(`curl -s ${proxyArg(socksPort)}--max-time 8 ${get} '${HTTPS_GEN}' ${get} '${HTTPS_GEN}'`, 20000);
  const last = r.stdout.trim().split("\n").pop() ?? "";
  const [c, t] = last.trim().split(/\s+/);
  const code = Number(c) || 0;
  const ok = code === 204 || code === 200;
  return { ok, ms: ok && t ? Math.round(Number(t) * 1000) : null, code };
}

/**
 * Real Delay سمت پورتال: چند نمونه‌ی پشت‌سرهم و میانه‌ی نمونه‌های موفق.
 * اگر یک نمونه شکست بخورد، ادامه داده نمی‌شود تا تست یک نود قطع، زمان زیادی نگیرد.
 */
export async function realDelay(socksPort: number | null): Promise<Probe> {
  const samples: number[] = [];
  let last: Probe = { ok: false, ms: null, code: 0 };
  for (let i = 0; i < REAL_SAMPLES; i++) {
    last = await realSample(socksPort);
    if (!last.ok || last.ms === null) break;
    samples.push(last.ms);
  }
  if (!samples.length) return last;
  samples.sort((a, b) => a - b);
  return { ok: true, ms: samples[Math.floor(samples.length / 2)], code: last.code };
}

/** آی‌پی خروجی از طریق SOCKS؛ null یعنی دریافت نشد. */
export async function exitIp(socksPort: number | null): Promise<string | null> {
  const r = await sh(`curl -s ${proxyArg(socksPort)}--max-time 10 https://api.ipify.org`, 15000);
  const ip = r.stdout.trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
}

/** بررسی یک خروجی برای مانیتور (HTTPS). */
export function probeExit(socksPort: number): Promise<Probe> {
  return curl(socksPort, HTTPS_GEN);
}

/**
 * پینگ یک مقصد.
 * - tcp: فقط اتصال TCP به مقصد (برای خروجی از طریق SOCKS، CONNECT؛ برای Direct، اتصال مستقیم به www.gstatic.com:443)
 * - http: یک درخواست کامل HTTP از طریق خروجی (شامل اتصال و DNS)
 * - real: Real Delay با اتصال گرم (همان روش مانیتور نودها)
 */
export async function pingTarget(mode: PingMode, socksPort: number | null): Promise<PingResult> {
  let ok = false;
  let ms: number | null = null;
  let error: string | undefined;

  if (mode === "tcp") {
    const r = socksPort
      ? await socksTcp(socksPort, "www.gstatic.com", 443)
      : await tcp("www.gstatic.com", 443);
    ok = r.ok;
    ms = r.ms;
    error = r.error;
  } else if (mode === "http") {
    const r = await curl(socksPort, HTTP_GEN);
    ok = r.ok;
    ms = r.ms;
    if (!ok) error = `HTTP ${r.code || "timeout"}`;
  } else {
    const r = await realDelay(socksPort);
    ok = r.ok;
    ms = r.ms;
    if (!ok) error = `HTTP ${r.code || "timeout"}`;
  }

  const ip = ok ? await exitIp(socksPort) : null;
  return { ok, ms, ip, error };
}
