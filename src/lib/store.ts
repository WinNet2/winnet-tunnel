import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import { db, pool } from "@/db";
import { bridges, events, forwards, nodes, probes, settings, traffic } from "@/db/schema";
import { normalizeConfig, type Config, type ForwardRow, type NodeRow, NODE_SOCKS_BASE } from "./types";

let ready: Promise<void> | null = null;

/** Idempotent bootstrap so the panel works on a fresh database without any migration step. */
export function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(`
        create table if not exists wn_admins (id serial primary key, username text not null unique, password_hash text not null, created_at timestamp not null default now());
        create table if not exists wn_settings (key text primary key, value jsonb not null);
        create table if not exists wn_nodes (id text primary key, name text not null, ip text not null default '', uuid text not null, socks_port integer not null unique, enabled boolean not null default true, note text not null default '', created_at timestamp not null default now());
        create table if not exists wn_forwards (id serial primary key, name text not null, node_id text not null, local_port integer not null unique, target_host text not null, target_port integer not null, network text not null default 'tcp', enabled boolean not null default true);
        create table if not exists wn_exits (id text primary key, kind text not null, name text not null, region text not null default '', socks_port integer not null unique, enabled boolean not null default true, created_at timestamp not null default now());
        create table if not exists wn_bridges (id text primary key, name text not null, node_id text not null, uuid text not null, cdn jsonb not null, imported_at timestamp not null default now());
        create table if not exists wn_events (id serial primary key, level text not null default 'info', scope text not null default 'system', message text not null, created_at timestamp not null default now());
        create table if not exists wn_probes (id serial primary key, node_id text not null, ok boolean not null, latency_ms integer, exit_ip text, created_at timestamp not null default now());
        create table if not exists wn_traffic (node_id text primary key, up bigint not null default 0, down bigint not null default 0);
        create table if not exists wn_out_traffic (tag text primary key, up bigint not null default 0, down bigint not null default 0);
        create table if not exists wn_clean_ips (ip text not null, cdn text not null, proto text not null, latency_ms integer, code integer, ok_at timestamp not null default now(), primary key (cdn, proto, ip));
        create table if not exists wn_sessions (id text primary key, admin_id integer not null, ip text not null default '', user_agent text not null default '', created_at timestamp not null default now(), last_seen_at timestamp not null default now(), expires_at timestamp not null);
        alter table wn_admins add column if not exists totp_secret text not null default '';
        alter table wn_admins add column if not exists totp_enabled boolean not null default false;
        alter table wn_nodes add column if not exists traffic_limit_gb integer not null default 0;
        create index if not exists wn_probes_node_idx on wn_probes (node_id, id desc);
        create index if not exists wn_events_created_idx on wn_events (created_at);
        create index if not exists wn_probes_created_idx on wn_probes (created_at);
        create index if not exists wn_clean_ips_lookup_idx on wn_clean_ips (cdn, proto, latency_ms);
        create index if not exists wn_sessions_admin_idx on wn_sessions (admin_id);
      `);
      await migrateLegacyBridge();
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/** Forget the cached bootstrap promise (after restoring a database backup). */
export function invalidateSchemaCache(): void {
  ready = null;
}

/**
 * بریج قدیمی (تک‌بریجی) را یک بار به جدول wn_bridges منتقل می‌کند.
 * بعد از انتقال، cfg.bridge همچنان نگه داشته می‌شود تا با نسخه‌های قبلی سازگار باشد.
 */
async function migrateLegacyBridge() {
  const cnt = await pool.query("select count(*)::int as n from wn_bridges");
  if (cnt.rows[0].n > 0) return;
  const r = await db.select().from(settings).where(eq(settings.key, "config")).limit(1);
  const cfg = normalizeConfig(r[0]?.value);
  if (cfg.role !== "kharej" || !cfg.bridge) return;
  await db.insert(bridges).values({
    id: cfg.bridge.nodeId.slice(0, 8) || randomUUID().slice(0, 8),
    name: cfg.bridge.name,
    nodeId: cfg.bridge.nodeId,
    uuid: cfg.bridge.uuid,
    cdn: { providers: cfg.cdn.providers, protocols: cfg.cdn.protocols, fingerprint: cfg.cdn.fingerprint, xhttpMode: cfg.cdn.xhttpMode },
  });
}

export async function getConfig(): Promise<Config> {
  await ensureSchema();
  const r = await db.select().from(settings).where(eq(settings.key, "config")).limit(1);
  return normalizeConfig(r[0]?.value);
}

