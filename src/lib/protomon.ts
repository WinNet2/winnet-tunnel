import { addEvent, getConfig, getSetting, listBridges, setSetting, type BridgeRow } from "./store";
import { getTunnelUse } from "./monitor";
import { isLive } from "./system";
import { dropSuggestions, publishSuggestion } from "./tgbot";
import { CHALLENGE_HINT, probeProtoEndpoint } from "./netmon";
import { activeProtos, bridgeProtos, bridgeProviders, sniOf } from "./xray";
import { PROTO_LABEL, type Cdn, type Proto } from "./types";
import {
  allProtoStates,
  getBridgeMon,
  rtOf,
  saveBridgeMon,
  pruneRt,
  type BridgeMonCfg,
  type ProtoState,
} from "./bridgemon";

const INTERVAL = 30_000;
const CONFIRM_N = 3;
const SWITCH_COOLDOWN = 600_000;
const BETTER = 0.8;
const MIN_GAIN_MS = 10;

/** تنظیمات هوشمند سوئیچ خودکار پروتکل (پیش‌فرض‌ها همان ارزیابی فعلی هستند). */
export interface ProtoSettings {
  /** درصد سریع‌تر بودن کاندید از پروتکل فعلی (پیش‌فرض ۲۰). */
  betterPct: number;
  /** حداقل اختلاف پینگ به میلی‌ثانیه (پیش‌فرض ۱۰). */
  minGainMs: number;
  /** تعداد راندهای پیاپی تأیید (پیش‌فرض ۳). */
  confirmRounds: number;
  /** حداقل فاصله‌ی بین دو سوئیچ (دقیقه؛ پیش‌فرض ۱۰). */
  cooldownMin: number;
}

export const DEFAULT_PROTO_SETTINGS: ProtoSettings = {
  betterPct: Math.round((1 - BETTER) * 100),
  minGainMs: MIN_GAIN_MS,
  confirmRounds: CONFIRM_N,
  cooldownMin: SWITCH_COOLDOWN / 60_000,
};

function protoSettingInt(v: unknown, fallback: number, min: number, max: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeProtoSettings(raw: unknown): ProtoSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    betterPct: protoSettingInt(o.betterPct, DEFAULT_PROTO_SETTINGS.betterPct, 1, 90),
    minGainMs: protoSettingInt(o.minGainMs, DEFAULT_PROTO_SETTINGS.minGainMs, 0, 1000),
    confirmRounds: protoSettingInt(o.confirmRounds, DEFAULT_PROTO_SETTINGS.confirmRounds, 1, 10),
    cooldownMin: protoSettingInt(o.cooldownMin, DEFAULT_PROTO_SETTINGS.cooldownMin, 0, 1440),
  };
}

const protoSettingsKey = (bid: string) => `protoconf:${bid}`;

export async function getProtoSettings(bid: string): Promise<ProtoSettings> {
  return normalizeProtoSettings(await getSetting<unknown>(protoSettingsKey(bid), {}));
}

export async function saveProtoSettings(bid: string, patch: unknown): Promise<ProtoSettings> {
  const cur = await getProtoSettings(bid);
  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const next = normalizeProtoSettings({ ...cur, ...p });
  await setSetting(protoSettingsKey(bid), next);
  return next;
}
const SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };

/**
 * متن کوتاه و خوانای نوتیف سوئیچ خودکار پروتکل (برای رویداد و تلگرام).
 * ارزیابی و عددهای پینگ در لاگ‌های مانیتور می‌مانند ولی در نوتیف تکرار نمی‌شوند.
 */
export function protoAutoSwitchText(bridgeName: string, best: Proto, current: Proto | null): string {
  const better = current
    ? `پروتکل ${SHORT[best]} از ${SHORT[current]} بهتر بوده`
    : `پروتکل ${SHORT[best]} بهترین گزینه بوده`;
  return `بریج «${bridgeName}»: بر اساس آخرین تست، ${better} و سوئیچ به این پروتکل انجام شد.`;
}

