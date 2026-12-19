import { Buffer } from "node:buffer";
import {
  CDNS,
  CDN_LABEL,
  PROTOS,
  PROTO_LABEL,
  STATS_API_PORT,
  type Cdn,
  type Config,
  type DomainSet,
  type ForwardRow,
  type NodeRow,
  type Proto,
} from "./types";
import {
  ACTIVE_OUT_TAG,
  WARP_MASQUE_TAG,
  BRIDGE_SOCKS_PORT,
  BRIDGE_SOCKS_TAG,
  DEFAULT_OUT_TAG,
  exitOutTag,
  outTagOf,
  type BridgeExtras,
} from "./routing";

type J = Record<string, unknown>;

/** ثابت‌های probe بالانسر؛ عمداً اینجا تعریف شده‌اند تا xray.ts به balancer.ts (و در نتیجه db) وابسته نباشد. */
const BAL_PROBE_URL = "https://www.gstatic.com/generate_204";
const BAL_PROBE_INTERVAL = "15s";
/** پیشوند ثابتِ outboundهای خروجی برای observatory تا این بخش از کانفیگ هرگز تغییر نکند. */
const OBS_PREFIX = ["exit"];

/** بریج در حالت کار با xray: هر بریج شناسه، CDN و پروتکل‌های خودش را دارد. */
export interface BridgeView {
  id: string;
  name: string;
  uuid: string;
  cdn: {
    providers: Config["cdn"]["providers"];
    protocols: Config["cdn"]["protocols"];
    fingerprint: string;
    xhttpMode: string;
  };
  /** آی‌پی تمیز فعال هر CDN (برای هر سه پروتکل همان CDN)؛ خالی = address/domain. */
  cleanIps?: Partial<Record<Cdn, string>>;
  /** سقف ترافیک لوکیشن پر شده است؛ مسیرهای ریورس این بریج باید از کانفیگ حذف و اتصال قطع شود. */
  quotaBlocked?: boolean;
}

/** تعریف بالانسر برای بخش routing.balancers در Xray. */
export interface XrayBalancerDef {
  tag: string;
  selector: string[];
  fallbackTag?: string;
  strategy: { type: string; settings?: J };
}

/** extra کامل برای بریج: خروجی‌ها، قوانین، بالانسرها و observatory. */
export type BridgeExtrasX = BridgeExtras & {
  balancers?: XrayBalancerDef[];
  observe?: Record<string, unknown>;
};

export const portalTag = (nodeId: string) => `portal-${nodeId}`;
export const connectAddress = (d: DomainSet) => d.address || d.domain;
export const hostOf = (d: DomainSet) => d.host || d.domain;
export const sniOf = (d: DomainSet) => d.sni || d.domain;

const NET: Record<Proto, { network: string; key: string }> = {
  ws: { network: "ws", key: "wsSettings" },
  httpupgrade: { network: "httpupgrade", key: "httpupgradeSettings" },
  xhttp: { network: "xhttp", key: "xhttpSettings" },
};
const alpnOf = (p: Proto) => (p === "xhttp" ? ["h2", "http/1.1"] : ["http/1.1"]);

const PRIVATE_NETS = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "100.64.0.0/10",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
];

const blackhole: J = { tag: "block", protocol: "blackhole", settings: {} };

function base(): J {
  return {
    log: { loglevel: "warning" },
    stats: {},
    api: { tag: "api", services: ["StatsService"] },
    policy: {
      levels: { "0": { statsUserUplink: true, statsUserDownlink: true } },
      system: {
        statsInboundUplink: true,
        statsInboundDownlink: true,
        statsOutboundUplink: true,
        statsOutboundDownlink: true,
      },
    },
  };
}

const apiInbound: J = {
  tag: "api",
  listen: "127.0.0.1",
  port: STATS_API_PORT,
  protocol: "dokodemo-door",
  settings: { address: "127.0.0.1" },
};
const apiRule: J = { type: "field", inboundTag: ["api"], outboundTag: "api" };

