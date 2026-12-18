"use server";

import { assertAdmin } from "@/lib/auth";
import { getConfig, listBridges } from "@/lib/store";
import { CDNS, PROTOS, type Cdn, type Proto } from "@/lib/types";
import {
  clearCleanIps,
  deleteCleanIp,
  getScan,
  listCleanIps,
  pingCleanIps,
  startScan,
  type CleanIp,
  type CleanPingRow,
  type ScanJob,
} from "@/lib/cleanips";
import { PING_MODES, type PingMode } from "@/lib/routing";

export interface CleanIpsData {
  role: "iran" | "kharej";
  bridges: { id: string; name: string }[];
  items: CleanIp[];
}

export async function getCleanIpsAction(
  cdn: Cdn,
  proto: Proto,
): Promise<{ ok: boolean; data?: CleanIpsData; error?: string }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") {
    return { ok: true, data: { role: "iran", bridges: [], items: [] } };
  }
  if (!CDNS.includes(cdn)) return { ok: false, error: "CDN نامعتبر است." };
  if (!PROTOS.includes(proto)) return { ok: false, error: "پروتکل نامعتبر است." };
  const bridges = (await listBridges()).map((b) => ({ id: b.id, name: b.name }));
  const items = await listCleanIps(cdn, proto);
  return { ok: true, data: { role: "kharej", bridges, items } };
}

export async function startScanAction(
  bridgeId: string,
  cdn: Cdn,
  proto: Proto,
  count: number,
): Promise<{ ok: boolean; error?: string; jobId?: string }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false, error: "این کار فقط روی سرور خارج (بریج) انجام می‌شود." };
  return startScan(bridgeId, cdn, proto, count);
}

export interface ScanProgressView {
  id: string;
  running: boolean;
  done: boolean;
  tested: number;
  passed: number;
  count: number;
  error?: string;
  startedAt: number;
  doneAt: number;
}

export async function getScanProgressAction(
  jobId: string,
): Promise<{ ok: boolean; data?: ScanProgressView; error?: string }> {
  await assertAdmin();
  const j: ScanJob | null = getScan(jobId);
  if (!j) return { ok: false, error: "این اسکن پیدا نشد یا منقضی شده است." };
  return {
    ok: true,
    data: {
      id: j.id,
      running: j.running,
      done: !j.running,
      tested: j.tested,
      passed: j.passed,
      count: j.count,
      error: j.error,
      startedAt: j.startedAt,
      doneAt: j.doneAt,
    },
  };
}

export async function deleteCleanIpAction(ip: string, cdn: Cdn, proto: Proto): Promise<{ ok: boolean }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false };
  if (!CDNS.includes(cdn) || !PROTOS.includes(proto)) return { ok: false };
  await deleteCleanIp(String(ip), cdn, proto);
  return { ok: true };
}

export async function clearCleanIpsAction(cdn: Cdn, proto: Proto): Promise<{ ok: boolean }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false };
  if (!CDNS.includes(cdn) || !PROTOS.includes(proto)) return { ok: false };
  await clearCleanIps(cdn, proto);
  return { ok: true };
}

export async function pingCleanIpsAction(
  cdn: Cdn,
  proto: Proto,
  mode: PingMode,
): Promise<{ ok: boolean; data?: CleanPingRow[]; error?: string }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false, error: "این کار فقط روی سرور خارج (بریج) انجام می‌شود." };
  if (!CDNS.includes(cdn)) return { ok: false, error: "CDN نامعتبر است." };
  if (!PROTOS.includes(proto)) return { ok: false, error: "پروتکل نامعتبر است." };
  if (!(PING_MODES as readonly string[]).includes(mode)) return { ok: false, error: "حالت تست نامعتبر است." };
  const r = await pingCleanIps(cdn, proto, mode);
  if (r.error) return { ok: false, error: r.error };
  return { ok: true, data: r.rows };
}
