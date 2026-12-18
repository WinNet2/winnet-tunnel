import https from "node:https";
import { addEvent, getConfig, getSetting, listBridges, setSetting, type BridgeRow } from "./store";
import { isLive, sh } from "./system";
import { dropSuggestions, publishSuggestion } from "./tgbot";
import { bridgeProtos, bridgeProviders, connectAddress, hostOf, sniOf } from "./xray";
import { CDN_LABEL, type Cdn, type DomainSet, type Proto } from "./types";
import { getBridgeMon, migrateLegacy, pruneRt, rtOf, saveBridgeMon, type BridgeMonCfg, type CdnState } from "./bridgemon";

const FAIL_TO_DOWN = 3;
const OK_TO_UP = 3;
const COOLDOWN = 600_000;
const INTERVAL = 30_000;

/** تنظیمات هوشمند سوئیچ خودکار CDN (پیش‌فرض‌ها همان ارزیابی فعلی هستند). */
export interface CdnSettings {
  /** تعداد شکست پیاپی برای قطعی‌شدن CDN (پیش‌فرض ۳). */
  failRounds: number;
  /** تعداد موفقیت پیاپی برای بازگشت CDN (پیش‌فرض ۳). */
  recoverRounds: number;
  /** حداقل فاصله‌ی بین دو سوئیچ (دقیقه؛ پیش‌فرض ۱۰). */
  cooldownMin: number;
}

export const DEFAULT_CDN_SETTINGS: CdnSettings = { failRounds: FAIL_TO_DOWN, recoverRounds: OK_TO_UP, cooldownMin: COOLDOWN / 60_000 };

function cdnSettingInt(v: unknown, fallback: number, min: number, max: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeCdnSettings(raw: unknown): CdnSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    failRounds: cdnSettingInt(o.failRounds, DEFAULT_CDN_SETTINGS.failRounds, 1, 10),
    recoverRounds: cdnSettingInt(o.recoverRounds, DEFAULT_CDN_SETTINGS.recoverRounds, 1, 10),
    cooldownMin: cdnSettingInt(o.cooldownMin, DEFAULT_CDN_SETTINGS.cooldownMin, 0, 1440),
  };
}

const cdnSettingsKey = (bid: string) => `cdnconf:${bid}`;

export async function getCdnSettings(bid: string): Promise<CdnSettings> {
  return normalizeCdnSettings(await getSetting<unknown>(cdnSettingsKey(bid), {}));
}

export async function saveCdnSettings(bid: string, patch: unknown): Promise<CdnSettings> {
  const cur = await getCdnSettings(bid);
  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const next = normalizeCdnSettings({ ...cur, ...p });
  await setSetting(cdnSettingsKey(bid), next);
  return next;
}

export const CHALLENGE_HINT =
  "به تست‌ها چالش امنیتی (cf-mitigated) می‌دهد؛ وضعیت واقعی قابل تشخیص نیست و سوئیچی انجام نمی‌شود. در پنل Cloudflare گزینه‌ی Bot Fight Mode را خاموش کنید یا برای دامنه قانون Skip بسازید (راهنما بالای همین بخش).";

const CDN_ONLY_CODES = [401, 403, 407, 429];
const HTML_RE = /<html|<!doctype|cloudflare|cf-ray/i;
const CHALLENGE_RE = /^cf-mitigated:\s*challenge/im;
const MARK = "__WN__";

/**
 * تست واقعی یک مسیر CDN برای یک پروتکل (دامنه/Host/SNI واقعی روی IP تمیز).
 * همه‌ی پروتکل‌ها با یک روش سنجیده می‌شوند: زمان تا اولین بایت پاسخ (time_starttransfer)
 * از یک درخواست واقعی به همان مسیر CDN و همان پروتکل.
 * - هدر cf-mitigated: challenge = blocked (نه سالم، نه قطع).
 * - HTTPUpgrade: فقط 101 سالم است.
 * - WebSocket: 101 یا 400 سالم است.
 * - XHTTP: پاسخ 1xx..4xx سالم است؛ کدهای مخصوص CDN فقط با بدنه‌ی HTML ناسالم‌اند.
 */