const bridgeSocksInbound: J = {
  tag: BRIDGE_SOCKS_TAG,
  listen: "127.0.0.1",
  port: BRIDGE_SOCKS_PORT,
  protocol: "socks",
  settings: { auth: "noauth", udp: true, ip: "127.0.0.1" },
};

function transport(cdn: BridgeView["cdn"], proto: Proto, host?: string): J {
  const s: J = { path: cdn.protocols[proto].path };
  if (host) s.host = host;
  if (proto === "xhttp") s.mode = cdn.xhttpMode;
  return s;
}

export function tlsPaths(cfg: Config, dir: string) {
  return cfg.cdn.tls.mode === "custom"
    ? { cert: cfg.cdn.tls.certPath, key: cfg.cdn.tls.keyPath }
    : { cert: `${dir}/tls/cert.pem`, key: `${dir}/tls/key.pem` };
}

export function activeProtos(cfg: Config): Proto[] {
  return PROTOS.filter((p) => cfg.cdn.protocols[p].enabled);
}

export function activeProviders(cfg: Config): Cdn[] {
  return CDNS.filter((c) => cfg.cdn.providers[c].enabled && connectAddress(cfg.cdn.providers[c]));
}

/** مسیرهای فعال یک بریج (CDN × پروتکل) */
export function bridgeProviders(cdn: BridgeView["cdn"]): Cdn[] {
  return CDNS.filter((c) => cdn.providers[c].enabled && connectAddress(cdn.providers[c]));
}
export function bridgeProtos(cdn: BridgeView["cdn"]): Proto[] {
  return PROTOS.filter((p) => cdn.protocols[p].enabled);
}

/** Every public port the tunnel needs to listen on (Iran master). */
export function tunnelPorts(cfg: Config): { proto: Proto; port: number }[] {
  return activeProtos(cfg).map((proto) => ({ proto, port: cfg.cdn.protocols[proto].port }));
}

/**
 * Model B:
 *  - Iran (portal): users live in the panel on Iran. For every foreign node a local SOCKS
 *    inbound (127.0.0.1:socksPort) is created; the user's panel just adds a SOCKS outbound
 *    pointing at it. That traffic goes out through the reverse tunnel of that node.
 *  - Foreign (bridge): dials the portal through every enabled CDN/protocol path of EVERY bridge
 *    and exits to the internet (directly, or through Psiphon/Tor/balancers based on Routing rules).
 */
export function buildXrayConfig(
  cfg: Config,
  nodes: NodeRow[],
  fwds: ForwardRow[],
  dir: string,
  extra?: BridgeExtrasX,
  bridgeList?: BridgeView[],
): J {
  if (cfg.role === "kharej") {
    return buildBridge(cfg, extra ?? { exits: [], routing: [], activeSocksPort: null }, bridgeList ?? []);
  }

  const active = nodes.filter((n) => n.enabled);
  const { cert, key } = tlsPaths(cfg, dir);
  // مهم: کلاینت‌های VLESS برای همه‌ی لوکیشن‌ها (فعال و غیرفعال) ثابت در اینباند تانل می‌مانند.
  // با این کار فعال/غیرفعال‌کردن یک لوکیشن، اینباند تانل یا کاربرانش را دست نمی‌زند
  // (اتصال ریورس بریج قطع نمی‌شود) و کنترل فعال‌بودن هر لوکیشن فقط با وجود اینباند loc-<id>
  // و قانون Routing آن انجام می‌شود.
  const clients = nodes.map((n) => ({ id: n.uuid, email: n.id, reverse: { tag: portalTag(n.id) } }));
  const inbounds: J[] = [apiInbound];
  const rules: J[] = [apiRule];

  if (nodes.length) {
    for (const proto of activeProtos(cfg)) {
      inbounds.push({
        tag: `tunnel-${proto}`,
        listen: "0.0.0.0",
        port: cfg.cdn.protocols[proto].port,
        protocol: "vless",
        settings: { clients, decryption: "none" },
        streamSettings: {
          network: NET[proto].network,
          security: "tls",
          tlsSettings: { alpn: alpnOf(proto), certificates: [{ certificateFile: cert, keyFile: key }] },
          [NET[proto].key]: transport(cfg.cdn, proto),
        },
      });
    }
  }

  for (const n of active) {
    inbounds.push({
      tag: `loc-${n.id}`,
      listen: "127.0.0.1",
      port: n.socksPort,
      protocol: "socks",
      settings: { auth: "noauth", udp: true, ip: "127.0.0.1" },
    });
    rules.push({ type: "field", inboundTag: [`loc-${n.id}`], outboundTag: portalTag(n.id) });
  }

  for (const f of fwds) {
    const n = active.find((x) => x.id === f.nodeId);
    if (!f.enabled || !n) continue;
    inbounds.push({
      tag: `fwd-${f.id}`,
      listen: "0.0.0.0",
      port: f.localPort,
      protocol: "dokodemo-door",
      settings: { address: f.targetHost, port: f.targetPort, network: f.network },
    });
    rules.push({ type: "field", inboundTag: [`fwd-${f.id}`], outboundTag: portalTag(n.id) });
  }

  return {
    ...base(),
    inbounds,
    outbounds: [blackhole],
    routing: { domainStrategy: "AsIs", rules },
  };
}

