"use server";

import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, pool } from "@/db";
import { admins, forwards, nodes as nodesT } from "@/db/schema";
import { applyConfig, buildConfigPreview, validate, type ApplyResult, type Msg } from "@/lib/apply";
import {
  assertAdmin,
  clientIp,
  createSession,
  destroySession,
  hasAdmin,
  hashPassword,
  lockRemaining,
  recordFail,
  recordSuccess,
  revokeOtherSessions,
  verifyPassword,
} from "@/lib/auth";
import { verifyTotp } from "@/lib/totp";
import { loadDashboard, type Dashboard } from "@/lib/dashboard";
import { probeNow } from "@/lib/monitor";
import {
  addEvent,
  clearEvents,
  ensureSchema,
  getConfig,
  listForwards,
  listNodes,
  newNodeId,
  nextSocksPort,
  purgeNodes,
  recentEvents,
  saveConfig,
  syncPortalBridges,
} from "@/lib/store";
import { clearServerLogs, isLive, journal, serviceInfo, sh, DIR, SERVICE } from "@/lib/system";
import { CDNS, PROTOS, FINGERPRINTS, XHTTP_MODES, STATS_API_PORT, defaultConfig, isHostLike, validPort, type Config, type NodeRow } from "@/lib/types";
import { makeNodeBundle, panelOutboundSnippet } from "@/lib/xray";
import { dropSuggestions } from "@/lib/tgbot";
import { getHeaderUptime } from "@/lib/uptime";
import type { HeaderUptime } from "@/lib/header-status";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: Msg[]; needTotp?: boolean };
const fail = (error: string): Res<never> => ({ ok: false, error });
const done = <T = undefined>(r: ApplyResult): Res<T> => ({
  ok: r.ok,
  msgs: r.msgs,
  error: r.ok ? undefined : r.msgs.filter((m) => m.level === "error").map((m) => m.text).join("\n"),
});

/**
 * آدرس گزارش به پورتال: همان host که مدیر با آن پنل را باز کرده،
 * به‌همراه مسیر مخفی پنل (اگر تنظیم شده باشد).
 */
async function reportUrl(): Promise<string> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  if (!host) return "";
  let path = "";
  try {
    const j = JSON.parse(fs.readFileSync(`${DIR}/panel.json`, "utf8")) as { path?: unknown };
    path = typeof j.path === "string" ? j.path : "";
  } catch {
    /* panel.json may not exist */
  }
  return `https://${host}${path ? `/${path}` : ""}/api/bridge-report`;
}

// ───────────── Auth ─────────────

export async function loginAction(username: string, password: string, code?: string): Promise<Res> {
  await ensureSchema();
  const ip = await clientIp();
  const lock = lockRemaining(ip);
  if (lock) return fail(`تلاش‌های ناموفق زیاد بود. ${Math.ceil(lock / 60)} دقیقه دیگر دوباره امتحان کنید.`);
  const r = await db.select().from(admins).where(eq(admins.username, String(username).trim())).limit(1);
  if (!r[0] || !verifyPassword(String(password), r[0].passwordHash)) {
    recordFail(ip);
    return fail("نام کاربری یا رمز عبور اشتباه است.");
  }
  if (r[0].totpEnabled) {
    if (!code || !String(code).trim()) return { ok: false, error: "کد تأیید دو مرحله‌ای را وارد کنید.", needTotp: true };
    if (!verifyTotp(r[0].totpSecret, String(code))) {
      recordFail(ip);
      return { ok: false, error: "کد دو مرحله‌ای نامعتبر است.", needTotp: true };
    }
  }
  recordSuccess(ip);
  await createSession(r[0].id, r[0].username);
  return { ok: true };
}

export async function setupAction(username: string, password: string): Promise<Res> {
  await ensureSchema();
  if (await hasAdmin()) return fail("مدیر قبلاً ساخته شده است.");
  const u = String(username).trim();
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(u)) return fail("نام کاربری باید ۳ تا ۳۲ حرف انگلیسی/عدد باشد.");
  if (String(password).length < 8) return fail("رمز عبور حداقل ۸ کاراکتر باشد.");
  const r = await db.insert(admins).values({ username: u, passwordHash: hashPassword(password) }).returning();
  await createSession(r[0].id, u);
  await addEvent("info", "auth", `حساب مدیر «${u}» ساخته شد`);
  return { ok: true };
}

