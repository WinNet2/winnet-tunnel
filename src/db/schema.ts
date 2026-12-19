import { bigint, boolean, integer, jsonb, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

export const admins = pgTable("wn_admins", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  totpSecret: text("totp_secret").notNull().default(""),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Admin login sessions (cookie holds the signed session id). */
export const sessions = pgTable("wn_sessions", {
  id: text("id").primaryKey(),
  adminId: integer("admin_id").notNull(),
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const settings = pgTable("wn_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

/** A foreign (exit) server as seen from the Iran master. */
export const nodes = pgTable("wn_nodes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ip: text("ip").notNull().default(""),
  uuid: text("uuid").notNull(),
  socksPort: integer("socks_port").notNull().unique(),
  enabled: boolean("enabled").notNull().default(true),
  note: text("note").notNull().default(""),
  /** 0 = unlimited; otherwise traffic cap in GB (uplink + downlink). */
  trafficLimitGb: integer("traffic_limit_gb").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const forwards = pgTable("wn_forwards", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nodeId: text("node_id").notNull(),
  localPort: integer("local_port").notNull().unique(),
  targetHost: text("target_host").notNull(),
  targetPort: integer("target_port").notNull(),
  network: text("network").notNull().default("tcp"),
  enabled: boolean("enabled").notNull().default(true),
});

/** Outbound proxies on the bridge (foreign) server: Psiphon and Tor. */
export const exits = pgTable("wn_exits", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  region: text("region").notNull().default(""),
  socksPort: integer("socks_port").notNull().unique(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Bridges on this foreign server. Each bridge has its own Bundle identity and CDN/protocol settings. */
export const bridges = pgTable("wn_bridges", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  nodeId: text("node_id").notNull(),
  uuid: text("uuid").notNull(),
  /** تنظیمات CDN و پروتکل این بریج (از Bundle) */
  cdn: jsonb("cdn").notNull(),
  importedAt: timestamp("imported_at").notNull().defaultNow(),
});

export const events = pgTable("wn_events", {
  id: serial("id").primaryKey(),
  level: text("level").notNull().default("info"),
  scope: text("scope").notNull().default("system"),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const probes = pgTable("wn_probes", {
  id: serial("id").primaryKey(),
  nodeId: text("node_id").notNull(),
  ok: boolean("ok").notNull(),
  latencyMs: integer("latency_ms"),
  exitIp: text("exit_ip"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const traffic = pgTable("wn_traffic", {
  nodeId: text("node_id").primaryKey(),
  up: bigint("up", { mode: "number" }).notNull().default(0),
  down: bigint("down", { mode: "number" }).notNull().default(0),
});

/** تجمع ترافیک عبوری هر اوتباند (Direct، خروجی‌ها، بالانسرها و WARP) روی بریج. */
export const outTraffic = pgTable("wn_out_traffic", {
  tag: text("tag").primaryKey(),
  up: bigint("up", { mode: "number" }).notNull().default(0),
  down: bigint("down", { mode: "number" }).notNull().default(0),
});

/** آی‌پی‌های تمیز کشف‌شده توسط اسکنر Cloudflare؛ یک ردیف برای هر (cdn, proto, ip). */
export const cleanIps = pgTable(
  "wn_clean_ips",
  {
    ip: text("ip").notNull(),
    cdn: text("cdn").notNull(),
    proto: text("proto").notNull(),
    latencyMs: integer("latency_ms"),
    code: integer("code"),
    okAt: timestamp("ok_at").notNull().defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.cdn, t.proto, t.ip] }),
  }),
);
