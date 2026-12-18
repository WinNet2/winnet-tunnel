"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { applyConfig, type Msg } from "@/lib/apply";
import {
  addEvent,
  getBridge,
  getConfig,
  insertBridge,
  listBridges,
  listNodes,
  deleteBridgeRow,
  newBridgeId,
  saveConfig,
  syncPortalBridges,
  updateBridgeCdn,
} from "@/lib/store";
import { parseBundle } from "@/lib/xray";
import {
  CDNS,
  CDN_LABEL,
  PROTOS,
  PROTO_LABEL,
  isHostLike,
  normalizeConfig,
  type Cdn,
  type CleanIpMap,
  type Proto,
} from "@/lib/types";
import { getCleanIpMap, listCleanIps, reprobeCleanIps, setBridgeCleanIp, type CleanIp } from "@/lib/cleanips";
import {
  getCleanAutoMap,
  getCleanSwitchInfo,
  saveCleanSwitchInfo,
  setCleanAuto,
  cleanStatesOf,
  clearCleanBlacklist,
  clearCleanPending,
  getCleanBlacklistCount,
  getCleanLockMap,
  getCleanSettings,
  saveCleanSettings,
  setCleanLock,
  type CleanIpHealth,
  type CleanAutoMap,
  type CleanSwitchInfo,
  type CleanSettings,
  type CleanLockMap,
} from "@/lib/cleanmon";
import { deleteBridgeMon, normalizeBridgeCdn, saveBridgeMon } from "@/lib/bridgemon";
import { cdnTickFor, saveCdnMonFor } from "@/lib/netmon";
import { protoTickFor, setProtoAutoFor, setProtoActiveFor } from "@/lib/protomon";
import { dropSuggestions } from "@/lib/tgbot";
import { buildBridgeViews, type BridgeMonView, type BridgeProviderView } from "@/lib/bridgeview";
import {
  cdnAutoUpdateOf,
  dropReportTarget,
  pullBridgeConfig,
  pushReports,
  reportsFor,
  saveReportTarget,
  setCdnAutoUpdate,
} from "@/lib/bridgereport";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: Msg[]; note?: string };
const fail = (error: string): Res<never> => ({ ok: false, error });
const str = (v: unknown) => String(v ?? "").trim();
const LIVE_MS = 60_000;

export type { BridgeMonView, BridgeProviderView, CleanIpHealth, CleanAutoMap, CleanSwitchInfo, CleanSettings, CleanLockMap };

export interface BridgesData {
  role: "iran" | "kharej";
  bridges: BridgeMonView[];
  /** فقط روی بریج (خارج): وضعیت اپدیت خودکار تنظیمات CDN هر بریج */
  autoUpdate: Record<string, boolean>;
}

export interface ProviderPatch {
  cdn: Cdn;
  enabled: boolean;
  domain: string;
  address: string;
  host: string;
  sni: string;
}

export interface BridgeCleanIpData {
  /** انتخاب فعلی بریج برای هر (CDN، پروتکل) */
  map: CleanIpMap;
  /** وضعیت سوئیچ خودکار هر (CDN، پروتکل) */
  auto: CleanAutoMap;
  /** آی‌پی‌های تمیز اسکن‌شده روی همین بریج */
  items: CleanIp[];
  /** وضعیت سلامت لحظه‌ای هر IP فعال */
  health: CleanIpHealth[];
  /** آخرین سوئیچ خودکار هر (CDN، پروتکل) — پایدار حتی بعد از ری‌استارت */
  switchInfo: Record<string, CleanSwitchInfo>;
  /** تنظیمات مشترک سوئیچ خودکار این بریج. */
  settings: CleanSettings;
  /** قفل انتخاب دستی هر (CDN، پروتکل). */
  locks: CleanLockMap;
  /** تعداد کاندیدهای ناموفق که موقتاً در لیست سیاه هستند. */
  blacklisted: number;
}

async function autoUpdateMap(): Promise<Record<string, boolean>> {
  const rows = await listBridges();
  const out: Record<string, boolean> = {};
  for (const b of rows) out[b.id] = await cdnAutoUpdateOf(b.id);
  return out;
}

