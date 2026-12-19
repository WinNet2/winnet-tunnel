import { timingSafeEqual } from "node:crypto";
import { addEvent, deleteSetting, getBridge, getConfig, getSetting, listBridges, setSetting, updateBridgeCdn, type BridgeCdn } from "./store";
import { buildBridgeViews, type BridgeMonView } from "./bridgeview";
import { getBridgeMon, normalizeBridgeCdn, rtOf, saveBridgeMon, setReportLink, type CdnState, type ProtoState } from "./bridgemon";
import { applyConfig } from "./apply";
import { cdnViewOf } from "./netmon";
import { protoViewOf } from "./protomon";
import { CDNS, PROTOS, type Cdn, type Proto } from "./types";
import { getEffectiveCleanIps } from "./cleanips";
import { clearBridgeQuota, emitQuotaNotice, getBridgeQuota, getNodeQuotaView, setBridgeQuota } from "./quota";
import { crossedQuotaLevelsBetween, normalizeQuotaView, type QuotaView } from "./quota-view";

export interface ReportTarget {
  url: string;
  token: string;
  nodeId: string;
}

/** وضعیت زنده‌ای که پورتال برای یک بریج سنجیده؛ بریج همان را نمایش می‌دهد. */
export interface Remote {
  cdn: CdnState[];
  cdnNote: string;
  proto: ProtoState[];
  protoNote: string;
}

/** تنظیم مطلوب یک بریج که پورتال در پاسخ گزارش می‌فرستد. */
export interface Desired {
  cdnOverride: Cdn[];
  protoActive: Proto | null;
  /** تنظیمات CDN و پروتکل ذخیره‌شده‌ی این بریج روی پورتال */
  cdn: BridgeCdn | null;
  /** مصرف و سقف ترافیک لوکیشن متناظر این تانل روی پورتال */
  quota: QuotaView | null;
  remote: Remote;
}

type CdnInput = Parameters<typeof normalizeBridgeCdn>[0];

const KEY = (bid: string) => `bridge-report:${bid}`;
const AUTO_KEY = (bid: string) => `bridge-cdn-auto:${bid}`;
const PUSH_MS = 10_000;
const TIMEOUT_MS = 8_000;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const isCdn = (v: unknown): v is Cdn => (CDNS as readonly string[]).includes(String(v));
const isProto = (v: unknown): v is Proto => (PROTOS as readonly string[]).includes(String(v));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const tri = (v: unknown) => (v === true ? true : v === false ? false : null);
const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : "");

// ───── سمت پورتال: نگهداری آخرین گزارش هر نود ─────

/** پورتال از گزارش بریج فقط IP تمیز مؤثر و زمان دریافت را لازم دارد؛ بدنه‌ی کامل قبلی بی‌دلیل ساخته می‌شد. */
export interface BridgeReportView {
  id: string;
  cleanIps: Record<Cdn, string>;
  reportedAt?: number;
}

interface Stored {
  at: number;
  bridges: BridgeReportView[];
}
const G = globalThis as typeof globalThis & {
  __winnetReports?: Map<string, Stored>;
  __winnetReportRun?: { running: boolean; timer?: ReturnType<typeof setInterval>; failed: Map<string, boolean> };
};
const REPORTS = (G.__winnetReports ??= new Map<string, Stored>());

/** مقایسه‌ی امن توکن گزارش با uuid نود. */
export function tokenOk(expect: string, got: string): boolean {
  const a = Buffer.from(expect);
  const b = Buffer.from(got);
  return !!expect && a.length === b.length && timingSafeEqual(a, b);
}

export function saveReport(nodeId: string, bridges: BridgeReportView[]) {
  const at = Date.now();
  REPORTS.set(nodeId, { at, bridges: bridges.map((b) => ({ ...b, reportedAt: at })) });
}

/** گزارش‌های نودهای فعلی؛ گزارش نود حذف‌شده نمایش داده نمی‌شود. */
export function reportsFor(nodeIds: string[]): BridgeReportView[] {
  return nodeIds.flatMap((id) => REPORTS.get(id)?.bridges ?? []);
}

/** سمت پورتال: تنظیم مطلوب، تنظیمات CDN/پروتکل ذخیره‌شده و وضعیت سنجیده‌شده‌ی بریجِ این نود (شناسه‌ی بریج روی پورتال = شناسه‌ی نود). */
export async function desiredFor(nodeId: string): Promise<Desired> {
  const [m, row, quota] = await Promise.all([getBridgeMon(nodeId), getBridge(nodeId), getNodeQuotaView(nodeId)]);
  const c = cdnViewOf(nodeId);
  const p = protoViewOf(nodeId);
  return {
    cdnOverride: m.cdnOverride,
    protoActive: m.protoActive,
    cdn: row?.cdn ?? null,
    quota,
    remote: { cdn: c.states, cdnNote: c.note, proto: p.states, protoNote: p.note },
  };
}

// ───── سمت بریج: مقصد گزارش هر بریج (در تنظیمات ذخیره می‌شود) ─────