export async function probeEndpoint(d: DomainSet, proto: Proto, port: number, path: string) {
  const addr = connectAddress(d);
  const sni = sniOf(d);
  const host = hostOf(d);
  const target = `-H 'Host: ${host}' --connect-to '${sni}:${port}:${addr}:${port}' 'https://${sni}:${port}${path}'`;
  const upgrade = proto === "ws" || proto === "httpupgrade";
  const flags = upgrade
    ? `${proto === "httpupgrade" ? "--http1.1 " : ""}-H 'Connection: Upgrade' -H 'Upgrade: websocket' --max-time 5 -o /dev/null`
    : "--max-time 8 -o -";
  const timing = "%{time_starttransfer}";

  const r = await sh(`curl -sk -D - ${flags} -w '\\n${MARK}%{http_code} ${timing}' ${target} 2>/dev/null`, 12000);
  const i = r.stdout.lastIndexOf(MARK);
  const raw = i >= 0 ? r.stdout.slice(0, i) : r.stdout;
  const [c, t] = (i >= 0 ? r.stdout.slice(i + MARK.length) : "").trim().split(" ");
  const code = Number(c) || 0;
  const ms = code && t ? Math.round(Number(t) * 1000) : null;

  const cut = raw.indexOf("\r\n\r\n");
  const head = cut >= 0 ? raw.slice(0, cut) : raw;
  const body = cut >= 0 ? raw.slice(cut + 4, cut + 4004) : "";

  if (CHALLENGE_RE.test(head)) return { code, ms: null, ok: false, blocked: true };
  if (proto === "httpupgrade") return { code, ms, ok: code === 101, blocked: false };
  if (proto === "ws") return { code, ms, ok: code === 101 || code === 400, blocked: false };

  const fromCdn = CDN_ONLY_CODES.includes(code) && HTML_RE.test(body);
  return { code, ms, ok: code >= 100 && code < 500 && !fromCdn, blocked: false };
}

// ───────────── اندازه‌گیری پایدار تأخیر پروتکل (v1.3) ─────────────
// قبلاً یک curl تک‌نمونه time_starttransfer می‌گرفت. اینجا هر پروتکل:
//   یک درخواست گرم‌کردن (دور ریخته می‌شود) + ۳ نمونه‌ی پشت‌سرهم
// همه با HTTP/1.1 (ALPN ثابت) و همان Host/SNI/مسیر؛ عدد نهایی میانه‌ی ۳ نمونه است.
// TTFB از لحظه‌ی شروع اتصال تا رسیدن هدر پاسخ است تا برای هر سه پروتکل هم‌معنی باشد.
const PROTO_SAMPLES = 3;

interface ProtoProbe {
  code: number;
  ms: number | null;
  ok: boolean;
  blocked: boolean;
  samples?: number;
}

function probeVerdict(proto: Proto, code: number, blocked: boolean, body: string): { ok: boolean; blocked: boolean } {
  if (blocked) return { ok: false, blocked: true };
  if (proto === "httpupgrade") return { ok: code === 101, blocked: false };
  if (proto === "ws") return { ok: code === 101 || code === 400, blocked: false };
  const fromCdn = CDN_ONLY_CODES.includes(code) && HTML_RE.test(body);
  return { ok: code >= 100 && code < 500 && !fromCdn, blocked: false };
}