async function build(): Promise<BridgesData> {
  const cfg = await getConfig();
  if (cfg.role === "iran") {
    await syncPortalBridges(cfg);
    const nodes = await listNodes();
    const now = Date.now();
    const fresh = new Set(
      nodes
        .map((n) => n.id)
        .filter((id) => reportsFor([id]).some((v) => now - ((v as BridgeMonView & { reportedAt?: number }).reportedAt ?? 0) < LIVE_MS)),
    );
    const views = await buildBridgeViews();
    const bridges = views.map((v) => {
      const reported = fresh.has(v.id) ? reportsFor([v.id])[0] : undefined;
      return { ...v, live: fresh.has(v.id), cleanIps: reported?.cleanIps ?? v.cleanIps };
    });
    return { role: "iran", bridges, autoUpdate: {} };
  }
  return { role: "kharej", bridges: await buildBridgeViews(), autoUpdate: await autoUpdateMap() };
}

export async function getBridgesAction(): Promise<Res<BridgesData>> {
  await assertAdmin();
  return { ok: true, data: await build() };
}

export async function addBridgeAction(text: string): Promise<Res<BridgesData>> {
  await assertAdmin();
  const b = parseBundle(String(text));
  if (!b) return fail("Bundle نامعتبر است. باید با WNT2. شروع شود و از نسخه‌ی جدید پنل ایران گرفته شده باشد.");
  const cfg = await getConfig();
  if (cfg.role !== "kharej") {
    cfg.role = "kharej";
    await saveConfig(normalizeConfig(cfg));
  }
  const existing = await listBridges();
  if (existing.some((x) => x.nodeId === b.node.id)) return fail("این لوکیشن قبلاً به‌عنوان بریج اضافه شده است.");

  const id = newBridgeId();
  const cdn = normalizeBridgeCdn({
    providers: b.cdn.providers,
    protocols: b.cdn.protocols,
    fingerprint: b.cdn.fingerprint,
    xhttpMode: b.cdn.xhttpMode,
  });
  await insertBridge({ id, name: b.node.name, nodeId: b.node.id, uuid: b.node.uuid, cdn });
  if (b.report) {
    await saveReportTarget(id, { url: b.report.url, token: b.node.uuid, nodeId: b.node.id });
  }
  await addEvent("info", "bridge", `بریج «${b.node.name}» اضافه شد`);
  const r = await applyConfig();
  void pushReports();
  revalidatePath("/", "layout");
  return { ok: r.ok, error: r.ok ? undefined : "اعمال ناموفق", msgs: r.msgs, data: await build() };
}

export async function removeBridgeAction(id: string): Promise<Res<BridgesData>> {
  await assertAdmin();
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  await deleteBridgeRow(id);
  await deleteBridgeMon(id);
  await dropReportTarget(id);
  await dropSuggestions("cdn", id);
  await dropSuggestions("proto", id);
  await addEvent("warn", "bridge", `بریج «${b.name}» حذف شد`);
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return { ok: r.ok, error: r.ok ? undefined : "اعمال ناموفق", msgs: r.msgs, data: await build() };
}

export async function saveBridgeProvidersAction(id: string, items: ProviderPatch[]): Promise<Res<BridgesData>> {
  await assertAdmin();
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");

  const providers = { ...b.cdn.providers };
  for (const it of Array.isArray(items) ? items : []) {
    if (!CDNS.includes(it.cdn)) return fail("CDN نامعتبر است.");
    const clean = { domain: str(it.domain), address: str(it.address), host: str(it.host), sni: str(it.sni) };
    for (const v of Object.values(clean)) {
      if (v && !isHostLike(v)) return fail(`مقدار «${v}» آدرس یا دامنه‌ی معتبر نیست.`);
    }
    providers[it.cdn] = { ...providers[it.cdn], enabled: !!it.enabled, ...clean };
  }

  await updateBridgeCdn(id, { ...b.cdn, providers });
  await addEvent("info", "bridge", `تنظیمات CDN بریج «${b.name}» ذخیره شد`);

  const cfg = await getConfig();
  let ok = true;
  let msgs: Msg[] | undefined;
  if (cfg.role === "kharej") {
    const r = await applyConfig();
    ok = r.ok;
    msgs = r.msgs;
    void pushReports();
  }
  return { ok, error: ok ? undefined : "اعمال ناموفق", msgs, data: await build() };
}

