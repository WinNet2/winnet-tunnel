"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { applyConfig, type Msg } from "@/lib/apply";
import { getConfig } from "@/lib/store";
import { dropExitRules } from "@/lib/routing-store";
import {
  PSI_BIN,
  TOR_BIN,
  createExit,
  deleteExit,
  exitStatuses,
  fileExists,
  getPsiphonConfig,
  listExits,
  savePsiphonConfig,
  setExitEnabled,
  type ExitKind,
  type ExitRow,
} from "@/lib/proxies";
import {
  ensureExitMon,
  exitTick,
  getActiveTarget,
  getConnCount,
  getExitNote,
  getOverride,
  saveExitMonCfg,
  setChosen,
  syncOverrides,
} from "@/lib/exitmon";
import { getHealth, loadBal, normalizeBalancers, type Balancer } from "@/lib/balancer";
import { pingTarget } from "@/lib/exitping";
import { PING_MODES, type PingMode, type Strategy } from "@/lib/routing";
import { isLive } from "@/lib/system";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: Msg[] };
const fail = (error: string): Res<never> => ({ ok: false, error });

export interface ExitItem extends ExitRow {
  running: boolean;
  listening: boolean;
}

export interface ExitsData {
  live: boolean;
  role: "iran" | "kharej";
  psiConfig: string;
  psiBin: boolean;
  torBin: boolean;
  exits: ExitItem[];
}

export interface ExitMonItem {
  id: string;
  name: string;
  kind: ExitKind;
  region: string;
  enabled: boolean;
  running: boolean;
  listening: boolean;
  down: boolean;
  ok: boolean | null;
  latencyMs: number | null;
  checkedAt: number | null;
  /** تعداد اتصال زنده‌ی فعلی این خروجی */
  conns: number;
  /** این عضو الان مقصد ترافیک جدید همان بالانسر است (فقط برای نمایش سبز) */
  inUse?: boolean;
}

export interface BalView {
  id: string;
  name: string;
  strategy: Strategy;
  /** شناسه‌ی همه‌ی اعضای ذخیره‌شده (حتی خاموش) برای ویرایش */
  memberIds: string[];
  fallbackId: string | null;
  /** اعضای فعال برای نمایش وضعیت */
  members: ExitMonItem[];
  fallback: ExitMonItem | null;
  /** Override دستی فعلی؛ null یعنی انتخاب دستی نداریم */
  overrideId: string | null;
  /** خروجی فعلی که ترافیک جدید به آن می‌رود (دستی یا خودکار) */
  activeId: string | null;
  status: "ok" | "partial" | "down" | "none";
}

export interface ExitMonData {
  live: boolean;
  role: "iran" | "kharej";
  balancers: BalView[];
  items: ExitMonItem[];
  note: string;
}

export interface PingRow {
  id: string;
  name: string;
  ok: boolean;
  ms: number | null;
  ip: string | null;
  error?: string;
}

export interface BalInput {
  id: string;
  name: string;
  strategy: string;
  members: string[];
  fallback: string | null;
}

async function guard(): Promise<string | null> {
  const cfg = await getConfig();
  return cfg.role === "kharej" ? null : "این بخش فقط روی سرور خارج (بریج) است.";
}

function refresh() {
  revalidatePath("/exits");
  revalidatePath("/outbounds");
  revalidatePath("/routing");
  revalidatePath("/");
}

const label = (k: ExitKind) => (k === "tor" ? "Tor" : "Psiphon");
const newId = () => randomUUID().replace(/-/g, "").slice(0, 8);

async function buildExits(): Promise<ExitsData> {
  const [cfg, psiConfig, rows, st] = await Promise.all([getConfig(), getPsiphonConfig(), listExits(), exitStatuses()]);
  return {
    live: isLive(),
    role: cfg.role,
    psiConfig,
    psiBin: fileExists(PSI_BIN),
    torBin: fileExists(TOR_BIN),
    exits: rows.map((r) => {
      const s = st.find((x) => x.id === r.id);
      return { ...r, running: !!s?.active, listening: !!s?.listening };
    }),
  };
}

async function buildMon(): Promise<ExitMonData> {
  const [cfg, store, rows, st] = await Promise.all([getConfig(), loadBal(), listExits(), exitStatuses()]);
  const items: ExitMonItem[] = rows.map((r) => {
    const s = st.find((x) => x.id === r.id);
    const m = getHealth(r.id);
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      region: r.region,
      enabled: r.enabled,
      running: !!s?.active,
      listening: !!s?.listening,
      down: !!m?.down,
      ok: m?.ok ?? null,
      latencyMs: m?.latencyMs ?? null,
      checkedAt: m?.checkedAt ?? null,
      conns: getConnCount(r.id),
    };
  });
  const byId = new Map(items.map((i) => [i.id, i]));

  const balancers: BalView[] = normalizeBalancers(store.list, rows).map((b) => {
    const active = getActiveTarget(b.id);
    const members = b.members
      .map((id) => byId.get(id))
      .filter((x): x is ExitMonItem => !!x && x.enabled)
      .map((m) => ({ ...m, inUse: m.id === active }));
    const fallback = b.fallback ? (byId.get(b.fallback) ?? null) : null;
    const healthy = members.filter((m) => !m.down).length;
    const status: BalView["status"] =
      members.length === 0 ? "none" : healthy === 0 ? "down" : healthy < members.length ? "partial" : "ok";
    return {
      id: b.id,
      name: b.name,
      strategy: b.strategy,
      memberIds: b.members,
      fallbackId: b.fallback,
      members,
      fallback,
      overrideId: getOverride(b.id),
      activeId: active,
      status,
    };
  });

  return {
    live: isLive(),
    role: cfg.role,
    balancers,
    items,
    note: getExitNote(),
  };
}

