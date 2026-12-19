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
  type Config,
  type Proto,
} from "@/lib/types";
import {
  getBridgeCleanState,
  setBridgeCleanMeta,
  setCdnCleanState,
  getCleanMaxPing,
  listCleanIpSummaries,
  type BridgeCleanState,
  type CleanIpSummary,
} from "@/lib/cleanips";
import {
  getCleanSwitchInfo,
  saveCleanSwitchInfo,
  cleanStatesOf,
  cleanTickFor,
  handleCdnSelectionChanged,
  clearCleanBlacklist,
  clearCleanPending,
  getCleanBlacklistCount,
  getCleanSettings,
  saveCleanSettings,
  type CleanIpHealth,
  type CleanSwitchInfo,
  type CleanSettings,
} from "@/lib/cleanmon";
import { deleteBridgeMon, getBridgeMon, normalizeBridgeCdn, saveBridgeMon } from "@/lib/bridgemon";
import { cdnTickFor, saveCdnMonFor, saveCdnSettings, type CdnSettings } from "@/lib/netmon";
import { protoTickFor, setProtoAutoFor, setProtoActiveFor, saveProtoSettings, type ProtoSettings } from "@/lib/protomon";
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

export type { BridgeMonView, BridgeProviderView, CleanIpHealth, CleanSwitchInfo, CleanSettings, CdnSettings, ProtoSettings, BridgeCleanState, CleanIpSummary };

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
  /** ورودی دستی مشترک، آی‌پی فعال و کلید سوئیچ خودکار. */
  state: BridgeCleanState;
  /** آی‌پی‌های تمیز اسکن‌شده (یکتا با نتیجه‌ی پروتکل‌ها) */
  items: CleanIpSummary[];
  /** وضعیت سلامت لحظه‌ای هر IP فعال */
  health: CleanIpHealth[];
  /** آخرین سوئیچ هر CDN (خودکار/دستی) — پایدار حتی بعد از ری‌استارت */
  switchInfo: Partial<Record<Cdn, CleanSwitchInfo>>;
  /** تنظیمات مشترک سوئیچ خودکار این بریج. */
  settings: CleanSettings;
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
  const cfg = await getConfig();

  const applyPatches = (base: Config["cdn"]["providers"]): { providers: Config["cdn"]["providers"]; changed: Cdn[] } | { error: string } => {
    const providers = { ...base };
    const changed: Cdn[] = [];
    for (const it of Array.isArray(items) ? items : []) {
      if (!CDNS.includes(it.cdn)) return { error: "CDN نامعتبر است." };
      const clean = { domain: str(it.domain), address: str(it.address), host: str(it.host), sni: str(it.sni) };
      for (const v of Object.values(clean)) {
        if (v && !isHostLike(v)) return { error: `مقدار «${v}» آدرس یا دامنه‌ی معتبر نیست.` };
      }
      providers[it.cdn] = { ...providers[it.cdn], enabled: !!it.enabled, ...clean };
      if (!changed.includes(it.cdn)) changed.push(it.cdn);
    }
    // حداقل یک CDN روشن با دامنه/آدرس باید بماند؛ خاموش‌کردن آخرین مسیر اتصال را قطع می‌کند.
    const live = CDNS.some((c) => providers[c]?.enabled && !!(providers[c].address || providers[c].domain));
    if (!live) return { error: "حداقل یک CDN باید روشن و دارای دامنه یا آدرس باشد؛ خاموش‌کردن آخرین CDN اتصال را قطع می‌کند." };
    return { providers, changed };
  };

  // روی پورتال تنظیمات CDN سراسری است و همه‌ی بریج‌ها از cfg.cdn تغذیه می‌شوند؛
  // ذخیره فقط روی ردیف بریج بلافاصله توسط syncPortalBridges بازنویسی می‌شد.
  if (cfg.role === "iran") {
    const patched = applyPatches(cfg.cdn.providers);
    if ("error" in patched) return fail(patched.error);
    const prevProviders = cfg.cdn.providers;
    const nextCfg = { ...cfg, cdn: { ...cfg.cdn, providers: patched.providers } };
    await saveConfig(nextCfg);
    await syncPortalBridges(nextCfg);
    await addEvent("info", "bridge", `تنظیمات CDN همه‌ی بریج‌ها ذخیره شد`);
    const r = await applyConfig();
    if (!r.ok) {
      // برگشت به تنظیمات قبلی تا اتصال پورتال با کانفیگ نیمه‌کاره قطع نماند.
      const rollback = { ...cfg, cdn: { ...cfg.cdn, providers: prevProviders } };
      await saveConfig(rollback);
      await syncPortalBridges(rollback);
      await applyConfig().catch(() => undefined);
      return { ok: false, error: "اعمال ناموفق", msgs: r.msgs, data: await build() };
    }
    return {
      ok: true,
      note: patched.changed.length === 1 ? `تنظیمات ${CDN_LABEL[patched.changed[0]]} ذخیره و اعمال شد.` : "تنظیمات CDN ذخیره و اعمال شد.",
      msgs: r.msgs,
      data: await build(),
    };
  }

  const patched = applyPatches(b.cdn.providers);
  if ("error" in patched) return fail(patched.error);
  const prevProviders = b.cdn.providers;
  await updateBridgeCdn(id, { ...b.cdn, providers: patched.providers });
  await addEvent("info", "bridge", `تنظیمات CDN بریج «${b.name}» ذخیره شد`);

  const r = await applyConfig();
  if (!r.ok) {
    // اگر Xray کانفیگ جدید را نپذیرفت، همان تنظیمات قبلی برگردد تا اتصال قطع نماند.
    await updateBridgeCdn(id, { ...b.cdn, providers: prevProviders }).catch(() => undefined);
    await applyConfig().catch(() => undefined);
    return { ok: false, error: "اعمال ناموفق", msgs: r.msgs, data: await build() };
  }
  void pushReports();
  await handleCdnSelectionChanged(id, patched.changed).catch(() => undefined);
  return {
    ok: true,
    note: patched.changed.length === 1 ? `تنظیمات ${CDN_LABEL[patched.changed[0]]} ذخیره و اعمال شد.` : "تنظیمات CDN ذخیره و اعمال شد.",
    msgs: r.msgs,
    data: await build(),
  };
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
  // مانیتور آی‌پی تمیز بلافاصله CDN انتخاب‌شده را بگیرد، جایگزین همان CDN را آماده کند و منتظر ارزیابی نمونه بماند.
  await handleCdnSelectionChanged(id, cdn ? [cdn] : undefined).catch(() => undefined);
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
  const [state, items, switchInfo, settings, blacklisted] = await Promise.all([
    getBridgeCleanState(id),
    listCleanIpSummaries(),
    getCleanSwitchInfo(id),
    getCleanSettings(id),
    getCleanBlacklistCount(id),
  ]);
  const health = cleanStatesOf(id);
  return { state, items, health, switchInfo, settings, blacklisted };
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
 * روی بریج: ذخیره‌ی آی‌پی تمیز دستی مشترک. هر IP فقط به CDN واقعی خودش (بر اساس لیست اسکن‌شده)
 * اعمال می‌شود و CDN دیگر آی‌پی فعال خودش را نگه می‌دارد.
 * خالی فرستادن کادر یعنی پاک‌کردن ورودی دستی و انتخاب خودکار بهترین IP هر CDN از لیست همان CDN.
 */