export async function saveBridgeCdnAction(id: string, autoSwitch: boolean, priority: Cdn[]): Promise<Res<BridgesData>> {
  await assertAdmin();
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  await saveCdnMonFor(id, !!autoSwitch, priority);
  const r = await applyConfig();
  void pushReports();
  return { ok: r.ok, error: r.ok ? undefined : "اعمال ناموفق", msgs: r.msgs, data: await build() };
}

export async function setBridgeCdnActiveAction(id: string, cdn: Cdn | null): Promise<Res<BridgesData>> {
  await assertAdmin();
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  if (cdn) {
    if (!CDNS.includes(cdn)) return fail("CDN نامعتبر است.");
    if (!b.cdn.providers[cdn].enabled) return fail(`${CDN_LABEL[cdn]} خاموش است؛ اول آن را روشن و ذخیره کنید.`);
    await saveBridgeMon(id, { cdnAuto: false, cdnOverride: CDNS.filter((c) => c !== cdn) });
  } else {
    await saveBridgeMon(id, { cdnAuto: true, cdnOverride: [] });
  }
  await dropSuggestions("cdn", id);
  return {
    ok: true,
    note: cdn ? `${CDN_LABEL[cdn]} به‌صورت دستی انتخاب شد؛ سوئیچ خودکار CDN خاموش شد.` : "سوئیچ خودکار CDN دوباره فعال شد.",
    data: await build(),
  };
}

export async function probeBridgeCdnAction(id: string): Promise<Res<BridgesData>> {
  await assertAdmin();
  await cdnTickFor(id);
  void pushReports();
  return { ok: true, data: await build() };
}

export async function setBridgeProtoAutoAction(id: string, on: boolean): Promise<Res<BridgesData>> {
  await assertAdmin();
  await setProtoAutoFor(id, !!on);
  await protoTickFor(id);
  void pushReports();
  return { ok: true, data: await build() };
}

export async function setBridgeProtoActiveAction(id: string, proto: Proto | null): Promise<Res<BridgesData>> {
  await assertAdmin();
  await setProtoActiveFor(id, proto);
  const r = await applyConfig();
  void pushReports();
  return { ok: r.ok, error: r.ok ? undefined : "اعمال ناموفق", msgs: r.msgs, data: await build() };
}

export async function setBridgeProtoEnabledAction(id: string, proto: Proto, enabled: boolean): Promise<Res<BridgesData>> {
  await assertAdmin();
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  if (!PROTOS.includes(proto)) return fail("پروتکل نامعتبر است.");
  const on = !!enabled;
  if (!on && !PROTOS.some((p) => p !== proto && b.cdn.protocols[p].enabled)) {
    return fail("حداقل یک پروتکل باید روشن بماند.");
  }

  const protocols = { ...b.cdn.protocols, [proto]: { ...b.cdn.protocols[proto], enabled: on } };
  await updateBridgeCdn(id, { ...b.cdn, protocols });
  await dropSuggestions("proto", id);
  await addEvent("info", "bridge", `پروتکل ${PROTO_LABEL[proto]} بریج «${b.name}» ${on ? "روشن" : "خاموش"} شد`);

  const cfg = await getConfig();
  let ok = true;
  let msgs: Msg[] | undefined;
  if (cfg.role === "kharej") {
    const r = await applyConfig();
    ok = r.ok;
    msgs = r.msgs;
    void pushReports();
  }
  return {
    ok,
    error: ok ? undefined : "اعمال ناموفق",
    msgs,
    note: on ? `${PROTO_LABEL[proto]} روشن شد.` : `${PROTO_LABEL[proto]} خاموش شد.`,
    data: await build(),
  };
}

export async function probeBridgeProtoAction(id: string): Promise<Res<BridgesData>> {
  await assertAdmin();
  await protoTickFor(id);
  void pushReports();
  return { ok: true, data: await build() };
}

export async function pullBridgeConfigAction(id: string): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  const r = await pullBridgeConfig(id);
  if (!r.ok) return fail(r.error ?? "دریافت تنظیمات ناموفق بود.");
  await addEvent(
    "info",
    "bridge",
    r.changed ? "تنظیمات CDN و پروتکل از پورتال دریافت و اعمال شد" : "تنظیمات CDN و پروتکل با پورتال یکسان است",
  );
  return {
    ok: true,
    note: r.changed ? "تنظیمات جدید از پورتال دریافت و اعمال شد." : "تنظیمات با پورتال یکسان است.",
    data: await build(),
  };
}