/** یک تلاش واقعی HTTPS با SNI و Host همان دامنه، به IP انتخاب‌شده (معادل curl --connect-to). */
function probeProtoOnce(d: DomainSet, proto: Proto, port: number, path: string, timeoutMs: number): Promise<ProtoProbe> {
  const upgrade = proto === "ws" || proto === "httpupgrade";
  const addr = connectAddress(d);
  const sni = sniOf(d);
  const host = hostOf(d);
  return new Promise((resolve) => {
    let done = false;
    let hard: ReturnType<typeof setTimeout> | null = null;
    const t0 = process.hrtime.bigint();
    const elapsed = () => Number(process.hrtime.bigint() - t0) / 1e6;

    const finish = (v: ProtoProbe) => {
      if (done) return;
      done = true;
      if (hard) clearTimeout(hard);
      try { req.destroy(); } catch { /* ignore */ }
      resolve(v);
    };
    const failed = () => finish({ code: 0, ms: null, ok: false, blocked: false });

    let req: ReturnType<typeof https.request>;
    try {
      req = https.request({
        host: addr,
        port,
        path,
        method: "GET",
        servername: sni,
        headers: { Host: host, ...(upgrade ? { Connection: "Upgrade", Upgrade: "websocket" } : {}) },
        rejectUnauthorized: false, // مثل curl -k؛ اعتبار گواهی وظیفه‌ی مرورگر کاربر است
        agent: false,
        // http.request در تایپ‌های Node این گزینه را ندارد ولی tls آن را می‌شناسد.
        ...({ ALPNProtocols: ["http/1.1"] } as Record<string, unknown>),
      } as unknown as https.RequestOptions, (res) => {
        const code = res.statusCode ?? 0;
        const ms = Math.round(elapsed());
        const headers = res.headers;
        const cf = String(headers["cf-mitigated"] ?? "").toLowerCase();
        const blocked = cf.includes("challenge");
        if (blocked) {
          res.resume();
          finish({ code, ms: null, ok: false, blocked: true });
          return;
        }
        // فقط پاسخ‌های مشکوک CDN نیاز به دیدن بدنه دارند تا HTML چالش را تشخیص دهیم.
        if (proto === "xhttp" && CDN_ONLY_CODES.includes(code)) {
          let body = "";
          let ended = false;
          const verdict = () => {
            if (ended) return;
            ended = true;
            const v = probeVerdict(proto, code, false, body);
            finish({ code, ms: v.ok ? ms : null, ok: v.ok, blocked: false });
          };
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => { if (body.length < 4096) body += chunk.slice(0, 4096 - body.length); });
          res.on("end", verdict);
          res.on("error", verdict);
          setTimeout(verdict, 1500);
          return;
        }
        const v = probeVerdict(proto, code, false, "");
        res.resume();
        finish({ code, ms: v.ok ? ms : null, ok: v.ok, blocked: false });
      });
    } catch {
      failed();
      return;
    }

    req.on("upgrade", (res, socket) => {
      const code = res.statusCode ?? 0;
      const v = probeVerdict(proto, code, false, "");
      const ms = Math.round(elapsed());
      socket.destroy();
      finish({ code, ms: v.ok ? ms : null, ok: v.ok, blocked: false });
    });
    req.on("error", failed);
    req.setTimeout(timeoutMs, failed);
    hard = setTimeout(failed, timeoutMs + 500);
    req.end();
  });
}

/**
 * تأخیر پایدار یک پروتکل: ۱ درخواست گرم‌کردن + ۳ نمونه؛ median سه نمونه.
 * اگر هر نمونه بلاک/ناموفق باشد، سالم نیست و عدد مقایسه‌ای هم نداریم (health و latency جدا).
 */
export async function probeProtoEndpoint(d: DomainSet, proto: Proto, port: number, path: string): Promise<ProtoProbe> {
  const times: number[] = [];
  let lastCode = 0;
  for (let i = 0; i <= PROTO_SAMPLES; i++) {
    const r = await probeProtoOnce(d, proto, port, path, 6000);
    if (r.blocked) return { code: r.code, ms: null, ok: false, blocked: true };
    lastCode = r.code;
    if (!r.ok || r.ms === null) return { code: r.code, ms: null, ok: false, blocked: false };
    if (i > 0) times.push(r.ms); // نمونه‌ی اول فقط گرم‌کردن است
  }
  times.sort((a, b) => a - b);
  return { code: lastCode, ms: times[Math.floor(times.length / 2)], ok: true, blocked: false, samples: times.length };
}

const names = (list: Cdn[]) => list.map((c) => CDN_LABEL[c]).join("، ");
const sameSet = (a: Cdn[], b: Cdn[]) => a.length === b.length && a.every((x) => b.includes(x));

interface Run {
  running: boolean;
  timer?: ReturnType<typeof setInterval>;
}
const gg = globalThis as typeof globalThis & { __winnetCdnRun?: Run };
const RUN: Run = (gg.__winnetCdnRun ??= { running: false });

/** CDN آماده‌ی استفاده در یک بریج (فعال، Address و SNI دارد). */
const readyCdns = (b: BridgeRow): Cdn[] => bridgeProviders(b.cdn).filter((c) => !!sniOf(b.cdn.providers[c]));

