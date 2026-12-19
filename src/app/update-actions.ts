"use server";

import { assertAdmin } from "@/lib/auth";
import {
  checkUpdates,
  getUpdateInfo,
  getUpdateJob,
  startUpdate,
  updateCheckIfDue,
  type UpdateInfo,
  type UpdateJob,
} from "@/lib/updater";

export interface UpdatePanelData {
  info: UpdateInfo;
  job: UpdateJob | null;
}

type Res<T = undefined> = { ok: boolean; data?: T; error?: string };

async function payload(): Promise<UpdatePanelData> {
  const [info, job] = await Promise.all([getUpdateInfo(), getUpdateJob()]);
  return { info, job };
}

export async function getUpdatePanelAction(): Promise<Res<UpdatePanelData>> {
  await assertAdmin();
  // Lightweight live refresh: only hits GitHub when the cached check is due.
  void updateCheckIfDue().catch(() => {});
  return { ok: true, data: await payload() };
}

export async function checkUpdatesAction(): Promise<Res<UpdatePanelData>> {
  await assertAdmin();
  try {
    await checkUpdates(true);
  } catch {
    /* cache keeps the error; the payload is still returned */
  }
  return { ok: true, data: await payload() };
}

export async function startUpdateAction(kind: "panel" | "xray"): Promise<Res<UpdatePanelData>> {
  await assertAdmin();
  if (kind !== "panel" && kind !== "xray") return { ok: false, error: "نوع به‌روزرسانی نامعتبر است." };
  const r = await startUpdate(kind);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: await payload() };
}