export async function setBridgeCdnAutoUpdateAction(id: string, on: boolean): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  await setCdnAutoUpdate(id, !!on);
  let note = on ? "اپدیت خودکار روشن شد." : "اپدیت خودکار خاموش شد.";
  if (on) {
    const r = await pullBridgeConfig(id);
    if (!r.ok) note += " دریافت الان ناموفق بود؛ در گزارش بعدی دوباره تلاش می‌شود.";
    else if (r.changed) note += " تنظیمات جدید از پورتال اعمال شد.";
  }
  return { ok: true, note, data: await build() };
}

/** روی بریج: لیست آی‌پی‌های تمیز اسکن‌شده + انتخاب فعلی + وضعیت سوئیچ خودکار و سلامت. */
async function bridgeCleanIpData(id: string): Promise<BridgeCleanIpData> {
  const [map, items, auto, switchInfo, settings, locks, blacklisted] = await Promise.all([
    getCleanIpMap(id),
    listCleanIps(),
    getCleanAutoMap(id),
    getCleanSwitchInfo(id),
    getCleanSettings(id),
    getCleanLockMap(id),
    getCleanBlacklistCount(id),
  ]);
  const health = cleanStatesOf(id);
  return { map, auto, items, health, switchInfo, settings, locks, blacklisted };
}

/** روی بریج: لیست آی‌پی‌های تمیز اسکن‌شده + انتخاب فعلی + وضعیت سوئیچ خودکار و سلامت. */
export async function getBridgeCleanIpAction(id: string): Promise<Res<BridgeCleanIpData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این بخش فقط روی سرور خارج (بریج) است.");
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  return { ok: true, data: await bridgeCleanIpData(id) };
}

/**
 * روی بریج: انتخاب یا برداشتن آی‌پی تمیز برای یک (CDN، پروتکل).
 * تغییر روی همان outbound با API هسته اعمال می‌شود و Xray ری‌استارت نمی‌شود.
 */
export async function saveBridgeCleanIpAction(
  id: string,
  cdn: Cdn,
  proto: Proto,
  ip: string | null,
): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  if (!CDNS.includes(cdn)) return fail("CDN نامعتبر است.");
  if (!PROTOS.includes(proto)) return fail("پروتکل نامعتبر است.");
  const v = ip ? str(ip) : "";
  if (v) {
    if (!isHostLike(v)) return fail("آی‌پی تمیز معتبر نیست.");
    const list = await listCleanIps(cdn, proto);
    if (!list.some((x) => x.ip === v)) return fail("این آی‌پی در لیست آی‌پی‌های تمیز اسکن‌شده‌ی این CDN و پروتکل نیست.");
  }
  const before = await getCleanIpMap(id);
  const prevIp = before[cdn]?.[proto] ?? "";
  await setBridgeCleanIp(id, cdn, proto, v || null);
  clearCleanPending(id, `${cdn}:${proto}`);
  if (prevIp !== v) {
    const picked = v ? (await listCleanIps(cdn, proto)).find((x) => x.ip === v) : null;
    await saveCleanSwitchInfo(id, `${cdn}:${proto}`, {
      at: Date.now(),
      from: prevIp,
      to: v,
      ms: picked?.latencyMs ?? null,
      source: "manual",
      reason: "manual",
      note: v ? "انتخاب دستی آی‌پی تمیز" : "برداشتن آی‌پی تمیز",
    }).catch(() => {});
  }
  await addEvent(
    "info",
    "bridge",
    v
      ? `آی‌پی تمیز ${v} برای ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} بریج «${b.name}» انتخاب شد`
      : `آی‌پی تمیز ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} بریج «${b.name}» برداشته شد`,
  );
  const r = await applyConfig();
  void pushReports();
  return {
    ok: r.ok,
    error: r.ok ? undefined : "اعمال ناموفق",
    msgs: r.msgs,
    note: v ? `آی‌پی تمیز ${v} اعمال شد.` : "به آدرس/دامنه‌ی پیش‌فرض برگشت.",
    data: await build(),
  };
}

