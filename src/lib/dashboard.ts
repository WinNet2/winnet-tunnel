import { bridgeConnections, getLive, getStates, getTunnelUse, type LiveView, type NodeState } from "./monitor";
import { getProtoStates } from "./protomon";
import { isPortalRevoked } from "./bridgemon";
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
  revoked: boolean;
}

export interface Dashboard {
  role: Config["role"];
  live: boolean;
  service: { active: boolean; version: string; uptime: string; uptimeSec: number | null };
  nodes: DashNode[];
  events: { id: number; level: string; scope: string; message: string; at: string }[];
  bridges: DashBridge[];
  /** برای سازگاری با نمایش قبلی: تعداد کل اتصال و مسیرها */
  bridge: { name: string; paths: number; connections: number; revoked: boolean } | null;
  tunnelPorts: { proto: string; port: number; ms: number | null; enabled: boolean; inUse: boolean }[];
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
    const revoked = cfg.role === "kharej" && isPortalRevoked(b.id);
    return { id: b.id, name: b.name, paths, live: revoked ? null : live[`bridge:${b.id}`] ?? null, connections: revoked ? 0 : conn, revoked };
  });

  const uptimeSec = info.active && info.startedAt ? Math.max(0, Math.floor((Date.now() - info.startedAt) / 1000)) : null;

  // فقط پروتکل‌های فعال تانل CDN (نه همه‌ی PROTOS یا کلیدهای قدیمی ترافیک).
  let protoList: Proto[];
  if (cfg.role === "iran") {
    protoList = activeProtos(cfg);
  } else {
    const seen = new Set<Proto>();
    for (const b of bridges) for (const p of bridgeProtos(b.cdn)) seen.add(p);
    protoList = PROTOS.filter((p) => seen.has(p));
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
    bridge: dbs.length ? { name: dbs[0].name, paths: dbs.reduce((a, x) => a + x.paths, 0), connections: dbs.some((x) => x.revoked) ? 0 : conn, revoked: dbs.some((x) => x.revoked) } : null,
    tunnelPorts: protoList.map((p) => {
      const st = protoStates
        .filter((x) => x.proto === p)
        .sort((a, b) => (b.checkedAt || 0) - (a.checkedAt || 0))[0];
      const l = live[`proto:${p}`];
      const inUse = cfg.role === "iran" ? getTunnelUse().includes(p) : (l?.cur.up ?? 0) + (l?.cur.down ?? 0) > 0;
      return {
        proto: p,
        port: portOf(p),
        enabled: true,
        inUse,
        ms: st?.ok === true && st.latencyMs !== null ? st.latencyMs : null,
      };
    }),
    system: getSysSnapshot(),
    sys: getSysSeries(60),
    liveTraffic: live,
  };
}