interface Run {
  running: boolean;
  timer?: ReturnType<typeof setInterval>;
}
const gg = globalThis as typeof globalThis & { __winnetProtoRun?: Run; __winnetProtoLast?: Map<string, number> };
const RUN: Run = (gg.__winnetProtoRun ??= { running: false });
const LAST: Map<string, number> = (gg.__winnetProtoLast ??= new Map());

/** همه‌ی وضعیت پروتکل‌ها (همه‌ی بریج‌ها) — برای داشبورد. */
export function getProtoStates(): (ProtoState & { bridgeId: string })[] {
  return allProtoStates();
}

/** وضعیت زنده‌ی پروتکل‌های یک بریج. */
export function protoViewOf(bid: string) {
  const rt = rtOf(bid);
  return { states: [...rt.proto.values()], note: rt.protoNote };
}

/**
 * فقط پروتکل‌هایی که خود تانل CDN پورتال روی آن‌ها فعال است و بریج هم آن‌ها را دارد.
 * پروتکل‌های دیگر (مثلاً اگر فقط در تنظیمات بریج روشن باشند) تست نمی‌شوند.
 */
async function cdnProtos(b: BridgeRow): Promise<Proto[]> {
  const cfg = await getConfig();
  const own = activeProtos(cfg);
  return bridgeProtos(b.cdn).filter((p) => own.includes(p));
}

/** CDN سالمِ با بالاترین اولویت در همان بریج. */
function pickCdn(b: BridgeRow, mon: BridgeMonCfg): Cdn | null {
  const rt = rtOf(b.id);
  const ready = (c: Cdn) => {
    const d = b.cdn.providers[c];
    return d.enabled && bridgeProviders(b.cdn).includes(c) && !!sniOf(d);
  };
  const healthy = (c: Cdn) => ready(c) && !mon.cdnOverride.includes(c) && !rt.cdn.get(c)?.down;
  return mon.cdnPriority.find(healthy) ?? mon.cdnPriority.find(ready) ?? null;
}

/**
 * تصمیم سوئیچ پروتکل یک بریج روی پورتال (ایران).
 * تنظیم نهایی در bmon همان بریج ذخیره می‌شود و بریج در گزارش بعدی آن را می‌گیرد.
 */