export async function logoutAction(): Promise<Res> {
  await destroySession();
  return { ok: true };
}

export async function changePasswordAction(oldPw: string, newPw: string): Promise<Res> {
  const a = await assertAdmin();
  if (String(newPw).length < 8) return fail("رمز جدید حداقل ۸ کاراکتر باشد.");
  const r = await db.select().from(admins).where(eq(admins.id, a.id)).limit(1);
  if (!r[0] || !verifyPassword(String(oldPw), r[0].passwordHash)) return fail("رمز فعلی اشتباه است.");
  await db.update(admins).set({ passwordHash: hashPassword(newPw) }).where(eq(admins.id, a.id));
  await revokeOtherSessions(a.id, a.sid);
  await addEvent("info", "auth", "رمز عبور تغییر کرد");
  return { ok: true };
}

// ───────────── Live data ─────────────

export async function dashboardAction(): Promise<Res<Dashboard>> {
  await assertAdmin();
  return { ok: true, data: await loadDashboard() };
}

export async function headerStatusAction(): Promise<Res<HeaderUptime>> {
  await assertAdmin();
  return { ok: true, data: await getHeaderUptime() };
}

export async function probeAction(nodeId?: string): Promise<Res<Dashboard>> {
  await assertAdmin();
  await probeNow(nodeId);
  return { ok: true, data: await loadDashboard() };
}

// ───────────── Tunnel settings (ایران) ─────────────

const str = (v: unknown, max = 253) => String(v ?? "").trim().slice(0, max);
const limitOf = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(1_000_000, n) : 0;
};

function sanitize(input: Config, cur: Config): { cfg: Config; error?: string } {
  const cfg: Config = JSON.parse(JSON.stringify(cur));
  cfg.serverName = str(input.serverName, 60);
  for (const c of CDNS) {
    const s = input.cdn?.providers?.[c];
    if (!s) continue;
    const d = cfg.cdn.providers[c];
    d.enabled = !!s.enabled;
    d.domain = str(s.domain).toLowerCase();
    d.address = str(s.address).toLowerCase();
    d.host = str(s.host).toLowerCase();
    d.sni = str(s.sni).toLowerCase();
    for (const v of [d.domain, d.address, d.host, d.sni]) if (v && !isHostLike(v)) return { cfg, error: `مقدار «${v}» آدرس یا دامنه معتبر نیست.` };
  }
  for (const p of PROTOS) {
    const s = input.cdn?.protocols?.[p];
    if (!s) continue;
    const port = Number(s.port);
    if (!validPort(port)) return { cfg, error: "پورت باید عددی بین ۱ تا ۶۵۵۳۵ باشد." };
    let path = str(s.path, 80) || cur.cdn.protocols[p].path;
    if (!path.startsWith("/")) path = "/" + path;
    if (!/^\/[A-Za-z0-9._~\-/]*$/.test(path)) return { cfg, error: "مسیر فقط حروف انگلیسی، عدد و - _ . / داشته باشد." };
    cfg.cdn.protocols[p] = { enabled: !!s.enabled, port, path };
  }
  if ((FINGERPRINTS as readonly string[]).includes(input.cdn?.fingerprint)) cfg.cdn.fingerprint = input.cdn.fingerprint;
  if ((XHTTP_MODES as readonly string[]).includes(input.cdn?.xhttpMode)) cfg.cdn.xhttpMode = input.cdn.xhttpMode;
  if (input.cdn?.tls) {
    cfg.cdn.tls.mode = input.cdn.tls.mode === "custom" ? "custom" : "self";
    cfg.cdn.tls.certPath = str(input.cdn.tls.certPath, 200);
    cfg.cdn.tls.keyPath = str(input.cdn.tls.keyPath, 200);
  }
  return { cfg };
}

export async function saveTunnelAction(input: Config, apply: boolean): Promise<Res> {
  await assertAdmin();
  const cur = await getConfig();
  const { cfg, error } = sanitize(input, cur);
  if (error) return fail(error);
  const [nodes, fwds] = await Promise.all([listNodes(), listForwards()]);
  const problems = validate(cfg, nodes, fwds);
  const errs = problems.filter((p) => p.level === "error");
  if (errs.length) return { ok: false, error: errs.map((e) => e.text).join("\n"), msgs: problems };
  await saveConfig(cfg);
  if (cfg.role === "iran") await syncPortalBridges(cfg);
  revalidatePath("/", "layout");
  if (!apply) return { ok: true, msgs: problems };
  const r = await applyConfig();
  return { ...done(r), msgs: [...problems.filter((p) => p.level === "warn"), ...r.msgs.filter((m) => !problems.includes(m))] };
}

