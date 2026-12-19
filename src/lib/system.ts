import { exec } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

export const DIR = process.env.WINNET_DIR || "/etc/winnet-tunnel";
export const XRAY_BIN = process.env.XRAY_BIN || "/usr/local/bin/xray";
export const SERVICE = "winnet-xray";
export const CONFIG_PATH = `${DIR}/xray.json`;

export function isLive(): boolean {
  return process.platform === "linux" && fs.existsSync(/*turbopackIgnore: true*/ XRAY_BIN) && fs.existsSync(/*turbopackIgnore: true*/ "/run/systemd/system");
}

export interface ShResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function sh(cmd: string, timeout = 20000): Promise<ShResult> {
  return new Promise((resolve) => {
    exec(cmd, { timeout, maxBuffer: 4 * 1024 * 1024, shell: "/bin/bash" }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : 1) : 0;
      resolve({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
    });
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function serviceActive(): Promise<boolean> {
  if (!isLive()) return false;
  const r = await sh(`systemctl is-active ${SERVICE}`);
  return r.stdout.trim() === "active";
}

export async function serviceInfo() {
  if (!isLive()) return { live: false, active: false, pid: 0, uptime: "", version: "", startedAt: 0 };
  // یک systemctl show به‌جای سه فرمان جدا (این تابع در داشبورد مرتب صدا زده می‌شود).
  const [show, v] = await Promise.all([
    sh(`systemctl show -p ActiveState -p MainPID -p ActiveEnterTimestamp -p ActiveEnterTimestampMonotonic ${SERVICE}`),
    sh(`${XRAY_BIN} version | head -1`),
  ]);
  const kv: Record<string, string> = {};
  for (const line of show.stdout.split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0) kv[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  const uptime = kv.ActiveEnterTimestamp ?? "";
  const monoUs = Number(kv.ActiveEnterTimestampMonotonic) || 0;
  const ageSec = os.uptime() - monoUs / 1_000_000;
  let startedAt = monoUs > 0 && ageSec > 0 ? Date.now() - ageSec * 1000 : 0;
  if (!startedAt && uptime) {
    // fallback برای systemdهای قدیمی که monotonic timestamp ندارند
    const t = await sh(`date -d '${uptime}' +%s`);
    const sec = Number(t.stdout.trim());
    startedAt = sec > 0 ? sec * 1000 : 0;
  }
  return {
    live: true,
    active: kv.ActiveState === "active",
    pid: Number(kv.MainPID) || 0,
    uptime,
    version: v.stdout.trim().split(" ").slice(0, 2).join(" "),
    startedAt,
  };
}

export interface Listener {
  proto: string;
  port: number;
  proc: string;
  pid: number;
}

export async function listeners(): Promise<Listener[]> {
  const r = await sh("ss -H -ltnup 2>/dev/null");
  const out: Listener[] = [];
  for (const line of r.stdout.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    const local = cols[4];
    const port = Number(local.slice(local.lastIndexOf(":") + 1));
    if (!port) continue;
    const m = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
    out.push({ proto: cols[0], port, proc: m?.[1] ?? "?", pid: m ? Number(m[2]) : 0 });
  }
  return out;
}

/** Ports that are held by something OTHER than our own xray service. */
export async function foreignPortHolders(ports: number[], ownPid: number): Promise<Record<number, string>> {
  const res: Record<number, string> = {};
  if (!isLive()) return res;
  const ls = await listeners();
  for (const l of ls) {
    if (!ports.includes(l.port)) continue;
    if (ownPid && l.pid === ownPid) continue;
    res[l.port] = l.proc;
  }
  return res;
}

export async function journal(lines = 80): Promise<string> {
  if (!isLive()) return "";
  const r = await sh(`journalctl -u ${SERVICE} -n ${lines} --no-pager -o short-iso 2>&1`);
  return r.stdout.trim();
}

/**
 * Clear server-side log files and Winnet journal history along with the
 * event/probe history in the database. Destructive; only called after the
 * admin confirms the “Clear logs” dialog.
 */
export async function clearServerLogs(): Promise<{ files: number; journal: boolean }> {
  if (!isLive()) return { files: 0, journal: false };
  let files = 0;
  for (const cmd of [
    "find /tmp -maxdepth 1 -type f -name 'winnet-*.log*' -print -delete 2>/dev/null",
    "find /var/log/winnet-tunnel -maxdepth 1 -type f -name '*.log*' -print -delete 2>/dev/null",
  ]) {
    try {
      const r = await sh(cmd);
      files += r.stdout.split(/\r?\n/).filter(Boolean).length;
    } catch {
      /* best effort */
    }
  }
  // journald has no per-unit delete API. Rotate now, wait a moment, then
  // vacuum the newly archived files (older than 1s) so the Xray log tab is
  // emptied too. This clears journal history for the whole dedicated panel.
  let journal = false;
  try {
    await sh("journalctl --rotate --quiet 2>/dev/null || true");
    await new Promise((r) => setTimeout(r, 1200));
    const v = await sh("journalctl --vacuum-time=1s --quiet 2>/dev/null");
    journal = v.code === 0;
  } catch {
    /* journal may be volatile or unavailable */
  }
  return { files, journal };
}

export async function openFirewall(ports: number[]) {
  if (!isLive() || !ports.length) return;
  const st = await sh("command -v ufw >/dev/null && ufw status | head -1");
  if (!/active/.test(st.stdout) || /inactive/.test(st.stdout)) return;
  for (const p of ports) await sh(`ufw allow ${Number(p)}/tcp >/dev/null 2>&1; true`);
}
