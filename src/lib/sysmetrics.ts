import fs from "node:fs";
import os from "node:os";

export interface SysSnapshot {
  cpu: number;
  memUsed: number;
  memTotal: number;
  diskUsed: number;
  diskTotal: number;
  load1: number;
  cpus: number;
  uptime: number;
  rxRate: number;
  txRate: number;
  /** مجموع بایت‌های دریافتی از زمان بوت سرور */
  rxTotal: number;
  /** مجموع بایت‌های ارسالی از زمان بوت سرور */
  txTotal: number;
  at: number;
}

export interface SysSeries {
  cpu: number[];
  mem: number[];
  rx: number[];
  tx: number[];
}

const MAX = 120;
// اینترفیس‌های مجازی را از شمارش شبکه حذف می‌کنیم تا ترافیک داخلی داکر دوبار حساب نشود.
const VIRTUAL = /^(lo|docker|br-|veth|virbr|cni|flannel|tun|tailscale|wg)/;

interface Raw {
  idle: number;
  total: number;
  rx: number;
  tx: number;
  at: number;
}
interface Store {
  prev: Raw | null;
  snap: SysSnapshot | null;
  series: SysSeries;
}
const g = globalThis as typeof globalThis & { __winnetSys?: Store };
const S: Store = (g.__winnetSys ??= { prev: null, snap: null, series: { cpu: [], mem: [], rx: [], tx: [] } });

const pushCap = (arr: number[], v: number) => {
  arr.push(v);
  if (arr.length > MAX) arr.shift();
};

function readCpu() {
  const f = fs.readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
  const total = f.slice(0, 8).reduce((a, b) => a + b, 0);
  return { idle: (f[3] ?? 0) + (f[4] ?? 0), total };
}

function readNet() {
  let rx = 0;
  let tx = 0;
  for (const line of fs.readFileSync("/proc/net/dev", "utf8").split("\n").slice(2)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    if (!name || VIRTUAL.test(name)) continue;
    const c = line.slice(i + 1).trim().split(/\s+/).map(Number);
    rx += c[0] || 0;
    tx += c[8] || 0;
  }
  return { rx, tx };
}

function readMem() {
  const txt = fs.readFileSync("/proc/meminfo", "utf8");
  const get = (k: string) => Number(txt.match(new RegExp(`^${k}:\\s+(\\d+)`, "m"))?.[1] ?? 0) * 1024;
  const total = get("MemTotal");
  return { total, used: total - get("MemAvailable") };
}

function readDisk() {
  const s = fs.statfsSync("/");
  const total = s.blocks * s.bsize;
  return { total, used: total - s.bfree * s.bsize };
}

/** Called every few seconds from the monitor loop. Only reads /proc, so it is very cheap. */
export function sampleSystem(): SysSnapshot | null {
  try {
    const now = Date.now();
    const c = readCpu();
    const n = readNet();
    const cur: Raw = { idle: c.idle, total: c.total, rx: n.rx, tx: n.tx, at: now };
    const p = S.prev;
    S.prev = cur;

    let cpu = 0;
    let rxRate = 0;
    let txRate = 0;
    if (p && cur.total > p.total) {
      cpu = Math.round((1 - (cur.idle - p.idle) / (cur.total - p.total)) * 1000) / 10;
      const dt = Math.max(0.001, (now - p.at) / 1000);
      rxRate = Math.max(0, (cur.rx - p.rx) / dt);
      txRate = Math.max(0, (cur.tx - p.tx) / dt);
    }

    const m = readMem();
    const d = readDisk();
    const snap: SysSnapshot = {
      cpu,
      memUsed: m.used,
      memTotal: m.total,
      diskUsed: d.used,
      diskTotal: d.total,
      load1: os.loadavg()[0],
      cpus: os.cpus().length,
      uptime: os.uptime(),
      rxRate,
      txRate,
      rxTotal: n.rx,
      txTotal: n.tx,
      at: now,
    };

    pushCap(S.series.cpu, cpu);
    pushCap(S.series.mem, Math.round((m.used / Math.max(1, m.total)) * 1000) / 10);
    pushCap(S.series.rx, rxRate);
    pushCap(S.series.tx, txRate);
    S.snap = snap;
    return snap;
  } catch {
    return S.snap; // non-Linux or missing /proc
  }
}

export function getSysSnapshot(): SysSnapshot | null {
  return S.snap;
}

export function getSysSeries(n = 60): SysSeries {
  return {
    cpu: S.series.cpu.slice(-n),
    mem: S.series.mem.slice(-n),
    rx: S.series.rx.slice(-n),
    tx: S.series.tx.slice(-n),
  };
}
