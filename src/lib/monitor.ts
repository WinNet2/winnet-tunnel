import { addEvent, getConfig, listNodes, listBridges, saveProbe, addTraffic, addOutTrafficBatch } from "./store";
import { STATS_API_PORT, PROTOS, type NodeRow, type Proto } from "./types";
import { isOutboundTrafficTag } from "./routing";
import { XRAY_BIN, isLive, serviceActive, sh } from "./system";
import { activeProtos } from "./xray";
import { sampleSystem } from "./sysmetrics";
import { exitIp, realDelay } from "./exitping";

export interface NodeState {
  id: string;
  online: boolean | null;
  latencyMs: number | null;
  exitIp: string | null;
  checkedAt: number;
  fails: number;
  reason: string;
}

export interface LiveView {
  up: number[];
  down: number[];
  cur: { up: number; down: number };
}
interface LiveEntry extends LiveView {}

const MAX_POINTS = 120;
const FLUSH_MS = 3_000;
const OUT_FLUSH_MS = 15_000;
const FAST_MS = 4000;
/** روی بریج، آمار سنگین Xray را هر ۱۲ ثانیه می‌گیریم (تیک‌های ۴ثانیه‌ای بعدی بدون فرمان می‌مانند). */
const BRIDGE_STATS_MS = 10_000;
const PROBE_MS = 20000;
const USE_WINDOW_MS = 45_000;
const FAIL_TO_DOWN = 3;

interface Store {
  states: Map<string, NodeState>;
  live: Map<string, LiveEntry>;
  pending: Map<string, { up: number; down: number }>;
  outPending: Map<string, { up: number; down: number }>;
  seen: Map<Proto, number>;
  timer?: ReturnType<typeof setInterval>;
  probeTimer?: ReturnType<typeof setInterval>;
  running: boolean;
  fastRunning: boolean;
  lastStats: number;
  lastFlush: number;
  lastOutFlush: number;
  lastFastAt: number;
}
const g = globalThis as typeof globalThis & { __winnetMon?: Store };
const S: Store = (g.__winnetMon ??= {
  states: new Map(),
  live: new Map(),
  pending: new Map(),
  outPending: new Map(),
  seen: new Map(),
  running: false,
  fastRunning: false,
  lastStats: 0,
  lastFlush: 0,
  lastOutFlush: 0,
  lastFastAt: 0,
});
S.seen ??= new Map();
S.outPending ??= new Map();
S.lastOutFlush ??= 0;
S.lastFastAt ??= 0;

/**
 * تست واقعی سرتاسری با Real Delay: ایران ← پورتال ← CDN ← بریج ← اینترنت.
 * وضعیت «متصل» فقط بعد از دریافت آی‌پی خروجی از همین مسیر نمایش داده می‌شود.
 * قطع تانل بعد از ۳ تست پشت‌سرهم اعلام می‌شود.
 */
export async function probeNode(n: NodeRow): Promise<NodeState> {
  const d = await realDelay(n.socksPort);
  const exitIpVal = d.ok ? await exitIp(n.socksPort) : null;
  const online = !!exitIpVal;
  const prev = S.states.get(n.id);
  const st: NodeState = {
    id: n.id,
    online,
    latencyMs: online ? d.ms : null,
    exitIp: exitIpVal,
    checkedAt: Date.now(),
    fails: online ? 0 : (prev?.fails ?? 0) + 1,
    reason: online ? "" : d.ok ? "آی‌پی خروجی دریافت نشد" : d.code ? `HTTP ${d.code}` : "timeout",
  };
  S.states.set(n.id, st);
  await saveProbe(n.id, online, st.latencyMs, exitIpVal).catch(() => {});
  if (prev) {
    if (online && prev.online === false && prev.fails >= FAIL_TO_DOWN)
      await addEvent("ok", "monitor", `تانل «${n.name}» دوباره برقرار شد (${exitIpVal})`);
    if (!online && st.fails === FAIL_TO_DOWN && prev.online !== false)
      await addEvent("warn", "monitor", `تانل «${n.name}» قطع شد: ${st.reason}`);
  }
  return st;
}

const STAT_RE = /^(inbound|outbound)>>>([^>]+)>>>traffic>>>(uplink|downlink)$/;

/**
 * پارس تگ خروجی بریج با split و اعتبارسنجی PROTOS تا برای هر سه پروتکل مطمئن باشد.
 */