export async function saveConfig(cfg: Config) {
  await ensureSchema();
  await db
    .insert(settings)
    .values({ key: "config", value: cfg })
    .onConflictDoUpdate({ target: settings.key, set: { value: cfg } });
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  await ensureSchema();
  const r = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return (r[0]?.value as T) ?? fallback;
}

export async function setSetting(key: string, value: unknown) {
  await ensureSchema();
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** حذف کامل یک کلید از تنظیمات (به‌جای خالی‌گذاشتن مقدار). */
export async function deleteSetting(key: string) {
  await ensureSchema();
  await db.delete(settings).where(eq(settings.key, key));
}

export async function listNodes(): Promise<NodeRow[]> {
  await ensureSchema();
  const r = await db.select().from(nodes).orderBy(asc(nodes.createdAt));
  return r.map((n) => ({
    id: n.id,
    name: n.name,
    ip: n.ip,
    uuid: n.uuid,
    socksPort: n.socksPort,
    enabled: n.enabled,
    note: n.note,
    trafficLimitGb: n.trafficLimitGb,
  }));
}

export async function nextSocksPort(): Promise<number> {
  const all = await listNodes();
  const used = new Set(all.map((n) => n.socksPort));
  let p = NODE_SOCKS_BASE;
  while (used.has(p)) p++;
  return p;
}

export function newNodeId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

export async function listForwards(): Promise<ForwardRow[]> {
  await ensureSchema();
  const r = await db.select().from(forwards).orderBy(asc(forwards.id));
  return r.map((f) => ({ ...f }));
}

export async function addEvent(level: "info" | "warn" | "error" | "ok", scope: string, message: string, opts?: { telegram?: boolean }) {
  try {
    await ensureSchema();
    await db.insert(events).values({ level, scope, message });
  } catch {
    /* never let logging break a request */
  }
  // ارسال به تلگرام؛ import پویا برای جلوگیری از وابستگی حلقه‌ای
  if (opts?.telegram !== false) {
    void import("./telegram")
      .then((m) => m.forwardToTelegram(level, scope, message))
      .catch(() => {});
  }
}

export async function recentEvents(limit = 50) {
  await ensureSchema();
  return db.select().from(events).orderBy(desc(events.id)).limit(limit);
}

export async function clearEvents() {
  await ensureSchema();
  await db.delete(events);
  await db.delete(probes);
}

export async function saveProbe(nodeId: string, ok: boolean, latencyMs: number | null, exitIp: string | null) {
  await ensureSchema();
  await pool.query(
    `insert into wn_probes (node_id, ok, latency_ms, exit_ip)
     select $1::text, $2::boolean, $3::integer, $4::text
     where exists (select 1 from wn_nodes where id = $1::text)`,
    [nodeId, ok, latencyMs, exitIp],
  );
  await pool.query("delete from wn_probes where created_at < now() - interval '24 hours'");
}

export async function recentProbes(nodeId: string, limit = 40) {
  await ensureSchema();
  const r = await db.select().from(probes).where(eq(probes.nodeId, nodeId)).orderBy(desc(probes.id)).limit(limit);
  return r.reverse();
}

export async function addTraffic(nodeId: string, up: number, down: number) {
  await ensureSchema();
  await pool.query(
    `insert into wn_traffic (node_id, up, down)
     select $1::text, $2::bigint, $3::bigint
     where exists (select 1 from wn_nodes where id = $1::text)
     on conflict (node_id) do update
     set up = wn_traffic.up + excluded.up,
         down = wn_traffic.down + excluded.down`,
    [nodeId, up, down],
  );
}

export async function trafficTotals(): Promise<Record<string, { up: number; down: number }>> {
  await ensureSchema();
  const r = await db.select().from(traffic);
  return Object.fromEntries(r.map((t) => [t.nodeId, { up: t.up, down: t.down }]));
}

/** افزودن دسته‌ای مصرف اوتباندها؛ statsquery هر چند ثانیه یک بار مقادیر reset را می‌دهد. */
export async function addOutTrafficBatch(items: { tag: string; up: number; down: number }[]): Promise<void> {
  if (!items.length) return;
  await ensureSchema();
  const tags = items.map((x) => x.tag);
  const up = items.map((x) => Math.max(0, Math.round(x.up)));
  const down = items.map((x) => Math.max(0, Math.round(x.down)));
  await pool.query(
    `insert into wn_out_traffic (tag, up, down)
     select * from unnest($1::text[], $2::bigint[], $3::bigint[])
     on conflict (tag) do update
     set up = wn_out_traffic.up + excluded.up,
         down = wn_out_traffic.down + excluded.down`,
    [tags, up, down],
  );
}

export async function outTrafficTotals(): Promise<Record<string, { up: number; down: number }>> {
  await ensureSchema();
  const r = await pool.query<{ tag: string; up: string | number; down: string | number }>("select tag, up, down from wn_out_traffic");
  return Object.fromEntries(r.rows.map((x) => [x.tag, { up: Number(x.up) || 0, down: Number(x.down) || 0 }]));
}

// ───── بریج‌ها (چندبریجی) ─────

export interface BridgeCdn {
  providers: Config["cdn"]["providers"];
  protocols: Config["cdn"]["protocols"];
  fingerprint: string;
  xhttpMode: string;
}

export interface BridgeRow {
  id: string;
  name: string;
  nodeId: string;
  uuid: string;
  cdn: BridgeCdn;
  importedAt: string;
}

export async function listBridges(): Promise<BridgeRow[]> {
  await ensureSchema();
  const r = await db.select().from(bridges).orderBy(asc(bridges.importedAt));
  return r.map((b) => ({
    id: b.id,
    name: b.name,
    nodeId: b.nodeId,
    uuid: b.uuid,
    cdn: b.cdn as BridgeCdn,
    importedAt: b.importedAt.toISOString(),
  }));
}

export async function getBridge(id: string): Promise<BridgeRow | null> {
  return (await listBridges()).find((b) => b.id === id) ?? null;
}

export async function insertBridge(b: Omit<BridgeRow, "importedAt"> & { importedAt?: string }) {
  await ensureSchema();
  await db.insert(bridges).values({
    id: b.id,
    name: b.name,
    nodeId: b.nodeId,
    uuid: b.uuid,
    cdn: b.cdn,
    importedAt: b.importedAt ? new Date(b.importedAt) : new Date(),
  });
}

/** ذخیره‌ی تنظیمات CDN و پروتکل یک بریج؛ فقط ستون cdn همان ردیف تغییر می‌کند. */
export async function updateBridgeCdn(id: string, cdn: BridgeCdn) {
  await ensureSchema();
  await db.update(bridges).set({ cdn }).where(eq(bridges.id, id));
}

export async function deleteBridgeRow(id: string) {
  await ensureSchema();
  await db.delete(bridges).where(eq(bridges.id, id));
}

export function newBridgeId(): string {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

export async function syncPortalBridges(cfg: Config): Promise<void> {
  await ensureSchema();
  const list = await listNodes();
  const cdn: BridgeCdn = {
    providers: cfg.cdn.providers,
    protocols: cfg.cdn.protocols,
    fingerprint: cfg.cdn.fingerprint,
    xhttpMode: cfg.cdn.xhttpMode,
  };
  const alive = new Set(list.map((n) => n.id));
  for (const n of list) {
    await db
      .insert(bridges)
      .values({ id: n.id, name: n.name, nodeId: n.id, uuid: n.uuid, cdn })
      .onConflictDoUpdate({ target: bridges.id, set: { name: n.name, uuid: n.uuid, cdn } });
  }
  for (const b of await listBridges()) {
    if (!alive.has(b.nodeId)) await deleteBridgeRow(b.id);
  }
}

/**
 * پاک‌سازی کامل داده‌های وابسته به لوکیشن‌ها هنگام حذف از پنل:
 * بریج متناظر در پورتال، سابقه‌ی تست، شمارنده‌ی ترافیک، کلید مانیتور بریج، آی‌پی تمیز و سوئیچ خودکار.
 */
export async function purgeNodes(ids: string[]): Promise<void> {
  await ensureSchema();
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return;
  await pool.query("delete from wn_probes where node_id = any($1::text[])", [list]);
  await pool.query("delete from wn_traffic where node_id = any($1::text[])", [list]);
  await pool.query("delete from wn_bridges where id = any($1::text[]) or node_id = any($1::text[])", [list]);
  for (const id of list) {
    await deleteSetting(`bmon:${id}`);
    await deleteSetting(`cip:${id}`);
    await deleteSetting(`cipauto:${id}`);
    await deleteSetting(`cipstate:${id}`);
    await deleteSetting(`cipconf:${id}`);
    await deleteSetting(`cipinfo:${id}`);
    await deleteSetting(`cipblack:${id}`);
    await deleteSetting(`ciplock:${id}`);
    await deleteSetting(`ciplast:${id}`);
    await deleteSetting(`cdnconf:${id}`);
    await deleteSetting(`protoconf:${id}`);
  }
}