export async function saveReportTarget(bid: string, t: ReportTarget) {
  await setSetting(KEY(bid), t);
}

/** حذف کامل تنظیمات گزارش و اپدیت خودکار این بریج از دیتابیس و حافظه. */
export async function dropReportTarget(bid: string) {
  await Promise.all([
    deleteSetting(KEY(bid)),
    deleteSetting(AUTO_KEY(bid)),
    deleteSetting(`bquotaPending:${bid}`),
    clearBridgeQuota(bid),
  ]);
  REPORTS.delete(bid);
}

/** وضعیت اپدیت خودکار تنظیمات CDN/پروتکل از پورتال برای یک بریج. */
export async function cdnAutoUpdateOf(bid: string): Promise<boolean> {
  return (await getSetting<boolean>(AUTO_KEY(bid), false)) === true;
}

export async function setCdnAutoUpdate(bid: string, on: boolean) {
  await setSetting(AUTO_KEY(bid), !!on);
}

async function targetOf(bid: string): Promise<ReportTarget | null> {
  const t = await getSetting<Partial<ReportTarget>>(KEY(bid), {});
  return t.url && t.token && t.nodeId ? (t as ReportTarget) : null;
}

async function send(t: ReportTarget, view: BridgeReportView): Promise<Desired | null> {
  const res = await fetch(t.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nodeId: t.nodeId, token: t.token, bridges: [view] }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const e = new Error(`HTTP ${res.status}`) as Error & { status?: number };
    e.status = res.status;
    throw e;
  }
  const j = (await res.json().catch(() => null)) as { desired?: Desired } | null;
  return j?.desired ?? null;
}

/** سمت بریج: ذخیره‌ی وضعیت سنجیده‌شده‌ی پورتال تا نمایش بریج همان را نشان دهد. */
function applyRemote(bid: string, raw: unknown) {
  const o = obj(raw);
  if (!Array.isArray(o.cdn) && !Array.isArray(o.proto)) return;
  const rt = rtOf(bid);

  rt.cdn = new Map<Cdn, CdnState>();
  for (const x of Array.isArray(o.cdn) ? o.cdn : []) {
    const s = obj(x);
    const c = s.cdn;
    if (!isCdn(c)) continue;
    rt.cdn.set(c, {
      cdn: c,
      code: num(s.code),
      ok: tri(s.ok),
      down: s.down === true,
      blocked: s.blocked === true,
      latencyMs: numOrNull(s.latencyMs),
      fails: num(s.fails),
      oks: num(s.oks),
      checkedAt: num(s.checkedAt),
    });
  }

  rt.proto = new Map<Proto, ProtoState>();
  for (const x of Array.isArray(o.proto) ? o.proto : []) {
    const s = obj(x);
    const p = s.proto;
    if (!isProto(p)) continue;
    rt.proto.set(p, {
      proto: p,
      cdn: isCdn(s.cdn) ? s.cdn : null,
      ok: tri(s.ok),
      blocked: s.blocked === true,
      code: num(s.code),
      latencyMs: numOrNull(s.latencyMs),
      fails: num(s.fails),
      oks: num(s.oks),
      checkedAt: num(s.checkedAt),
    });
  }

  rt.cdnNote = text(o.cdnNote);
  rt.protoNote = text(o.protoNote);
}

/** سمت بریج: اگر تنظیم CDN/پروتکل پورتال با بریج فرق داشته باشد، ذخیره می‌کند. true یعنی تغییر کرد. */
async function applyCdnFrom(bid: string, raw: unknown): Promise<boolean> {
  const o = obj(raw);
  if (!o.providers || !o.protocols) return false;
  const row = await getBridge(bid);
  if (!row) return false;
  const next = normalizeBridgeCdn(o as unknown as CdnInput);
  const cur = normalizeBridgeCdn(row.cdn as unknown as CdnInput);
  if (JSON.stringify(cur) === JSON.stringify(next)) return false;
  await updateBridgeCdn(bid, next);
  return true;
}

/**
 * سمت بریج: اعمال تنظیم مطلوبی که پورتال فرستاده.
 * force=true یعنی دستی درخواست شده؛ در غیر این صورت CDN فقط وقتی اپدیت می‌شود که اپدیت خودکار روشن باشد.
 * برمی‌گرداند: آیا چیزی تغییر کرد.
 */
