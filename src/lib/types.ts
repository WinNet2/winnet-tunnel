export const CDNS = ["cloudflare", "arvan"] as const;
export type Cdn = (typeof CDNS)[number];

export const PROTOS = ["ws", "httpupgrade", "xhttp"] as const;
export type Proto = (typeof PROTOS)[number];

export const CDN_LABEL: Record<Cdn, string> = { cloudflare: "Cloudflare", arvan: "ArvanCloud" };
export const PROTO_LABEL: Record<Proto, string> = {
  ws: "VLESS · WebSocket · TLS",
  httpupgrade: "VLESS · HTTPUpgrade · TLS",
  xhttp: "VLESS · XHTTP · TLS",
};

/** Ports both Cloudflare and ArvanCloud proxy over HTTPS. */
export const CDN_PORTS = [443, 2053, 2083, 2087, 2096, 8443];

export const FINGERPRINTS = ["chrome", "firefox", "safari", "edge", "ios", "android", "randomized"] as const;
export const XHTTP_MODES = ["auto", "packet-up", "stream-up", "stream-one"] as const;

export interface DomainSet {
  enabled: boolean;
  /** Domain behind the CDN (orange cloud / proxied). */
  domain: string;
  /** Clean CDN IP or domain the bridge connects to. Empty = connect to `domain`. */
  address: string;
  /** Host header. Empty = domain. */
  host: string;
  /** TLS server name. Empty = domain. */
  sni: string;
}

export interface ProtoSet {
  enabled: boolean;
  port: number;
  path: string;
}

export interface Config {
  role: "iran" | "kharej";
  serverName: string;
  cdn: {
    providers: Record<Cdn, DomainSet>;
    protocols: Record<Proto, ProtoSet>;
    fingerprint: string;
    xhttpMode: string;
    tls: { mode: "self" | "custom"; certPath: string; keyPath: string };
  };
  /** Foreign side only: the identity received from the master's bundle. */
  bridge: { nodeId: string; name: string; uuid: string; importedAt: string } | null;
}

export const emptyDomain = (enabled: boolean): DomainSet => ({ enabled, domain: "", address: "", host: "", sni: "" });

export function randomPath(): string {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
  return "/" + s;
}

export function defaultConfig(): Config {
  return {
    role: "iran",
    serverName: "",
    cdn: {
      providers: { cloudflare: emptyDomain(true), arvan: emptyDomain(false) },
      protocols: {
        ws: { enabled: true, port: 2087, path: randomPath() },
        httpupgrade: { enabled: false, port: 2083, path: randomPath() },
        xhttp: { enabled: false, port: 2053, path: randomPath() },
      },
      fingerprint: "chrome",
      xhttpMode: "auto",
      tls: { mode: "self", certPath: "", keyPath: "" },
    },
    bridge: null,
  };
}

/** Merge a stored (possibly older/partial) config with defaults. */
export function normalizeConfig(raw: unknown): Config {
  const d = defaultConfig();
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Config>;
  const out: Config = {
    ...d,
    ...r,
    cdn: {
      ...d.cdn,
      ...(r.cdn ?? {}),
      providers: { ...d.cdn.providers, ...(r.cdn?.providers ?? {}) },
      protocols: { ...d.cdn.protocols, ...(r.cdn?.protocols ?? {}) },
      tls: { ...d.cdn.tls, ...(r.cdn?.tls ?? {}) },
    },
    bridge: r.bridge ?? null,
  };
  for (const c of CDNS) out.cdn.providers[c] = { ...d.cdn.providers[c], ...out.cdn.providers[c] };
  for (const p of PROTOS) out.cdn.protocols[p] = { ...d.cdn.protocols[p], ...out.cdn.protocols[p] };
  return out;
}

export interface NodeRow {
  id: string;
  name: string;
  ip: string;
  uuid: string;
  socksPort: number;
  enabled: boolean;
  note: string;
  /** 0 = unlimited; otherwise traffic cap in GB (uplink + downlink). */
  trafficLimitGb: number;
}

export interface ForwardRow {
  id: number;
  name: string;
  nodeId: string;
  localPort: number;
  targetHost: string;
  targetPort: number;
  network: string;
  enabled: boolean;
}

export const validPort = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 65535;
export const isIPv4 = (s: string) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split(".").every((x) => Number(x) <= 255);
export const isDomain = (s: string) => /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(s);
export const isHostLike = (s: string) => isIPv4(s) || isDomain(s) || /^[0-9a-f:]+$/i.test(s);

export const STATS_API_PORT = 10085;
export const NODE_SOCKS_BASE = 10810;

/** آی‌پی تمیز انتخاب‌شده‌ی بریج برای هر (CDN، پروتکل). */
export type CleanIpMap = Partial<Record<Cdn, Partial<Record<Proto, string>>>>;

/** نرمال‌سازی CleanIpMap از دیتابیس (حذف کلیدهای ناشناس و رشته‌های خالی). */
export function normalizeCleanIpMap(raw: unknown): CleanIpMap {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: CleanIpMap = {};
  for (const c of CDNS) {
    const sub = o[c];
    if (!sub || typeof sub !== "object") continue;
    const m: Partial<Record<Proto, string>> = {};
    for (const p of PROTOS) {
      const v = (sub as Record<string, unknown>)[p];
      if (typeof v === "string" && v.trim()) m[p] = v.trim();
    }
    if (Object.keys(m).length) out[c] = m;
  }
  return out;
}

/** خواندن آی‌پی تمیز یک (CDN، پروتکل) از روی CleanIpMap؛ نبود = رشته‌ی خالی. */
export function cleanIpOf(m: CleanIpMap | null | undefined, c: Cdn, p: Proto): string {
  return m?.[c]?.[p] ?? "";
}