/**
 * تصمیم سوئیچ CDN یک بریج روی پورتال (ایران).
 * تنظیم نهایی در bmon همان بریج ذخیره می‌شود و بریج در گزارش بعدی آن را می‌گیرد.
 */
async function cdnDecide(b: BridgeRow, provs: Cdn[], mon: BridgeMonCfg, settings: CdnSettings) {
  const rt = rtOf(b.id);
  const cur = mon.cdnOverride;
  const isDown = (c: Cdn) => !!rt.cdn.get(c)?.down;
  const chosen = mon.cdnPriority.find((c) => provs.includes(c) && !isDown(c));
  const tag = `بریج «${b.name}»: `;

  if (!mon.cdnAuto) {
    const active = provs.filter((c) => !cur.includes(c));
    const downActive = active.filter(isDown);
    const excluded = cur.length ? ` (${names(cur)} کنار گذاشته شده است)` : "";
    if (!chosen) {
      rt.cdnNote = "هیچ CDN سالمی وجود ندارد.";
      await dropSuggestions("cdn", b.id);
      return;
    }
    if (!downActive.length) {
      rt.cdnNote = `همه‌ی CDNهای فعال (${names(active)}) سالم‌اند؛ سوئیچ خودکار خاموش است و چیزی تغییر نمی‌کند${excluded}.`;
      await dropSuggestions("cdn", b.id);
      return;
    }
    rt.cdnNote = `${names(downActive)} قطع است؛ منتظر تأیید شما برای استفاده از ${CDN_LABEL[chosen]}.`;
    await publishSuggestion({
      kind: "cdn",
      target: `${b.id}:${chosen}`,
      title: `پیشنهاد سوئیچ CDN · ${b.name}`,
      body: `${names(downActive)} قطع است. فقط از ${CDN_LABEL[chosen]} استفاده شود؟`,
    });
    return;
  }

  await dropSuggestions("cdn", b.id);
  const desired = chosen ? provs.filter((c) => c !== chosen) : [];
  if (sameSet(desired, cur)) {
    rt.cdnNote = chosen
      ? `${CDN_LABEL[chosen]} طبق اولویت فعال است${desired.length ? `؛ ${names(desired)} کنار گذاشته شد` : ""}.`
      : "هیچ CDN سالمی نیست؛ همه‌ی مسیرها فعال نگه داشته شده‌اند.";
    return;
  }

  const active = provs.filter((c) => !cur.includes(c));
  const fullDown = active.length > 0 && active.every(isDown);
  if (!fullDown && settings.cooldownMin > 0 && Date.now() - rt.lastCdnSwitch < settings.cooldownMin * 60_000) {
    rt.cdnNote = `تغییر لازم است؛ تا ${settings.cooldownMin} دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل CDN.`;
    return;
  }
  rt.lastCdnSwitch = Date.now();
  await saveBridgeMon(b.id, { cdnOverride: desired });
  const msg = chosen
    ? `CDN فعال: ${CDN_LABEL[chosen]}${desired.length ? ` (${names(desired)} کنار گذاشته شد)` : ""}`
    : "هیچ CDN سالمی نیست؛ همه مسیرها دوباره فعال شدند";
  rt.cdnNote = "به‌صورت خودکار سوئیچ شد. " + msg;
  const downNames = provs.filter(isDown).map((c) => CDN_LABEL[c]);
  const chosenMs = chosen ? rt.cdn.get(chosen)?.latencyMs : null;
  const evalText = chosen
    ? `بر اساس آخرین ارزیابی، ${downNames.length ? `${downNames.join("، ")} قطع بود و ` : ""}${CDN_LABEL[chosen]}${chosenMs != null ? ` با ${chosenMs} ms` : ""} بهترین گزینه‌ی سالم است؛ تانل CDN به «${CDN_LABEL[chosen]}» سوئیچ شد`
    : "بر اساس آخرین ارزیابی هیچ CDN سالمی وجود نداشت؛ همه‌ی مسیرهای CDN دوباره فعال شدند";
  await addEvent(chosen ? "warn" : "error", "cdn", tag + evalText);
}