async function protoDecide(b: BridgeRow, protos: Proto[], mon: BridgeMonCfg, settings: ProtoSettings) {
  const rt = rtOf(b.id);
  const tag = `بریج «${b.name}»: `;
  const st = (p: Proto) => rt.proto.get(p);
  // فقط پروتکل‌هایی که این راند ۳ نمونه‌ی موفق و میانه دارند «سالم» حساب می‌شوند.
  const healthy = protos
    .filter((p) => {
      const x = st(p);
      return x?.ok === true && x.fails === 0 && x.latencyMs !== null && (x.samples ?? 0) >= 3;
    })
    .sort((x, y) => st(x)!.latencyMs! - st(y)!.latencyMs!);

  // مبنای «فعلی»: اول protoActive؛ اگر ست نشده، از ترافیک واقعی همین چند دقیقه.
  // وقتی چند پروتکل با هم ترافیک دارند، سریع‌ترین سالمِ در حال استفاده مبناست.
  const active = mon.protoActive && protos.includes(mon.protoActive) ? mon.protoActive : null;
  const used = getTunnelUse().filter((p) => protos.includes(p));
  let current: Proto | null = active;
  if (!current && used.length) {
    current = healthy.find((p) => used.includes(p)) ?? used[0];
  }

  const cur = current ? st(current) : undefined;
  const curLat = cur?.ok === true && cur.latencyMs !== null ? cur.latencyMs : null;
  const curTxt = current === null ? "نامشخص" : curLat === null ? "قطع" : `${curLat} ms (میانه‌ی ۳ نمونه)`;
  const best = healthy[0];
  if (!best) {
    rt.protoPending = null;
    rt.protoNote = "هیچ پروتکل سالمی با ۳ نمونه‌ی موفق برای مقایسه وجود ندارد.";
    await dropSuggestions("proto", b.id);
    return;
  }
  const bestLat = st(best)!.latencyMs!;
  const curDead = current !== null && curLat === null;
  const better = best !== current && (current === null || curLat === null || (bestLat < curLat * (1 - settings.betterPct / 100) && curLat - bestLat >= settings.minGainMs));

  if (!better) {
    rt.protoPending = null;
    rt.protoNote =
      best === current
        ? `${SHORT[current]} (میانه‌ی ۳ نمونه: ${curTxt}) همین الان بهترین گزینه است.`
        : `${current ? SHORT[current] : "پروتکل فعلی"} (${curTxt}) نگه داشته شد؛ ${SHORT[best]} (${bestLat} ms) به‌اندازه‌ی کافی بهتر نیست (حداقل ${settings.betterPct}٪ و ${settings.minGainMs} ms).`;
    await dropSuggestions("proto", b.id);
    if (mon.protoSuggest) await saveBridgeMon(b.id, { protoSuggest: null });
    return;
  }

  // شمارنده‌ی «راند» به کاندید گره نخورده: اگر best بین راندها عوض شود، شمارنده صفر نمی‌شود.
  // فقط وقتی هیچ کاندیدی شرط را ندارد (بالاتر) صفر می‌شود.
  const rounds = (rt.protoPending?.rounds ?? 0) + 1;
  rt.protoPending = { cand: best, rounds };
  const need = curDead ? 1 : settings.confirmRounds;
  const curLabel = current ? SHORT[current] : "پروتکل فعلی";

  if (rounds < need) {
    rt.protoNote = `${SHORT[best]} (میانه‌ی ۳ نمونه: ${bestLat} ms) بهتر از ${curLabel} (${curTxt}) است؛ تأیید ${rounds} از ${need} راند.`;
    await dropSuggestions("proto", b.id);
    return;
  }

  if (!mon.protoAuto) {
    rt.protoNote = `${SHORT[best]} (میانه‌ی ۳ نمونه: ${bestLat} ms) در ${rounds} راند پیاپی بهتر از ${curLabel} (${curTxt}) بود؛ منتظر تأیید شما.`;
    if (mon.protoSuggest !== best) await saveBridgeMon(b.id, { protoSuggest: best });
    await publishSuggestion({
      kind: "proto",
      target: `${b.id}:${best}`,
      title: `پیشنهاد سوئیچ پروتکل · ${b.name}`,
      body: `${PROTO_LABEL[best]} (میانه‌ی ۳ نمونه: ${bestLat} ms) از ${PROTO_LABEL[current ?? best]} (${curTxt}) بهتر است.`,
    });
    return;
  }

  // سوئیچ خودکار: بعد از ۳ راند تأییدشده؛ اگر پروتکل فعلی قطع باشد یک راند کافی است.
  await dropSuggestions("proto", b.id);
  if (!curDead && settings.cooldownMin > 0 && Date.now() - (LAST.get(b.id) ?? 0) < settings.cooldownMin * 60_000) {
    rt.protoNote = `${SHORT[best]} (${bestLat} ms) در ${rounds} راند پیاپی بهتر است؛ تا ${settings.cooldownMin} دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل پروتکل.`;
    return;
  }

  rt.protoPending = null;
  LAST.set(b.id, Date.now());
  await saveBridgeMon(b.id, { protoActive: best, protoSuggest: null });
  rt.protoNote = `پس از ${rounds} راند تأییدشده، به‌صورت خودکار از ${curLabel} به ${SHORT[best]} (میانه‌ی ۳ نمونه: ${bestLat} ms) سوئیچ شد.`;
  await addEvent(
    "ok",
    "proto",
    protoAutoSwitchText(b.name, best, current),
  );
}