/** تگ ریورس یکتا برای هر بریج، CDN و پروتکل. */
export function bridgeTag(bridgeId: string, cdn: Cdn, proto: Proto) {
  return `bridge-${bridgeId}-${cdn}-${proto}`;
}

/** اوتباند VLESS با reverse (برای ریورس بریج به پورتال). */
function reverseOutbound(b: BridgeView, cdn: Cdn, proto: Proto, revTag: string, outTag: string): J {
  const d = b.cdn.providers[cdn];
  const clean = (b.cleanIps?.[cdn] ?? "").trim();
  return {
    tag: outTag,
    protocol: "vless",
    settings: {
      address: clean || connectAddress(d),
      port: b.cdn.protocols[proto].port,
      id: b.uuid,
      encryption: "none",
      reverse: { tag: revTag },
    },
    streamSettings: {
      network: NET[proto].network,
      security: "tls",
      tlsSettings: { serverName: sniOf(d), fingerprint: b.cdn.fingerprint, alpn: alpnOf(proto) },
      [NET[proto].key]: transport(b.cdn, proto, hostOf(d)),
    },
  };
}

/** اینباندهای ریورس همه‌ی بریج‌ها (تگ‌ها یکتا هستند). */
export function bridgeReverseTags(bridgeList: BridgeView[]): string[] {
  const out: string[] = [];
  for (const b of bridgeList) {
    if (b.quotaBlocked) continue;
    for (const cdn of bridgeProviders(b.cdn)) for (const proto of bridgeProtos(b.cdn)) out.push(bridgeTag(b.id, cdn, proto));
  }
  return out;
}

/**
 * تنظیمات استراتژی هر بالانسر.
 * leastLoad در Xray بر پایه‌ی نتایج observatory (RTT) انتخاب می‌کند؛ expected=1 یعنی همیشه بهترین عضو.
 */
function withStrategySettings(b: XrayBalancerDef): XrayBalancerDef {
  if (b.strategy.type === "leastLoad") {
    return { ...b, strategy: { type: "leastLoad", settings: { expected: 1, maxRTT: "3s", tolerance: 0.01 } } };
  }
  return b;
}

/**
 * observatory داخلی برای Least ping و Least load.
 * ساختار آن ثابت است (پیشوند outboundهای خروجی) تا ساخت/حذف بالانسر یا خروجی،
 * این بخش از کانفیگ را عوض نکند و اعمال زنده به ری‌استارت نیاز پیدا نکند.
 */
function observatoryOf(_bals: XrayBalancerDef[]): J {
  return {
    observatory: {
      subjectSelector: [...OBS_PREFIX],
      probeUrl: BAL_PROBE_URL,
      probeInterval: BAL_PROBE_INTERVAL,
      enableConcurrency: true,
    },
    burstObservatory: {
      subjectSelector: [...OBS_PREFIX],
      pingConfig: { destination: BAL_PROBE_URL, interval: BAL_PROBE_INTERVAL, sampling: 3, timeout: "5s" },
    },
  };
}

