import { bridgeConnections, getLive, getStates, type LiveView, type NodeState } from "./monitor";
import { getProtoStates } from "./protomon";
import { getSysSeries, getSysSnapshot, type SysSeries, type SysSnapshot } from "./sysmetrics";
import { getConfig, listBridges, listNodes, recentEvents, recentProbes, trafficTotals } from "./store";
import { serviceInfo } from "./system";
import { activeProtos, bridgeProtos } from "./xray";
import { PROTOS, type Config, type NodeRow, type Proto } from "./types";

export type { LiveView, SysSnapshot, SysSeries };

export interface DashNode {
  node: NodeRow;
  state: NodeState | null;
  history: { ok: boolean; ms: number | null }[];
  traffic: { up: number; down: number };
  live: LiveView | null;
}

export interface DashBridge {
  id: string;
  name: string;
  paths: number;
  live: LiveView | null;
  connections: number;
}

export interface Dashboard {
  role: Config["role"];
  live: boolean;
  service: { active: boolean; version: string; uptime: string; uptimeSec: number | null };
  nodes: DashNode[];
  events: { id: number; level: string; scope: string; message: string; at: string }[];
  bridges: DashBridge[];
  /** برای سازگاری با نمایش قبلی: تعداد کل اتصال و مسیرها */
  bridge: { name: string; paths: number; connections: number } | null;
  tunnelPorts: { proto: string; port: number; ms: number | null; enabled: boolean }[];
  system: SysSnapshot | null;
  sys: SysSeries;
  liveTraffic: Record<string, LiveView>;
}

export async function loadDashboard(): Promise<Dashboard> {
  const [cfg, nodes, info, ev, tr, bridges] = await Promise.all([
    getConfig(),
    listNodes(),
    serviceInfo(),
    recentEvents(5),
    trafficTotals(),
    listBridges(),
  ]);
  const states = getStates();
  const live = getLive(60);
  const protoStates = getProtoStates();

  const dn: DashNode[] = [];
  for (const node of nodes) {
    const h = await recentProbes(node.id, 30);
    dn.push({
      node,
      state: states[node.id] ?? null,
      history: h.map((p) => ({ ok: p.ok, ms: p.latencyMs })),
      traffic: tr[node.id] ?? { up: 0, down: 0 },
      live: live[`node:${node.id}`] ?? null,
    });
  }

  const conn = cfg.role === "kharej" ? await bridgeConnections() : 0;
  const dbs: DashBridge[] = bridges.map((b) => {
    const paths = (Object.keys(b.cdn.protocols) as (keyof typeof b.cdn.protocols)[]).filter((p) => b.cdn.protocols[p].enabled).length *
      (Object.keys(b.cdn.providers) as (keyof typeof b.cdn.providers)[]).filter((c) => b.cdn.providers[c].enabled).length;
    return { id: b.id, name: b.name, paths, live: live[`bridge:${b.id}`] ?? null, connections: conn };
  });

  const uptimeSec = info.active && info.startedAt ? Math.max(0, Math.floor((Date.now() - info.startedAt) / 1000)) : null;

  // کلیدهای proto:* که همین الان در ترافیک زنده وجود دارند.
  const liveProtoKeys = Object.keys(live)
    .filter((k) => k.startsWith("proto:"))
    .map((k) => k.slice(6) as Proto)
    .filter((p) => (PROTOS as readonly string[]).includes(p));

  // روی پورتال همه‌ی پروتکل‌ها نمایش داده می‌شوند (پروتکل خاموش پینگ «—» و نمودار صفر دارد).
  // روی بریج، لیست را از خودِ ردیف‌های bridges (که cdn.protocols آن دقیقاً همان است که
  // buildFinal برای ساخت out-...-<proto> استفاده می‌کند) به‌اضافه‌ی کلیدهای زنده می‌سازیم،
  // تا اگر cfg.cdn.protocols به هر دلیلی با بریج هم‌خوان نبود، کارت پروتکل درست نمایش داده شود.
  let protoList: Proto[];
  if (cfg.role === "iran") {
    protoList = [...PROTOS];
  } else {
    const seen = new Set<Proto>(liveProtoKeys);
    for (const b of bridges) for (const p of bridgeProtos(b.cdn)) seen.add(p);
    protoList = seen.size ? PROTOS.filter((p) => seen.has(p)) : activeProtos(cfg);
  }

  // پورت هر پروتکل: روی بریج از cdn خود بریج (همان که در out-... استفاده می‌شود)،
  // روی پورتال از cfg.
  const portOf = (p: Proto): number => {
    if (cfg.role === "kharej") {
      for (const b of bridges) {
        const ps = b.cdn.protocols[p];
        if (ps?.enabled) return ps.port;
      }
    }
    return cfg.cdn.protocols[p].port;
  };

  return {
    role: cfg.role,
    live: info.live,
    service: { active: info.active, version: info.version, uptime: info.uptime, uptimeSec },
    nodes: dn,
    events: ev.map((e) => ({ id: e.id, level: e.level, scope: e.scope, message: e.message, at: e.createdAt.toISOString() })),
    bridges: dbs,
    bridge: dbs.length ? { name: dbs[0].name, paths: dbs.reduce((a, x) => a + x.paths, 0), connections: conn } : null,
    tunnelPorts: protoList.map((p) => {
      const enabled = cfg.role === "kharej" ? true : !!cfg.cdn.protocols[p].enabled;
      const st = protoStates.find((x) => x.proto === p);
      return {
        proto: p,
        port: portOf(p),
        enabled,
        ms: enabled && st?.ok === true && st.latencyMs !== null ? st.latencyMs : null,
      };
    }),
    system: getSysSnapshot(),
    sys: getSysSeries(60),
    liveTraffic: live,
  };
}