/** یک بار ارزیابی پروتکل‌های CDN تانل برای یک بریج از پورتال. */
async function protoTickBridge(b: BridgeRow) {
  const protos = await cdnProtos(b);
  const rt = rtOf(b.id);
  if (!protos.length) {
    rt.proto.clear();
    rt.protoPending = null;
    rt.protoNote = "";
    await dropSuggestions("proto", b.id);
    return;
  }
  const mon = await getBridgeMon(b.id);
  const settings = await getProtoSettings(b.id);
  const cdn = pickCdn(b, mon);
  if (!cdn) return;

  for (const k of [...rt.proto.keys()]) if (!protos.includes(k)) rt.proto.delete(k);

  await Promise.all(
    protos.map(async (p) => {
      const { port, path } = b.cdn.protocols[p];
      const r = await probeProtoEndpoint(b.cdn.providers[cdn], p, port, path);
      const prev = rt.proto.get(p);

      if (r.blocked) {
        rt.proto.set(p, {
          proto: p,
          cdn,
          ok: null,
          blocked: true,
          code: r.code,
          latencyMs: null,
          samples: 0,
          fails: prev?.fails ?? 0,
          oks: prev?.oks ?? 0,
          checkedAt: Date.now(),
        });
        return;
      }

      const fails = r.ok ? 0 : (prev?.fails ?? 0) + 1;
      const oks = r.ok ? (prev?.oks ?? 0) + 1 : 0;
      rt.proto.set(p, { proto: p, cdn, ok: r.ok, blocked: false, code: r.code, latencyMs: r.ms, samples: r.samples ?? 0, fails, oks, checkedAt: Date.now() });
      if (prev?.ok === true && fails === 3) void addEvent("warn", "proto", `بریج «${b.name}»: پروتکل ${PROTO_LABEL[p]} قطع شد (کد ${r.code || "timeout"})`);
      if (prev && prev.ok === false && r.ok && prev.fails >= 3) void addEvent("ok", "proto", `بریج «${b.name}»: پروتکل ${PROTO_LABEL[p]} برگشت`);
    }),
  );

  if ([...rt.proto.values()].some((s) => s.blocked)) {
    rt.protoPending = null;
    rt.protoNote = `CDN ${CHALLENGE_HINT}`;
    await dropSuggestions("proto", b.id);
    return;
  }
  await protoDecide(b, protos, mon, settings);
}

/** ارزیابی پروتکل‌های CDN تانل برای همه‌ی بریج‌ها روی پورتال. */
export async function protoTick() {
  if (RUN.running || !isLive()) return;
  RUN.running = true;
  try {
    const cfg = await getConfig();
    if (cfg.role !== "iran") return;
    const bridges = await listBridges();
    pruneRt(bridges.map((b) => b.id));
    for (const b of bridges) await protoTickBridge(b).catch(() => {});
  } catch {
    /* next tick */
  } finally {
    RUN.running = false;
  }
}

/** ارزیابی فوری یک بریج. */
export async function protoTickFor(bid: string) {
  const b = (await listBridges()).find((x) => x.id === bid);
  if (b) await protoTickBridge(b).catch(() => {});
}

/** روشن/خاموش کردن سوئیچ خودکار پروتکل یک بریج. */
export async function setProtoAutoFor(bid: string, on: boolean) {
  await saveBridgeMon(bid, { protoAuto: on });
  await dropSuggestions("proto", bid);
}

/** انتخاب دستی پروتکل یک بریج. */
export async function setProtoActiveFor(bid: string, proto: Proto | null) {
  await saveBridgeMon(bid, { protoActive: proto, protoSuggest: null });
  await dropSuggestions("proto", bid);
}

export function startProtoMon() {
  if (RUN.timer) return;
  RUN.timer = setInterval(() => void protoTick(), INTERVAL);
  setTimeout(() => void protoTick(), 14000);
}
