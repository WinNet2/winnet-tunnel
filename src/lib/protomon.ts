import { addEvent, getConfig, listBridges, type BridgeRow } from "./store";
import { isLive } from "./system";
import { dropSuggestions, publishSuggestion } from "./tgbot";
import { CHALLENGE_HINT, probeEndpoint } from "./netmon";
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
const SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };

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
async function protoDecide(b: BridgeRow, protos: Proto[], mon: BridgeMonCfg) {
  const rt = rtOf(b.id);
  const tag = `بریج «${b.name}»: `;
  const current = mon.protoActive && protos.includes(mon.protoActive) ? mon.protoActive : protos[0];
  const cur = rt.proto.get(current);
  const curLat = cur?.ok === true && cur.latencyMs !== null ? cur.latencyMs : null;
  const curTxt = curLat === null ? "قطع" : `${curLat} ms`;

  const healthy = protos
    .filter((p) => {
      const s = rt.proto.get(p);
      return s?.ok === true && s.fails === 0 && s.latencyMs !== null;
    })
    .sort((x, y) => rt.proto.get(x)!.latencyMs! - rt.proto.get(y)!.latencyMs!);
  const best = healthy[0];
  if (!best) {
    rt.protoPending = null;
    rt.protoNote = "هیچ پروتکل سالمی برای مقایسه وجود ندارد.";
    await dropSuggestions("proto", b.id);
    return;
  }
  const bestLat = rt.proto.get(best)!.latencyMs!;
  const better = best !== current && (curLat === null || (bestLat < curLat * BETTER && curLat - bestLat >= MIN_GAIN_MS));

  if (!better) {
    rt.protoPending = null;
    rt.protoNote =
      best === current
        ? `${SHORT[current]} (${curTxt}) همین الان بهترین گزینه است.`
        : `${SHORT[current]} (${curTxt}) نگه داشته شد؛ ${SHORT[best]} (${bestLat} ms) به‌اندازه‌ی کافی بهتر نیست (حداقل ۲۰٪ و ${MIN_GAIN_MS} ms).`;
    await dropSuggestions("proto", b.id);
    if (mon.protoSuggest) await saveBridgeMon(b.id, { protoSuggest: null });
    return;
  }

  if (!mon.protoAuto) {
    rt.protoNote = `${SHORT[best]} (${bestLat} ms) بهتر از ${SHORT[current]} (${curTxt}) است؛ منتظر تأیید شما.`;
    if (mon.protoSuggest !== best) await saveBridgeMon(b.id, { protoSuggest: best });
    await publishSuggestion({
      kind: "proto",
      target: `${b.id}:${best}`,
      title: `پیشنهاد سوئیچ پروتکل · ${b.name}`,
      body: `${PROTO_LABEL[best]} (${bestLat} ms) از ${PROTO_LABEL[current]} (${curTxt}) بهتر است.`,
    });
    rt.protoPending = null;
    return;
  }

  // سوئیچ خودکار: بعد از چند تست پشت‌سرهم، بدون پرسیدن
  await dropSuggestions("proto", b.id);
  const p = rt.protoPending;
  const n = p && p.cand === best ? p.n + 1 : 1;
  rt.protoPending = { cand: best, n };
  const fullDown = curLat === null;
  const need = fullDown ? 1 : CONFIRM_N;
  if (n < need) {
    rt.protoNote = `${SHORT[best]} (${bestLat} ms) بهتر از ${SHORT[current]} (${curTxt}) است؛ تأیید ${n} از ${need}.`;
    return;
  }

  if (!fullDown && Date.now() - (LAST.get(b.id) ?? 0) < SWITCH_COOLDOWN) {
    rt.protoNote = `${SHORT[best]} (${bestLat} ms) بهتر از ${SHORT[current]} (${curTxt}) است؛ تا ۱۰ دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل پروتکل.`;
    return;
  }

  rt.protoPending = null;
  LAST.set(b.id, Date.now());
  await saveBridgeMon(b.id, { protoActive: best, protoSuggest: null });
  rt.protoNote = `به‌صورت خودکار از ${SHORT[current]} به ${SHORT[best]} (${bestLat} ms) سوئیچ شد.`;
  await addEvent(
    "ok",
    "proto",
    tag + `بر اساس آخرین ارزیابی، ${SHORT[best]} (${bestLat} ms) از ${SHORT[current]} (${curLat !== null ? `${curLat} ms` : "قطع"}) بهتر بود؛ پروتکل تانل به ${PROTO_LABEL[best]} سوئیچ شد`,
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
  const cdn = pickCdn(b, mon);
  if (!cdn) return;

  for (const k of [...rt.proto.keys()]) if (!protos.includes(k)) rt.proto.delete(k);

  await Promise.all(
    protos.map(async (p) => {
      const { port, path } = b.cdn.protocols[p];
      const r = await probeEndpoint(b.cdn.providers[cdn], p, port, path);
      const prev = rt.proto.get(p);

      if (r.blocked) {
        rt.proto.set(p, {
          proto: p,
          cdn,
          ok: null,
          blocked: true,
          code: r.code,
          latencyMs: null,
          fails: prev?.fails ?? 0,
          oks: prev?.oks ?? 0,
          checkedAt: Date.now(),
        });
        return;
      }

      const fails = r.ok ? 0 : (prev?.fails ?? 0) + 1;
      const oks = r.ok ? (prev?.oks ?? 0) + 1 : 0;
      rt.proto.set(p, { proto: p, cdn, ok: r.ok, blocked: false, code: r.code, latencyMs: r.ms, fails, oks, checkedAt: Date.now() });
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
  await protoDecide(b, protos, mon);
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