async function applyDesired(bid: string, raw: unknown, force = false): Promise<boolean> {
  const o = obj(raw);
  applyRemote(bid, o.remote);

  // وضعیت ترافیک (فقط نمایشی) و پر شدن سقف (که مسیر ریورس این بریج را قطع می‌کند)
  const nextQuota = normalizeQuotaView(o.quota);
  const prevQuota = await getBridgeQuota(bid);
  const quotaChanged = JSON.stringify(prevQuota) !== JSON.stringify(nextQuota);
  if (quotaChanged) {
    await setBridgeQuota(bid, nextQuota);
    if (nextQuota) {
      const crossed = crossedQuotaLevelsBetween(prevQuota, nextQuota);
      if (crossed.length) {
        await emitQuotaNotice(nextQuota.name, nextQuota.usedBytes, nextQuota.limitGb, prevQuota?.level ?? 0, nextQuota.level);
      }
    }
  }

  const override = (Array.isArray(o.cdnOverride) ? o.cdnOverride : []).filter(isCdn);
  const active = isProto(o.protoActive) ? o.protoActive : null;

  const cur = await getBridgeMon(bid);
  const overrideChanged = !(
    cur.cdnOverride.length === override.length &&
    cur.cdnOverride.every((c) => override.includes(c))
  );
  const monChanged = !(cur.protoActive === active) || overrideChanged;
  if (monChanged) await saveBridgeMon(bid, { cdnOverride: override, protoActive: active });

  const auto = force || (await cdnAutoUpdateOf(bid));
  const cdnChanged = auto ? await applyCdnFrom(bid, o.cdn) : false;

  const quotaBlockChanged = (prevQuota?.level === 2) !== (nextQuota?.level === 2);
  const quotaPendingKey = `bquotaPending:${bid}`;
  let quotaApplyPending = (await getSetting<boolean>(quotaPendingKey, false)) === true;
  if (quotaBlockChanged && !quotaApplyPending) {
    quotaApplyPending = true;
    await setSetting(quotaPendingKey, true);
  }

  // applyConfig خودش تصمیم می‌گیرد زنده اعمال کند یا (در سوئیچ/تغییر CDN) ری‌استارت کند.
  if (cdnChanged || monChanged || quotaApplyPending) {
    const applied = await applyConfig().catch(() => ({ ok: false, msgs: [] }));
    if (quotaApplyPending && applied.ok) await setSetting(quotaPendingKey, false);
  }
  if (overrideChanged || cdnChanged) {
    // سوئیچ CDN از سمت پورتال: مانیتور آی‌پی تمیز بلافاصله فعال شود، IP همان CDN را جایگزین کند و منتظر نمونه بماند.
    try {
      const { handleCdnSelectionChanged } = await import("./cleanmon");
      await handleCdnSelectionChanged(bid, [...CDNS]);
    } catch {
      /* monitor will retry on its own tick */
    }
  }
  return monChanged || cdnChanged || quotaBlockChanged;
}

/** سمت بریج: دریافت دستی تنظیمات CDN و پروتکل از پورتال. */
export async function pullBridgeConfig(bid: string): Promise<{ ok: boolean; changed: boolean; error?: string }> {
  const t = await targetOf(bid);
  if (!t) return { ok: false, changed: false, error: "مقصد گزارش این بریج تنظیم نشده است." };
  const view = (await buildBridgeViews()).find((v) => v.id === bid);
  if (!view) return { ok: false, changed: false, error: "بریج پیدا نشد." };
  try {
    const desired = await send(t, view);
    setReportLink(bid, { ok: true, status: 200, at: Date.now() });
    if (!desired) return { ok: false, changed: false, error: "پاسخ معتبری از پورتال دریافت نشد." };
    const changed = await applyDesired(bid, desired, true);
    return { ok: true, changed };
  } catch (e) {
    const st = (e as Error & { status?: number }).status;
    setReportLink(bid, { ok: false, status: Number(st) || 0, at: Date.now(), message: (e as Error).message });
    return { ok: false, changed: false, error: `ارتباط با پورتال ناموفق بود (${(e as Error).message})` };
  }
}

function run() {
  return (G.__winnetReportRun ??= { running: false, failed: new Map<string, boolean>() });
}

/** ارسال وضعیت همه‌ی بریج‌ها به پورتال (فقط روی سرور خارج). */
export async function pushReports(): Promise<void> {
  const R = run();
  if (R.running) return;
  R.running = true;
  try {
    const cfg = await getConfig();
    if (cfg.role !== "kharej") return;
    const bridges = await listBridges();
    for (const b of bridges) {
      const t = await targetOf(b.id);
      if (!t) continue;
      const view: BridgeReportView = { id: b.id, cleanIps: await getEffectiveCleanIps(b.id) };
      try {
        const desired = await send(t, view);
        setReportLink(b.id, { ok: true, status: 200, at: Date.now() });
        if (R.failed.get(b.id)) {
          R.failed.delete(b.id);
          await addEvent("ok", "report", `بریج «${b.name}»: اتصال گزارش به پورتال برقرار شد`);
        }
        if (desired) await applyDesired(b.id, desired).catch(() => false);
      } catch (e) {
        const st = (e as Error & { status?: number }).status;
        setReportLink(b.id, { ok: false, status: Number(st) || 0, at: Date.now(), message: (e as Error).message });
        if (!R.failed.get(b.id)) {
          R.failed.set(b.id, true);
          await addEvent("warn", "report", `بریج «${b.name}»: ارسال گزارش به پورتال ناموفق بود (${(e as Error).message})`);
        }
      }
    }
  } catch {
    /* next tick */
  } finally {
    R.running = false;
  }
}

export function startReporter() {
  const R = run();
  if (R.timer) return;
  R.timer = setInterval(() => void pushReports(), PUSH_MS);
}