function buildBridge(_cfg: Config, extra: BridgeExtrasX, bridgeList: BridgeView[]): J {
  const outbounds: J[] = [blackhole];
  const bridgeTags: string[] = [];
  for (const b of bridgeList) {
    if (b.quotaBlocked) continue;
    for (const cdn of bridgeProviders(b.cdn)) {
      for (const proto of bridgeProtos(b.cdn)) {
        const tag = bridgeTag(b.id, cdn, proto);
        bridgeTags.push(tag);
        outbounds.push(reverseOutbound(b, cdn, proto, tag, `out-${b.id}-${cdn}-${proto}`));
      }
    }
  }
  // خروجی مستقیم همین سرور
  outbounds.push({ tag: DEFAULT_OUT_TAG, protocol: "freedom", settings: { finalRules: [{ action: "allow" }] } });
  // خروجی‌های SOCKS (سایفون و Tor) که روی همین سرور اجرا می‌شوند
  // توجه: همه‌ی خروجی‌ها (حتی غیرفعال) در کانفیگ می‌مانند تا observatory پایدار بماند.
  for (const e of extra.exits) {
    outbounds.push({
      tag: exitOutTag(e.id),
      protocol: "socks",
      settings: { servers: [{ address: "127.0.0.1", port: e.socksPort }] },
    });
  }
  // خروجی WARP over MASQUE (اگر از پنل اضافه شده باشد)
  if (extra.warpMasque) outbounds.push(extra.warpMasque as J);
  // خروجی فعال مانیتور؛ اگر هیچ خروجی سالمی نباشد ترافیک بسته می‌شود
  outbounds.push(
    extra.activeSocksPort
      ? {
          tag: ACTIVE_OUT_TAG,
          protocol: "socks",
          settings: { servers: [{ address: "127.0.0.1", port: extra.activeSocksPort }] },
        }
      : { tag: ACTIVE_OUT_TAG, protocol: "blackhole", settings: {} },
  );

  const balancers = (extra.balancers ?? []).map(withStrategySettings);
  const balTags = new Set(balancers.map((b) => b.tag));
  const inTags = [...bridgeTags, BRIDGE_SOCKS_TAG];
  // خروجی‌های مجاز برای routing: فقط خروجی‌های فعال (enabled=true) به‌علاوه‌ی بالانسرها
  const validOut = new Set<string>([
    DEFAULT_OUT_TAG,
    ACTIVE_OUT_TAG,
    ...extra.exits.filter((e) => e.enabled !== false).map((e) => exitOutTag(e.id)),
    ...balTags,
    ...(extra.warpMasque ? [WARP_MASQUE_TAG] : []),
  ]);

  const rules: J[] = [
    apiRule,
    // Never let tunnel users reach the foreign server's own services.
    { type: "field", inboundTag: inTags, ip: PRIVATE_NETS, outboundTag: "block" },
  ];
  for (const r of extra.routing) {
    if (r.enabled === false) continue;
    const ins = r.inbound.length ? r.inbound.filter((t) => inTags.includes(t)) : inTags;
    const out = outTagOf(r.outbound);
    if (!ins.length || !out || !validOut.has(out)) continue;
    const rule: J = { type: "field", inboundTag: ins };
    const list = (s: string) => s.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (r.sourceIP?.trim()) rule.source = list(r.sourceIP);
    if (r.sourcePort?.trim()) rule.sourcePort = r.sourcePort.trim();
    if (r.vlessRoute?.trim()) rule.vlessRoute = r.vlessRoute.trim();
    if (r.network?.trim()) rule.network = r.network.trim();
    if (r.protocol?.trim()) rule.protocol = list(r.protocol);
    if (r.attrs?.trim()) {
      const attrs: Record<string, string> = {};
      for (const p of r.attrs.split(/[\n,]+/)) {
        const i = p.indexOf("=");
        if (i > 0) attrs[p.slice(0, i).trim()] = p.slice(i + 1).trim();
      }
      if (Object.keys(attrs).length) rule.attrs = attrs;
    }
    if (r.ip?.trim()) rule.ip = list(r.ip);
    if (r.domain?.trim()) rule.domain = list(r.domain);
    if (r.user?.trim()) rule.user = list(r.user);
    if (r.port?.trim()) rule.port = r.port.trim();
    if (balTags.has(out)) rule.balancerTag = out;
    else rule.outboundTag = out;
    rules.push(rule);
  }
  // قانون پیش‌فرض: هر ترافیکی که با هیچ قانونی نخورد، از خروجی مستقیم می‌رود.
  rules.push({ type: "field", inboundTag: inTags, outboundTag: DEFAULT_OUT_TAG });

  const routing: J = { domainStrategy: "AsIs", rules };
  if (balancers.length) routing.balancers = balancers;

  // extra.observe هم همین ساختار ثابت را از balancer.ts می‌آید.
  const mergedObs: J = { ...observatoryOf(balancers), ...(extra.observe ?? {}) };

  return {
    ...base(),
    ...mergedObs,
    inbounds: [apiInbound, bridgeSocksInbound],
    outbounds,
    routing,
  };
}

