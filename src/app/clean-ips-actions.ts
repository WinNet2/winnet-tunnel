"use server";

import { assertAdmin } from "@/lib/auth";
import { getConfig, listBridges } from "@/lib/store";
import { CDNS, type Cdn } from "@/lib/types";
import {
  clearAllCleanIps,
  deleteCleanIpRows,
  getCleanMaxPing,
  getScan,
  listCleanIpSummaries,
  startScan,
  verifyCleanIps,
  type CleanIpSummary,
  type ScanJob,
  type VerifyCleanIpsResult,
} from "@/lib/cleanips";
import { cleanTick } from "@/lib/cleanmon";
import { pushReports } from "@/lib/bridgereport";

export interface CleanIpsData {
  role: "iran" | "kharej";
  bridges: { id: string; name: string }[];
  items: CleanIpSummary[];
  maxPingMs: number;
}

export async function getCleanIpsAction(): Promise<{ ok: boolean; data?: CleanIpsData; error?: string }> {
  await assertAdmin();
  const cfg = await getConfig();
  const maxPingMs = await getCleanMaxPing();
  if (cfg.role !== "kharej") {
    return { ok: true, data: { role: "iran", bridges: [], items: [], maxPingMs } };
  }
  const bridges = (await listBridges()).map((b) => ({ id: b.id, name: b.name }));
  const items = await listCleanIpSummaries();
  return { ok: true, data: { role: "kharej", bridges, items, maxPingMs } };
}

export async function startScanAction(
  bridgeId: string,
  count: number,
  maxPingMs?: number,
): Promise<{ ok: boolean; error?: string; jobId?: string }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false, error: "این کار فقط روی سرور خارج (بریج) انجام می‌شود." };
  return startScan(bridgeId, count, maxPingMs);
}

export interface ScanProgressView {
  id: string;
  running: boolean;
  done: boolean;
  tested: number;
  passed: number;
  count: number;
  maxPingMs: number;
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
  if (!j.running && !j.reevaluated) {
    j.reevaluated = true;
    // پس از پایان اسکن، انتخاب خودکار/مانیتور آی‌پی تمیز بلافاصله به‌روزرسانی می‌شود.
    await cleanTick().catch(() => undefined);
    void pushReports().catch(() => undefined);
  }
  return {
    ok: true,
    data: {
      id: j.id,
      running: j.running,
      done: !j.running,
      tested: j.tested,
      passed: j.passed,
      count: j.count,
      maxPingMs: j.maxPingMs,
      error: j.error,
      startedAt: j.startedAt,
      doneAt: j.doneAt,
    },
  };
}

export async function deleteCleanIpAction(ip: string, cdn?: Cdn): Promise<{ ok: boolean }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false };
  if (cdn && !CDNS.includes(cdn)) return { ok: false };
  await deleteCleanIpRows(String(ip), cdn);
  return { ok: true };
}

export async function clearCleanIpsAction(): Promise<{ ok: boolean }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false };
  await clearAllCleanIps();
  return { ok: true };
}

export async function verifyCleanIpsAction(bridgeId: string): Promise<{ ok: boolean; error?: string; data?: VerifyCleanIpsResult }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false, error: "این کار فقط روی سرور خارج (بریج) انجام می‌شود." };
  const r = await verifyCleanIps(bridgeId);
  if (r.ok) {
    await cleanTick().catch(() => undefined);
    void pushReports().catch(() => undefined);
  }
  return r.ok ? { ok: true, data: r } : { ok: false, error: r.error };
}