/** یک بار ارزیابی CDNهای یک بریج از پورتال. */
async function cdnTickBridge(b: BridgeRow) {
  const mon = await getBridgeMon(b.id);
  const settings = await getCdnSettings(b.id);
  const rt = rtOf(b.id);
  const protos = bridgeProtos(b.cdn);
  const proto: Proto | undefined = mon.protoActive && protos.includes(mon.protoActive) ? mon.protoActive : protos[0];
  if (!proto) {
    rt.cdn.clear();
    rt.cdnNote = "";
    await dropSuggestions("cdn", b.id);
    return;
  }
  const { port, path } = b.cdn.protocols[proto];
  const provs = readyCdns(b);
  if (!provs.length) return;

  await Promise.all(
    provs.map(async (c) => {
      const r = await probeEndpoint(b.cdn.providers[c], proto, port, path);
      const prev = rt.cdn.get(c);

      if (r.blocked) {
        rt.cdn.set(c, {
          cdn: c,
          code: r.code,
          ok: null,
          down: prev?.down ?? false,
          blocked: true,
          latencyMs: null,
          fails: prev?.fails ?? 0,
          oks: prev?.oks ?? 0,
          checkedAt: Date.now(),
        });
        if (!prev?.blocked) void addEvent("warn", "cdn", `بریج «${b.name}»: CDN «${CDN_LABEL[c]}» ${CHALLENGE_HINT}`);
        return;
      }

      const fails = r.ok ? 0 : (prev?.fails ?? 0) + 1;
      const oks = r.ok ? (prev?.oks ?? 0) + 1 : 0;
      let down = prev?.down ?? false;
      if (!down && fails >= settings.failRounds) down = true;
      else if (down && oks >= settings.recoverRounds) down = false;
      const st: CdnState = { cdn: c, code: r.code, ok: r.ok, down, blocked: false, latencyMs: r.ms, fails, oks, checkedAt: Date.now() };
      rt.cdn.set(c, st);
      if (prev?.blocked) void addEvent("ok", "cdn", `بریج «${b.name}»: چالش امنیتی CDN «${CDN_LABEL[c]}» برطرف شد`);
      if (!prev?.down && down) void addEvent("warn", "cdn", `بریج «${b.name}»: CDN «${CDN_LABEL[c]}» قطع شد (کد ${r.code || "timeout"})`);
      if (prev?.down && !down) void addEvent("ok", "cdn", `بریج «${b.name}»: CDN «${CDN_LABEL[c]}» برگشت`);
    }),
  );

  const blocked = provs.filter((c) => rt.cdn.get(c)?.blocked);
  if (blocked.length) {
    rt.cdnNote = `${names(blocked)} ${CHALLENGE_HINT}`;
    await dropSuggestions("cdn", b.id);
    return;
  }
  await cdnDecide(b, provs, mon, settings);
}

/** ارزیابی همه‌ی بریج‌های پورتال. */
export async function cdnTick() {
  if (RUN.running || !isLive()) return;
  RUN.running = true;
  try {
    const cfg = await getConfig();
    if (cfg.role !== "iran") return;
    const bridges = await listBridges();
    await migrateLegacy(bridges[0]?.id);
    pruneRt(bridges.map((b) => b.id));
    for (const b of bridges) await cdnTickBridge(b).catch(() => {});
  } catch {
    /* next tick */
  } finally {
    RUN.running = false;
  }
}

/** ارزیابی فوری یک بریج (برای دکمه‌ی تست). */
export async function cdnTickFor(bid: string) {
  const b = (await listBridges()).find((x) => x.id === bid);
  if (b) await cdnTickBridge(b).catch(() => {});
}

/** ذخیره‌ی سوئیچ خودکار و اولویت CDN یک بریج. */
export async function saveCdnMonFor(bid: string, autoSwitch: boolean, priority: Cdn[]) {
  rtOf(bid).lastCdnSwitch = 0;
  await saveBridgeMon(bid, { cdnAuto: autoSwitch, cdnPriority: priority });
  await dropSuggestions("cdn", bid);
}

/** وضعیت زنده‌ی CDNهای یک بریج برای نمایش. */
export function cdnViewOf(bid: string) {
  const rt = rtOf(bid);
  return { states: [...rt.cdn.values()], note: rt.cdnNote };
}

export function startCdnMon() {
  if (RUN.timer) return;
  RUN.timer = setInterval(() => void cdnTick(), INTERVAL);
  setTimeout(() => void cdnTick(), 8000);
}

export type { Proto, BridgeMonCfg };