export async function saveBridgeCleanIpAction(id: string, ip: string | null): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  const v = ip ? str(ip) : "";
  if (v && !isHostLike(v)) return fail("آی‌پی تمیز معتبر نیست.");
  const before = await getBridgeCleanState(id);
  const summaries = await listCleanIpSummaries();
  const mon = await getBridgeMon(id);
  const maxPing = await getCleanMaxPing();
  const enabledCdns = CDNS.filter((c) => {
    const d = b.cdn.providers[c];
    return !!d?.enabled && !!(d.domain || d.address || d.host || d.sni);
  });
  const activeCdns = enabledCdns.filter((c) => !mon.cdnOverride.includes(c));
  const requiredFor = (cdn: Cdn): Proto[] =>
    PROTOS.filter((p) => b.cdn.protocols[p].enabled && b.cdn.protocols[p].port && b.cdn.protocols[p].path);
  const scoreOf = (x: CleanIpSummary, cdn: Cdn): number | null => {
    const req = requiredFor(cdn);
    if (!req.length) return null;
    let worst = 0;
    for (const pr of req) {
      const ms = x.protocols[pr]?.latencyMs;
      if (ms == null || ms > maxPing) return null;
      worst = Math.max(worst, ms);
    }
    return worst;
  };
  const bestFor = (cdn: Cdn, exclude?: string): { ip: string; ms: number } | null => {
    let best: { ip: string; ms: number } | null = null;
    for (const x of summaries) {
      if (x.cdn !== cdn || x.ip === exclude) continue;
      const ms = scoreOf(x, cdn);
      if (ms === null) continue;
      if (!best || ms < best.ms) best = { ip: x.ip, ms };
    }
    return best;
  };

  const touched: Cdn[] = [];
  let logText = "";
  let note = "";
  let nextIp = v;

  if (v) {
    const owners = [...new Set(summaries.filter((x) => x.ip === v).map((x) => x.cdn))].filter((c) => CDNS.includes(c));
    const targets = owners.length ? owners : activeCdns.length === 1 ? activeCdns : enabledCdns.length === 1 ? enabledCdns : [];
    if (!targets.length) {
      return fail("این آی‌پی در لیست آی‌پی‌های تمیز هیچ CDNی نیست؛ ابتدا از صفحه‌ی اسکنر آی‌پی همان CDN آن را اسکن کنید.");
    }
    await setBridgeCleanMeta(id, { manualIp: v });
    for (const cdn of targets) {
      const from = before.cdns[cdn].activeIp;
      await setCdnCleanState(id, cdn, { activeIp: v });
      clearCleanPending(id, [cdn]);
      const picked = summaries.find((x) => x.ip === v && x.cdn === cdn);
      await saveCleanSwitchInfo(id, {
        at: Date.now(), cdn, from, to: v, ms: picked ? scoreOf(picked, cdn) : null,
        source: "manual", reason: "manual", note: "انتخاب دستی آی‌پی تمیز",
      }).catch(() => undefined);
      touched.push(cdn);
    }
    logText = `آی‌پی تمیز ${v} بریج «${b.name}» دستی اعمال شد`;
    note = `آی‌پی تمیز ${v} اعمال شد؛ در حال سنجش نمونه‌های همان CDN.`;
  } else {
    const removedManual = before.manualIp;
    await setBridgeCleanMeta(id, { manualIp: "" });
    for (const cdn of enabledCdns) {
      const cur = before.cdns[cdn].activeIp;
      // CDN دیگری که IP مستقل و غیرمرتبط با کادر دستی دارد دست‌نخورده می‌ماند.
      if (cur && cur !== removedManual) continue;
      const pick = bestFor(cdn);
      const to = pick?.ip ?? "";
      await setCdnCleanState(id, cdn, { activeIp: to });
      clearCleanPending(id, [cdn]);
      await saveCleanSwitchInfo(id, {
        at: Date.now(), cdn, from: cur, to, ms: pick?.ms ?? null,
        source: "manual", reason: "manual",
        note: to ? "انتخاب خودکار از لیست اسکن‌شده‌ی همین CDN" : "برداشتن آی‌پی تمیز",
      }).catch(() => undefined);
      touched.push(cdn);
      if (cdn === (activeCdns[0] ?? enabledCdns[0])) nextIp = to;
    }
    logText = removedManual
      ? `آی‌پی تمیز دستی بریج «${b.name}» پاک شد؛ IP هر CDN از لیست همان CDN انتخاب شد`
      : `آی‌پی تمیز بریج «${b.name}» از لیست هر CDN انتخاب شد`;
    note = nextIp
      ? `آی‌پی تمیز دستی پاک شد؛ ${nextIp} از لیست همان CDN انتخاب شد و در حال سنجش است.`
      : "آی‌پی تمیز دستی پاک شد؛ به آدرس/دامنه‌ی پیش‌فرض برگشت.";
  }

  await addEvent("info", "cleanip", logText);
  const r = await applyConfig();
  if (!r.ok) {
    // برگشت به وضعیت قبلی تا کانفیگ خراب روی بریج نماند.
    await setBridgeCleanMeta(id, { manualIp: before.manualIp }).catch(() => undefined);
    for (const c of CDNS) await setCdnCleanState(id, c, { activeIp: before.cdns[c].activeIp }).catch(() => undefined);
    await applyConfig().catch(() => undefined);
    return { ok: false, error: "اعمال ناموفق", msgs: r.msgs, data: await build() };
  }
  if (touched.length) await handleCdnSelectionChanged(id, touched).catch(() => undefined);
  void pushReports();
  return { ok: true, msgs: r.msgs, note, data: await build() };
}