/**
 * روی بریج: روشن/خاموش کردن سوئیچ خودکار آی‌پی تمیز برای یک (CDN، پروتکل).
 * وقتی روشن است، مانیتور هر ۳۰ ثانیه IP فعلی را با تست واقعی بررسی می‌کند و در صورت
 * قطع کامل یا پینگ بسیار بالا، از لیست ذخیره‌شده جایگزین سالم‌تر انتخاب و بدون ری‌استارت اعمال می‌کند.
 */
export async function setBridgeCleanAutoAction(
  id: string,
  cdn: Cdn,
  proto: Proto,
  on: boolean,
): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  if (!CDNS.includes(cdn)) return fail("CDN نامعتبر است.");
  if (!PROTOS.includes(proto)) return fail("پروتکل نامعتبر است.");
  await setCleanAuto(id, cdn, proto, !!on);
  await addEvent(
    "info",
    "bridge",
    on
      ? `سوئیچ خودکار آی‌پی تمیز ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} روشن شد`
      : `سوئیچ خودکار آی‌پی تمیز ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} خاموش شد`,
  );
  return {
    ok: true,
    note: on ? "سوئیچ خودکار روشن شد." : "سوئیچ خودکار خاموش شد.",
    data: await build(),
  };
}

/** روی بریج: ذخیره‌ی آستانه‌ها و تعداد کاندیدهای بررسی‌شده‌ی سوئیچ خودکار. */
export async function saveBridgeCleanSettingsAction(id: string, settings: Partial<CleanSettings>): Promise<Res<BridgeCleanIpData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  if (!settings || typeof settings !== "object") return fail("تنظیمات نامعتبر است.");
  await saveCleanSettings(id, settings);
  await addEvent("info", "cleanip", `تنظیمات سوئیچ خودکار آی‌پی تمیز بریج «${b.name}» ذخیره شد`);
  return { ok: true, note: "تنظیمات ذخیره شد.", data: await bridgeCleanIpData(id) };
}

/** روی بریج: قفل انتخاب دستی یک مسیر؛ تا روشن بودنش سوئیچ خودکار آن را تغییر نمی‌دهد. */
export async function setBridgeCleanLockAction(
  id: string,
  cdn: Cdn,
  proto: Proto,
  on: boolean,
): Promise<Res<BridgeCleanIpData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  if (!CDNS.includes(cdn)) return fail("CDN نامعتبر است.");
  if (!PROTOS.includes(proto)) return fail("پروتکل نامعتبر است.");
  const current = (await getCleanIpMap(id))[cdn]?.[proto] ?? "";
  if (on && !current) return fail("برای قفل دستی اول یک آی‌پی تمیز انتخاب کنید.");
  await setCleanLock(id, cdn, proto, !!on);
  clearCleanPending(id, `${cdn}:${proto}`);
  await addEvent(
    "info",
    "cleanip",
    on
      ? `قفل انتخاب دستی آی‌پی تمیز ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} بریج «${b.name}» روشن شد`
      : `قفل انتخاب دستی آی‌پی تمیز ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} بریج «${b.name}» خاموش شد`,
  );
  return { ok: true, note: on ? "قفل دستی روشن شد." : "قفل دستی خاموش شد.", data: await bridgeCleanIpData(id) };
}

/** روی بریج: پاک کردن لیست سیاه موقت کاندیدهای ناموفق. */
export async function clearBridgeCleanBlacklistAction(id: string): Promise<Res<BridgeCleanIpData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  await clearCleanBlacklist(id);
  return { ok: true, note: "لیست سیاه موقت پاک شد.", data: await bridgeCleanIpData(id) };
}

/** روی بریج: probe مجدد آی‌پی‌های فعلی لیست (دکمه‌ی «به‌روزرسانی لیست»). */
export async function reprobeBridgeCleanIpsAction(id: string): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  const r = await reprobeCleanIps(id);
  if (!r.ok) return fail(r.error ?? "بررسی مجدد ناموفق بود.");
  await addEvent(
    "info",
    "cleanip",
    `بررسی مجدد آی‌پی‌های تمیز بریج انجام شد: ${r.alive} سالم از ${r.probed} تست`,
  );
  void pushReports();
  return {
    ok: true,
    note: r.probed
      ? `بررسی مجدد انجام شد: ${r.alive} سالم، ${r.removed} حذف از ${r.probed} آی‌پی.`
      : "آی‌پی تمیزی برای بررسی وجود ندارد.",
    data: await build(),
  };
}