// ───────────── Exits ─────────────

export async function getExitsAction(): Promise<Res<ExitsData>> {
  await assertAdmin();
  ensureExitMon();
  return { ok: true, data: await buildExits() };
}

export async function savePsiConfigAction(json: string): Promise<Res<ExitsData>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  const err = await savePsiphonConfig(json);
  if (err) return fail(err);
  return { ok: true, data: await buildExits() };
}

export async function createExitAction(input: { kind: ExitKind; name: string; region: string }): Promise<Res<ExitsData>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  const r = await createExit(input);
  if (!r.ok) return fail(r.error ?? "خطا");
  refresh();
  return { ok: true, data: await buildExits() };
}

export async function toggleExitAction(id: string, enabled: boolean): Promise<Res<ExitsData>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  const r = await setExitEnabled(id, enabled);
  if (!r.ok) return fail(r.error ?? "خطا");
  const ap = await applyConfig();
  await syncOverrides();
  refresh();
  return { ok: ap.ok, error: ap.ok ? undefined : "اعمال ناموفق", msgs: ap.msgs, data: await buildExits() };
}

export async function deleteExitAction(id: string): Promise<Res<ExitsData>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  const r = await deleteExit(id);
  if (!r.ok) return fail(r.error ?? "خطا");
  await dropExitRules(id);
  const ap = await applyConfig();
  await syncOverrides();
  refresh();
  return { ok: ap.ok, error: ap.ok ? undefined : "اعمال ناموفق", msgs: ap.msgs, data: await buildExits() };
}

// ───────────── Ping (Outbounds) ─────────────

export async function pingExitsAction(mode: PingMode): Promise<Res<PingRow[]>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  if (!(PING_MODES as readonly string[]).includes(mode)) return fail("حالت تست نامعتبر است.");

  const exits = (await listExits()).filter((e) => e.enabled);
  const targets: { id: string; name: string; socksPort: number | null }[] = [
    { id: "exit", name: "Direct · همین سرور", socksPort: null },
    ...exits.map((e) => ({ id: e.id, name: `${label(e.kind)} · ${e.name}`, socksPort: e.socksPort })),
  ];
  const rows = await Promise.all(
    targets.map(async (t) => {
      const r = await pingTarget(mode, t.socksPort);
      return { id: t.id, name: t.name, ok: r.ok, ms: r.ms, ip: r.ip, error: r.error };
    }),
  );
  return { ok: true, data: rows };
}

// ───────────── Balancers / monitor ─────────────

export async function getExitMonAction(): Promise<Res<ExitMonData>> {
  await assertAdmin();
  ensureExitMon();
  return { ok: true, data: await buildMon() };
}

/** ذخیره‌ی کل لیست بالانسرها (نام، استراتژی، اعضا، فالبک) و اعمال روی Xray. */
export async function saveExitMonAction(input: { balancers: BalInput[] }): Promise<Res<ExitMonData>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  const list: Balancer[] = (Array.isArray(input.balancers) ? input.balancers : []).slice(0, 200).map((x) => ({
    id: /^[A-Za-z0-9]{4,32}$/.test(String(x.id ?? "")) ? String(x.id) : newId(),
    name: String(x.name ?? ""),
    strategy: String(x.strategy ?? "") as Strategy,
    members: Array.isArray(x.members) ? x.members.map(String) : [],
    fallback: x.fallback ? String(x.fallback) : null,
  }));
  await saveExitMonCfg({ list });
  const ap = await applyConfig();
  await syncOverrides();
  refresh();
  return { ok: ap.ok, error: ap.ok ? undefined : "اعمال ناموفق", msgs: ap.msgs, data: await buildMon() };
}

/**
 * انتخاب دستی عضو فعال بالانسر (Override) بدون ری‌استارت هسته.
 * exitId=null یعنی لغو Override و برگشت به انتخاب خودکار.
 */
export async function chooseMemberAction(balId: string, exitId: string | null): Promise<Res<ExitMonData>> {
  await assertAdmin();
  const g = await guard();
  if (g) return fail(g);
  const err = await setChosen(balId, exitId);
  if (err) return fail(err);
  refresh();
  return { ok: true, data: await buildMon() };
}

/** تست Real delay همه‌ی اعضای فعال، شمارش اتصال و به‌روزرسانی انتخاب خودکار. */
export async function exitProbeAction(): Promise<Res<ExitMonData>> {
  await assertAdmin();
  await exitTick();
  return { ok: true, data: await buildMon() };
}