function parseBridgeOut(id: string): { bid: string; proto: Proto } | null {
  if (!id.startsWith("out-")) return null;
  const parts = id.split("-");
  if (parts.length < 4) return null;
  const proto = parts[parts.length - 1];
  if (!(PROTOS as readonly string[]).includes(proto)) return null;
  const bid = parts[1] ?? "";
  if (!bid) return null;
  return { bid, proto: proto as Proto };
}

function pushPoint(key: string, rt: { up: number; down: number }) {
  const e = S.live.get(key) ?? { up: [], down: [], cur: { up: 0, down: 0 } };
  e.up.push(rt.up);
  e.down.push(rt.down);
  if (e.up.length > MAX_POINTS) e.up.shift();
  if (e.down.length > MAX_POINTS) e.down.shift();
  e.cur = rt;
  S.live.set(key, e);
}

/**
 * آمار زنده ترافیک. کلیدهای پروتکل روی بریج بین همه‌ی بریج‌ها جمع می‌شوند
 * و کلید هر بریج جداست.
 */
export async function collectLive(role: "iran" | "kharej") {
  const now = Date.now();
  const r = await sh(`${XRAY_BIN} api statsquery -s 127.0.0.1:${STATS_API_PORT} -pattern ">>>traffic>>>" -reset 2>/dev/null`, 8000);
  if (r.code !== 0 || !r.stdout.trim()) return;

  let stats: { name: string; value?: string | number }[] = [];
  try {
    stats = (JSON.parse(r.stdout) as { stat?: { name: string; value?: string | number }[] }).stat ?? [];
  } catch {
    return;
  }

  const acc = new Map<string, { up: number; down: number }>();
  const add = (key: string, field: "up" | "down", val: number) => {
    const a = acc.get(key) ?? { up: 0, down: 0 };
    a[field] += val;
    acc.set(key, a);
  };

  for (const s of stats) {
    const m = s.name.match(STAT_RE);
    if (!m) continue;
    const kind = m[1];
    const id = m[2];
    const val = Number(s.value ?? 0);

    if (kind === "inbound") {
      let flip = false;
      let key: string;
      if (id.startsWith("loc-")) key = `node:${id.slice(4)}`;
      else if (id.startsWith("tunnel-")) {
        key = `proto:${id.slice(7)}`;
        flip = true;
      } else if (id.startsWith("fwd-")) key = `fwd:${id.slice(4)}`;
      else continue;
      const isUp = (m[3] === "uplink") !== flip;
      const field = isUp ? "up" : "down";
      add(key, field, val);
      if (key.startsWith("node:")) {
        const nid = key.slice(5);
        const p = S.pending.get(nid) ?? { up: 0, down: 0 };
        p[field] += val;
        S.pending.set(nid, p);
      }
    } else {
      const parsed = parseBridgeOut(id);
      if (parsed) {
        const isUp = m[3] !== "uplink";
        const field = isUp ? "up" : "down";
        add(`proto:${parsed.proto}`, field, val);
        if (parsed.bid) add(`bridge:${parsed.bid}`, field, val);
      } else if (role === "kharej" && isOutboundTrafficTag(id)) {
        // آمار outbound از دید کاربر برعکس است: uplink هسته یعنی دانلود کاربر.
        const field = m[3] !== "uplink" ? "up" : "down";
        add(`out:${id}`, field, val);
        const p = S.outPending.get(id) ?? { up: 0, down: 0 };
        p[field] += val;
        S.outPending.set(id, p);
      }
    }
  }

  // خط پایه‌ی صفر برای هر سه پروتکل تا کارت بدون ترافیک هم خط داشته باشد.
  for (const p of PROTOS) {
    const k = `proto:${p}`;
    if (!acc.has(k) && !S.live.has(k)) acc.set(k, { up: 0, down: 0 });
  }

  if (role === "iran") {
    for (const [k, a] of acc) {
      if (k.startsWith("proto:") && a.up + a.down > 0) S.seen.set(k.slice(6) as Proto, now);
    }
  }

  if (now - S.lastFlush > FLUSH_MS) {
    S.lastFlush = now;
    const batch = [...S.pending];
    S.pending.clear();
    for (const [id, p] of batch) if (p.up || p.down) await addTraffic(id, p.up, p.down).catch(() => {});
  }

  if (S.outPending.size && now - S.lastOutFlush > OUT_FLUSH_MS) {
    S.lastOutFlush = now;
    const batch = [...S.outPending];
    S.outPending.clear();
    await addOutTrafficBatch(batch.map(([tag, p]) => ({ tag, ...p }))).catch(() => {});
  }

  const dt = S.lastStats ? (now - S.lastStats) / 1000 : 0;
  S.lastStats = now;
  if (dt <= 0) return;

  const totalPrefix = role === "iran" ? "node:" : "bridge:";
  const total = { up: 0, down: 0 };
  const keys = new Set<string>([...acc.keys(), ...S.live.keys()]);
  keys.delete("total");
  for (const k of keys) {
    const a = acc.get(k) ?? { up: 0, down: 0 };
    const rt = { up: a.up / dt, down: a.down / dt };
    pushPoint(k, rt);
    if (k.startsWith(totalPrefix)) {
      total.up += rt.up;
      total.down += rt.down;
    }
  }
  pushPoint("total", total);
}