/**
 * روی بریج: روشن/خاموش کردن سوئیچ خودکار مشترک آی‌پی تمیز.
 * وقتی روشن است، مانیتور هر CDN جداگانه آی‌پی همان CDN را روی سه پروتکل خودش تست می‌کند و
 * در صورت قطع یا تأخیر بالا، از آی‌پی‌های اسکن‌شده‌ی همان CDN جایگزین سالم انتخاب و اعمال می‌کند.
 */
export async function setBridgeCleanAutoAction(id: string, on: boolean): Promise<Res<BridgesData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  const b = await getBridge(id);
  if (!b) return fail("بریج پیدا نشد.");
  await setBridgeCleanMeta(id, { auto: !!on });
  clearCleanPending(id);
  if (on) void cleanTickFor(id).catch(() => undefined);
  void pushReports();
  await addEvent(
    "info",
    "cleanip",
    on ? `سوئیچ خودکار آی‌پی تمیز بریج «${b.name}» روشن شد` : `سوئیچ خودکار آی‌پی تمیز بریج «${b.name}» خاموش شد`,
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

/** روی بریج: پاک کردن لیست سیاه موقت کاندیدهای ناموفق. */
export async function clearBridgeCleanBlacklistAction(id: string): Promise<Res<BridgeCleanIpData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این کار فقط روی سرور خارج (بریج) انجام می‌شود.");
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  await clearCleanBlacklist(id);
  return { ok: true, note: "لیست سیاه موقت پاک شد.", data: await bridgeCleanIpData(id) };
}