/** گروه‌های ورودی Routing: هر بریج یک گروه با همه‌ی تگ‌های ریورسش. */
export function bridgeInboundGroups(bridgeList: BridgeView[]): { key: string; label: string; tags: string[] }[] {
  return bridgeList.map((b) => {
    const tags: string[] = [];
    if (b.quotaBlocked) return { key: b.id, label: `بریج · ${b.name}`, tags };
    for (const cdn of bridgeProviders(b.cdn)) for (const proto of bridgeProtos(b.cdn)) tags.push(bridgeTag(b.id, cdn, proto));
    return { key: b.id, label: `بریج · ${b.name}`, tags };
  });
}

/** برچسب کامل یک تگ ورودی برای نمایش (CDN · پروتکل). */
export function bridgeTagLabel(cdn: Cdn, proto: Proto) {
  return `${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]}`;
}

// ───── Pairing bundle: created on the master for one node, pasted on that foreign server ─────

/**
 * Bundle نسخه‌ی ۴ (بدون گزارش) یا ۵ (با آدرس گزارش به پورتال).
 * توکن گزارش همان uuid نود است که داخل Bundle هست.
 */
export function makeNodeBundle(cfg: Config, node: NodeRow, reportUrl?: string): string {
  const data: J = {
    v: reportUrl ? 5 : 4,
    node: { id: node.id, name: node.name, uuid: node.uuid },
    cdn: {
      providers: cfg.cdn.providers,
      protocols: cfg.cdn.protocols,
      fingerprint: cfg.cdn.fingerprint,
      xhttpMode: cfg.cdn.xhttpMode,
    },
  };
  if (reportUrl) data.report = { url: reportUrl };
  return "WNT2." + Buffer.from(JSON.stringify(data)).toString("base64url");
}

export interface ParsedBundle {
  node: { id: string; name: string; uuid: string };
  cdn: Pick<Config["cdn"], "providers" | "protocols" | "fingerprint" | "xhttpMode">;
  report: { url: string } | null;
}

export function parseBundle(s: string): ParsedBundle | null {
  try {
    const t = s.trim();
    if (!t.startsWith("WNT2.")) return null;
    const j = JSON.parse(Buffer.from(t.slice(5), "base64url").toString("utf8"));
    if ((j?.v !== 4 && j?.v !== 5) || !j.node?.uuid || !j.cdn?.providers || !j.cdn?.protocols) return null;
    const url = typeof j.report?.url === "string" ? j.report.url : "";
    return {
      node: { id: String(j.node.id), name: String(j.node.name ?? "Exit"), uuid: String(j.node.uuid) },
      cdn: j.cdn,
      report: url.startsWith("https://") ? { url } : null,
    };
  } catch {
    return null;
  }
}

/** Snippet قدیمی SOCKS (برای سازگاری با nodeBundleAction). */
export function panelOutboundSnippet(node: NodeRow) {
  return JSON.stringify(
    {
      tag: `exit-${node.name.replace(/[^a-zA-Z0-9_-]/g, "") || node.id}`,
      protocol: "socks",
      settings: { servers: [{ address: "127.0.0.1", port: node.socksPort }] },
    },
    null,
    2,
  );
}