export async function disableCdnTunnelAction(): Promise<Res> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "iran") return fail("این عملیات فقط روی سرور ایران (پورتال) است.");
  const ports = PROTOS.filter((p) => cfg.cdn.protocols[p].enabled).map((p) => cfg.cdn.protocols[p].port);
  for (const p of PROTOS) cfg.cdn.protocols[p].enabled = false;
  const clean = defaultConfig();
  for (const c of CDNS) cfg.cdn.providers[c] = { ...clean.cdn.providers[c], enabled: false };
  await saveConfig(cfg);
  if (cfg.role === "iran") await syncPortalBridges(cfg);
  const r = await applyConfig();
  if (isLive()) {
    for (const port of ports) {
      if (validPort(port) && port !== 22 && port !== 80) {
        await sh(`command -v ufw >/dev/null && ufw delete allow ${Number(port)}/tcp >/dev/null 2>&1; true`);
      }
    }
  }
  await addEvent("warn", "tunnel", "تانل CDN حذف شد؛ پروتکل‌ها و CDNها خاموش، دامنه‌ها پاک و Xray متوقف شد");
  revalidatePath("/", "layout");
  return done(r);
}

export async function applyAction(): Promise<Res> {
  await assertAdmin();
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

export async function setRoleAction(role: "iran" | "kharej"): Promise<Res> {
  await assertAdmin();
  const cfg = await getConfig();
  cfg.role = role;
  await saveConfig(cfg);
  await addEvent("info", "tunnel", `نقش سرور روی «${role === "iran" ? "ایران (مستر)" : "خارج (بریج)"}» تنظیم شد`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// ───────────── Nodes (ایران) ─────────────

export async function createNodeAction(name: string, ip: string, socksPort?: number, trafficLimitGb?: number): Promise<Res<NodeRow>> {
  await assertAdmin();
  const n = str(name, 40);
  const addr = str(ip, 64);
  if (!n) return fail("نام لوکیشن را وارد کنید.");
  if (addr && !isHostLike(addr)) return fail("آی‌پی سرور خارج معتبر نیست.");
  const all = await listNodes();
  if (all.some((x) => x.name === n)) return fail("لوکیشنی با این نام وجود دارد.");
  const port = socksPort ? Number(socksPort) : await nextSocksPort();
  if (!validPort(port) || port < 1024) return fail("پورت SOCKS باید بین ۱۰۲۴ و ۶۵۵۳۵ باشد.");
  if (port === STATS_API_PORT) return fail(`پورت ${STATS_API_PORT} برای Xray API رزرو است.`);
  if (all.some((x) => x.socksPort === port)) return fail(`پورت ${port} برای لوکیشن دیگری استفاده شده است.`);
  const row: NodeRow = {
    id: newNodeId(),
    name: n,
    ip: addr,
    uuid: randomUUID(),
    socksPort: port,
    enabled: true,
    note: "",
    trafficLimitGb: limitOf(trafficLimitGb),
  };
  await db.insert(nodesT).values(row);
  await addEvent("info", "node", `لوکیشن «${n}» ساخته شد (SOCKS ${port})`);
  {
    const c = await getConfig();
    if (c.role === "iran") await syncPortalBridges(c);
  }
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return { ...done(r), ok: true, data: row };
}

export async function updateNodeAction(
  id: string,
  patch: { name?: string; ip?: string; socksPort?: number; enabled?: boolean; note?: string; trafficLimitGb?: number },
): Promise<Res> {
  await assertAdmin();
  const all = await listNodes();
  const cur = all.find((n) => n.id === id);
  if (!cur) return fail("لوکیشن پیدا نشد.");
  if (patch.enabled === true && !cur.enabled) {
    const { getNodeQuotaView } = await import("@/lib/quota");
    const q = await getNodeQuotaView(id);
    if (q?.level === 2) {
      return fail("سقف ترافیک این لوکیشن پر شده است؛ برای فعال‌سازی دوباره، سقف را افزایش دهید یا شمارنده را صفر کنید.");
    }
  }
  const set: Partial<NodeRow> = {};
  if (patch.name !== undefined) {
    const nm = str(patch.name, 40);
    if (!nm) return fail("نام نمی‌تواند خالی باشد.");
    if (all.some((x) => x.id !== id && x.name === nm)) return fail("لوکیشنی با این نام وجود دارد.");
    set.name = nm;
  }
  if (patch.ip !== undefined) {
    const v = str(patch.ip, 64);
    if (v && !isHostLike(v)) return fail("آی‌پی معتبر نیست.");
    set.ip = v;
  }
  if (patch.socksPort !== undefined) {
    const p = Number(patch.socksPort);
    if (!validPort(p) || p < 1024) return fail("پورت SOCKS باید بین ۱۰۲۴ و ۶۵۵۳۵ باشد.");
    if (p === STATS_API_PORT) return fail(`پورت ${STATS_API_PORT} برای Xray API رزرو است.`);
    if (all.some((x) => x.id !== id && x.socksPort === p)) return fail(`پورت ${p} برای لوکیشن دیگری استفاده شده است.`);
    set.socksPort = p;
  }
  if (patch.enabled !== undefined) set.enabled = !!patch.enabled;
  if (patch.note !== undefined) set.note = str(patch.note, 200);
  if (patch.trafficLimitGb !== undefined) set.trafficLimitGb = limitOf(patch.trafficLimitGb);
  await db.update(nodesT).set(set).where(eq(nodesT.id, id));
  if (set.enabled !== undefined) await addEvent("info", "node", `لوکیشن «${cur.name}» ${set.enabled ? "فعال" : "غیرفعال"} شد`);
  {
    const c = await getConfig();
    if (c.role === "iran") await syncPortalBridges(c);
  }
  const r = await applyConfig();
  if (patch.trafficLimitGb !== undefined) {
    const { checkQuotas } = await import("@/lib/quota");
    await checkQuotas();
  }
  revalidatePath("/", "layout");
  return done(r);
}

export async function deleteNodeAction(id: string): Promise<Res> {
  await assertAdmin();
  const cur = (await listNodes()).find((n) => n.id === id);
  if (!cur) return fail("لوکیشن پیدا نشد.");
  await db.delete(forwards).where(eq(forwards.nodeId, id));
  await db.delete(nodesT).where(eq(nodesT.id, id));
  // پاک‌سازی کامل داده‌های وابسته در دیتابیس (probes، traffic، bridges، bmon)
  await purgeNodes([id]);
  await dropSuggestions("cdn", id);
  await dropSuggestions("proto", id);
  await addEvent("warn", "node", `لوکیشن «${cur.name}» حذف شد`);
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

export async function nodeBundleAction(id: string): Promise<Res<{ bundle: string; snippet: string }>> {
  await assertAdmin();
  const node = (await listNodes()).find((n) => n.id === id);
  if (!node) return fail("لوکیشن پیدا نشد.");
  const cfg = await getConfig();
  const url = await reportUrl();
  return { ok: true, data: { bundle: makeNodeBundle(cfg, node, url || undefined), snippet: panelOutboundSnippet(node) } };
}

/** Revoke the old UUID/bundle and issue a fresh one for this location. */
export async function rotateNodeUuidAction(id: string): Promise<Res<{ bundle: string; snippet: string }>> {
  await assertAdmin();
  const node = (await listNodes()).find((n) => n.id === id);
  if (!node) return fail("لوکیشن پیدا نشد.");
  const uuid = randomUUID();
  await db.update(nodesT).set({ uuid }).where(eq(nodesT.id, id));
  const r = await applyConfig();
  if (!r.ok) {
    await db.update(nodesT).set({ uuid: node.uuid }).where(eq(nodesT.id, id));
    await applyConfig().catch(() => null);
    return done<{ bundle: string; snippet: string }>(r);
  }
  await addEvent("warn", "node", `UUID لوکیشن «${node.name}» چرخانده شد؛ Bundle و کانفیگ قبلی دیگر کار نمی‌کنند`);
  const cfg = await getConfig();
  if (cfg.role === "iran") await syncPortalBridges(cfg);
  const url = await reportUrl();
  revalidatePath("/", "layout");
  return {
    ...done(r),
    data: { bundle: makeNodeBundle(cfg, { ...node, uuid }, url || undefined), snippet: panelOutboundSnippet(node) },
  };
}

/** Reset the traffic counter and quota alert state of one location. */
export async function resetNodeTrafficAction(id: string): Promise<Res> {
  await assertAdmin();
  const node = (await listNodes()).find((n) => n.id === id);
  if (!node) return fail("لوکیشن پیدا نشد.");
  await pool.query("delete from wn_traffic where node_id = $1", [id]);
  const { resetQuotaState } = await import("@/lib/quota");
  await resetQuotaState(id);
  const { checkQuotas } = await import("@/lib/quota");
  await checkQuotas();
  await addEvent("info", "node", `شمارنده ترافیک لوکیشن «${node.name}» صفر شد`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// ───────────── Forwards ─────────────

export async function createForwardAction(f: {
  name: string;
  nodeId: string;
  localPort: number;
  targetHost: string;
  targetPort: number;
  network: string;
}): Promise<Res> {
  await assertAdmin();
  const name = str(f.name, 40);
  const host = str(f.targetHost, 253);
  const lp = Number(f.localPort);
  const tp = Number(f.targetPort);
  if (!name) return fail("نام را وارد کنید.");
  if (!host || !isHostLike(host)) return fail("آدرس مقصد معتبر نیست.");
  if (!validPort(lp) || lp < 1024 || !validPort(tp)) return fail("پورت‌ها معتبر نیستند.");
  if (lp === STATS_API_PORT) return fail(`پورت ${STATS_API_PORT} برای Xray API رزرو است.`);
  const nodes = await listNodes();
  if (!nodes.some((n) => n.id === f.nodeId)) return fail("لوکیشن را انتخاب کنید.");
  if (nodes.some((n) => n.socksPort === lp)) return fail(`پورت ${lp} پورت SOCKS یکی از لوکیشن‌هاست.`);
  const cfg = await getConfig();
  if (PROTOS.some((p) => cfg.cdn.protocols[p].enabled && cfg.cdn.protocols[p].port === lp)) return fail(`پورت ${lp} پورت تانل است.`);
  const existing = await listForwards();
  if (existing.some((x) => x.localPort === lp)) return fail(`پورت ${lp} قبلاً فوروارد شده است.`);
  const network = ["tcp", "udp", "tcp,udp"].includes(f.network) ? f.network : "tcp";
  await db.insert(forwards).values({ name, nodeId: f.nodeId, localPort: lp, targetHost: host, targetPort: tp, network, enabled: true });
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

export async function toggleForwardAction(id: number, enabled: boolean): Promise<Res> {
  await assertAdmin();
  await db.update(forwards).set({ enabled }).where(eq(forwards.id, id));
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

export async function deleteForwardAction(id: number): Promise<Res> {
  await assertAdmin();
  await db.delete(forwards).where(eq(forwards.id, id));
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

// ───────────── Services & logs ─────────────

export async function serviceControlAction(act: "start" | "stop" | "restart"): Promise<Res> {
  await assertAdmin();
  if (!isLive()) return fail("Xray روی این ماشین نصب نیست (حالت پیش‌نمایش).");
  if (act === "start" || act === "restart") {
    const r = await applyConfig({ forceRestart: act === "restart" });
    return done(r);
  }
  await sh(`systemctl stop ${SERVICE}`);
  await addEvent("warn", "service", "Xray متوقف شد");
  return { ok: true };
}

export async function logsAction(): Promise<
  Res<{ journal: string; config: string; events: { id: number; level: string; scope: string; message: string; at: string }[]; info: Awaited<ReturnType<typeof serviceInfo>> }>
> {
  await assertAdmin();
  const [preview, ev, jr, info] = await Promise.all([buildConfigPreview(), recentEvents(100), journal(80), serviceInfo()]);
  const cfgText = preview.text.replace(/"id": "[0-9a-f-]{36}"/g, '"id": "••••••••"');
  return {
    ok: true,
    data: {
      journal: jr,
      config: cfgText,
      events: ev.map((e) => ({ id: e.id, level: e.level, scope: e.scope, message: e.message, at: e.createdAt.toISOString() })),
      info,
    },
  };
}

export async function clearLogsAction(): Promise<Res<{ files: number; journal: boolean }>> {
  await assertAdmin();
  await clearEvents();
  try {
    const server = await clearServerLogs();
    return { ok: true, data: server };
  }
  catch (e) {
    return { ok: false, error: "پاک‌سازی لاگ‌های سرور ناموفق بود: " + (e instanceof Error ? e.message : String(e)) };
  }
}