/** ذخیره‌ی تنظیمات هوشمند سوئیچ خودکار CDN (روی پورتال و بریج). */
export async function saveBridgeCdnSettingsAction(id: string, settings: Partial<CdnSettings>): Promise<Res<BridgesData>> {
  await assertAdmin();
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  if (!settings || typeof settings !== "object") return fail("تنظیمات نامعتبر است.");
  await saveCdnSettings(id, settings);
  await addEvent("info", "cdn", `تنظیمات هوشمند سوئیچ خودکار CDN بریج «${(await getBridge(id))?.name ?? id}» ذخیره شد`);
  return { ok: true, note: "تنظیمات هوشمند CDN ذخیره شد.", data: await build() };
}

/** ذخیره‌ی تنظیمات هوشمند سوئیچ خودکار پروتکل (روی پورتال و بریج). */
export async function saveBridgeProtoSettingsAction(id: string, settings: Partial<ProtoSettings>): Promise<Res<BridgesData>> {
  await assertAdmin();
  if (!(await getBridge(id))) return fail("بریج پیدا نشد.");
  if (!settings || typeof settings !== "object") return fail("تنظیمات نامعتبر است.");
  await saveProtoSettings(id, settings);
  await addEvent("info", "proto", `تنظیمات هوشمند سوئیچ خودکار پروتکل بریج «${(await getBridge(id))?.name ?? id}» ذخیره شد`);
  return { ok: true, note: "تنظیمات هوشمند پروتکل ذخیره شد.", data: await build() };
}
