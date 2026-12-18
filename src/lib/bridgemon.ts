import { deleteSetting, getSetting, setSetting, type BridgeCdn } from "./store";
import { CDNS, PROTOS, defaultConfig, type Cdn, type DomainSet, type Proto, type ProtoSet } from "./types";

export interface BridgeMonCfg {
  cdnAuto: boolean;
  cdnPriority: Cdn[];
  cdnOverride: Cdn[];
  protoAuto: boolean;
  protoActive: Proto | null;
  protoSuggest: Proto | null;
}

export interface CdnState {
  cdn: Cdn;
  code: number;
  ok: boolean | null;
  down: boolean;
  blocked: boolean;
  latencyMs: number | null;
  fails: number;
  oks: number;
  checkedAt: number;
}

export interface ProtoState {
  proto: Proto;
  cdn: Cdn | null;
  ok: boolean | null;
  blocked: boolean;
  code: number;
  latencyMs: number | null;
  /** تعداد نمونه‌های موفق میانه (۳ در روش پایدار) */
  samples?: number;
  fails: number;
  oks: number;
  checkedAt: number;
}

export interface BridgeRt {
  cdn: Map<Cdn, CdnState>;
  proto: Map<Proto, ProtoState>;
  cdnNote: string;
  protoNote: string;
  protoPending: { cand: Proto; rounds: number } | null;
  lastCdnSwitch: number;
  lastProtoSwitch: number;
}

const g = globalThis as typeof globalThis & { __winnetBridgeRt?: Map<string, BridgeRt> };
const RT: Map<string, BridgeRt> = (g.__winnetBridgeRt ??= new Map<string, BridgeRt>());

/** وضعیت زنده‌ی یک بریج (در حافظه). */
export function rtOf(bid: string): BridgeRt {
  let r = RT.get(bid);
  if (!r) {
    r = { cdn: new Map(), proto: new Map(), cdnNote: "", protoNote: "", protoPending: null, lastCdnSwitch: 0, lastProtoSwitch: 0 };
    RT.set(bid, r);
  }
  return r;
}

/** وضعیت بریج‌هایی که دیگر وجود ندارند پاک می‌شود. */
export function pruneRt(ids: string[]) {
  for (const k of [...RT.keys()]) if (!ids.includes(k)) RT.delete(k);
}

export function dropRt(bid: string) {
  RT.delete(bid);
}

/** Last bridge→portal report link result (in-memory, per bridge). */
export interface ReportLinkState {
  ok: boolean;
  status: number;
  at: number;
  message?: string;
}
const LG = globalThis as typeof globalThis & { __winnetReportLinks?: Map<string, ReportLinkState> };
const RL: Map<string, ReportLinkState> = (LG.__winnetReportLinks ??= new Map());
export function setReportLink(bid: string, v: ReportLinkState) {
  RL.set(bid, v);
}
export function getReportLink(bid: string): ReportLinkState | null {
  return RL.get(bid) ?? null;
}
export function dropReportLink(bid: string) {
  RL.delete(bid);
}
/** 403/404 from the portal means the node was removed or its UUID was rotated. */
export function isPortalRevoked(bid: string): boolean {
  const l = RL.get(bid);
  return !!l && !l.ok && (l.status === 403 || l.status === 404);
}

/** همه‌ی وضعیت پروتکل‌ها با شناسه‌ی بریج (برای داشبورد). */
export function allProtoStates(): (ProtoState & { bridgeId: string })[] {
  return [...RT.entries()].flatMap(([bid, r]) => [...r.proto.values()].map((s) => ({ ...s, bridgeId: bid })));
}

const onlyCdn = (xs: unknown[]): Cdn[] =>
  xs.filter((c, i, a): c is Cdn => (CDNS as readonly string[]).includes(String(c)) && a.indexOf(c) === i) as Cdn[];
const onlyProto = (v: unknown): Proto | null => ((PROTOS as readonly string[]).includes(String(v)) ? (v as Proto) : null);

export async function getBridgeMon(bid: string): Promise<BridgeMonCfg> {
  const v = await getSetting<Partial<BridgeMonCfg>>(`bmon:${bid}`, {});
  const pr = onlyCdn(Array.isArray(v.cdnPriority) ? v.cdnPriority : []);
  return {
    cdnAuto: !!v.cdnAuto,
    cdnPriority: [...pr, ...CDNS.filter((c) => !pr.includes(c))],
    cdnOverride: onlyCdn(Array.isArray(v.cdnOverride) ? v.cdnOverride : []),
    protoAuto: !!v.protoAuto,
    protoActive: onlyProto(v.protoActive),
    protoSuggest: onlyProto(v.protoSuggest),
  };
}

export async function saveBridgeMon(bid: string, patch: Partial<BridgeMonCfg>) {
  const cur = await getBridgeMon(bid);
  await setSetting(`bmon:${bid}`, { ...cur, ...patch });
}

/** حذف کامل تنظیمات مانیتور، انتخاب آی‌پی تمیز، سوئیچ خودکار و وضعیت زنده‌ی یک بریج از دیتابیس و حافظه. */
export async function deleteBridgeMon(bid: string) {
  await deleteSetting(`bmon:${bid}`);
  await deleteSetting(`cip:${bid}`);
  await deleteSetting(`cipauto:${bid}`);
  for (const k of ["cipstate", "cipconf", "cipinfo", "cipblack", "ciplock", "ciplast", "cdnconf", "protoconf"]) {
    await deleteSetting(`${k}:${bid}`).catch(() => undefined);
  }
  dropReportLink(bid);
  dropRt(bid);
}

/** یک‌بار: تنظیمات مانیتور قدیمی (تک‌بریجی) به اولین بریج منتقل می‌شود. */
export async function migrateLegacy(firstId?: string) {
  if (!firstId) return;
  if (await getSetting<boolean>("bmon_migrated", false)) return;
  const [c, p, o, r] = await Promise.all([
    getSetting<{ autoSwitch?: boolean; priority?: unknown[] }>("cdnmon", {}),
    getSetting<{ autoSwitch?: boolean }>("protomon", {}),
    getSetting<{ down?: unknown[] }>("cdnOverride", {}),
    getSetting<{ active?: unknown; suggest?: unknown }>("protoState", {}),
  ]);
  await saveBridgeMon(firstId, {
    cdnAuto: !!c.autoSwitch,
    cdnPriority: onlyCdn(c.priority ?? []),
    cdnOverride: onlyCdn(o.down ?? []),
    protoAuto: !!p.autoSwitch,
    protoActive: onlyProto(r.active),
    protoSuggest: onlyProto(r.suggest),
  });
  await setSetting("bmon_migrated", true);
}

/** کامل‌کردن تنظیمات CDN و پروتکل یک بریج با مقادیر پیش‌فرض. */
export function normalizeBridgeCdn(raw: {
  providers?: Partial<Record<Cdn, DomainSet>>;
  protocols?: Partial<Record<Proto, ProtoSet>>;
  fingerprint?: string;
  xhttpMode?: string;
}): BridgeCdn {
  const d = defaultConfig().cdn;
  const providers = {} as Record<Cdn, DomainSet>;
  for (const c of CDNS) providers[c] = { ...d.providers[c], ...(raw.providers?.[c] ?? {}) };
  const protocols = {} as Record<Proto, ProtoSet>;
  for (const p of PROTOS) protocols[p] = { ...d.protocols[p], ...(raw.protocols?.[p] ?? {}) };
  return { providers, protocols, fingerprint: raw.fingerprint || "chrome", xhttpMode: raw.xhttpMode || "auto" };
}