/** پروتکل‌هایی که بریج همین الان با آن‌ها ترافیک واقعی رد می‌کند. */
export function getTunnelUse(): Proto[] {
  const now = Date.now();
  return [...S.seen].filter(([, t]) => now - t < USE_WINDOW_MS).map(([p]) => p);
}

async function fastTick() {
  sampleSystem();
  if (S.fastRunning || !isLive()) return;
  S.fastRunning = true;
  try {
    const cfg = await getConfig();
    const now = Date.now();
    // روی بریج (خارج) هر تیک، Xray/api را صدا نزن؛ آمار زنده با فاصله‌ی بیشتر کافی است.
    if (cfg.role === "kharej" && now - S.lastFastAt < BRIDGE_STATS_MS) return;
    S.lastFastAt = now;
    if (await serviceActive()) {
      await collectLive(cfg.role);
      if (cfg.role === "iran") {
        const { checkQuotas } = await import("./quota");
        await checkQuotas().catch(() => undefined);
      }
    }
    else S.seen.clear();
  } catch {
    /* next tick */
  } finally {
    S.fastRunning = false;
  }
}

export async function tick() {
  if (S.running || !isLive()) return;
  S.running = true;
  try {
    const cfg = await getConfig();
    if (cfg.role !== "iran" || !(await serviceActive())) return;
    const nodes = (await listNodes()).filter((n) => n.enabled);
    await Promise.all(nodes.map((n) => probeNode(n)));
  } catch {
    /* next tick */
  } finally {
    S.running = false;
  }
}

export function startMonitor() {
  if (S.timer) return;
  S.timer = setInterval(() => void fastTick(), FAST_MS);
  S.probeTimer = setInterval(() => void tick(), PROBE_MS);
  setTimeout(() => void fastTick(), 2000);
  setTimeout(() => void tick(), 5000);
}

export function getStates(): Record<string, NodeState> {
  return Object.fromEntries(S.states);
}

export function getLive(n = 60): Record<string, LiveView> {
  const out: Record<string, LiveView> = {};
  for (const [k, e] of S.live) {
    if (k.startsWith("out:")) continue;
    out[k] = { up: e.up.slice(-n), down: e.down.slice(-n), cur: e.cur };
  }
  return out;
}

/** نرخ لحظه‌ای یک اوتباند مشخص برای کارت‌های صفحه‌ی اوتباندها. */
export function getOutboundRate(tag: string): { up: number; down: number } {
  return S.live.get(`out:${tag}`)?.cur ?? { up: 0, down: 0 };
}

export async function probeNow(nodeId?: string) {
  if (!isLive()) return;
  const nodes = (await listNodes()).filter((n) => n.enabled && (!nodeId || n.id === nodeId));
  await Promise.all(nodes.map((n) => probeNode(n)));
}

/** تعداد اتصال‌های برقرار از این سرور به پورت‌های تانل همه‌ی بریج‌ها. */
export async function bridgeConnections(): Promise<number> {
  if (!isLive()) return 0;
  const cfg = await getConfig();
  const bridges = await listBridges();
  const ports = new Set<number>();
  for (const b of bridges) {
    for (const p of ["ws", "httpupgrade", "xhttp"] as Proto[]) {
      if (b.cdn.protocols[p]?.enabled) ports.add(b.cdn.protocols[p].port);
    }
  }
  void cfg;
  const r = await sh("ss -H -tn state established 2>/dev/null");
  let n = 0;
  for (const line of r.stdout.split("\n")) {
    const cols = line.trim().split(/\s+/);
    const peer = cols[cols.length - 1] ?? "";
    const port = Number(peer.slice(peer.lastIndexOf(":") + 1));
    if (ports.has(port)) n++;
  }
  return n;
}

export function bridgeLive(bid: string): LiveView | null {
  return getLive(60)[`bridge:${bid}`] ?? null;
}

export { activeProtos };
