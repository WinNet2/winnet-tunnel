"use server";

import { assertAdmin } from "@/lib/auth";
import { addWarpMasqueOutbound, createWarpMasqueAccount, getWarpMasqueState, removeWarpMasqueOutbound, type WarpMasqueState } from "@/lib/warp";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: { level: string; text: string }[] };

export async function getWarpMasqueAction(): Promise<Res<WarpMasqueState>> {
  await assertAdmin();
  return { ok: true, data: await getWarpMasqueState() };
}

export async function createWarpMasqueAccountAction(): Promise<Res<WarpMasqueState>> {
  await assertAdmin();
  const r = await createWarpMasqueAccount();
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: await getWarpMasqueState() };
}

export async function addWarpMasqueOutboundAction(): Promise<Res<WarpMasqueState>> {
  await assertAdmin();
  const r = await addWarpMasqueOutbound();
  if (!r.ok) return { ok: false, error: r.error, msgs: r.msgs };
  return { ok: true, data: await getWarpMasqueState(), msgs: r.msgs };
}

export async function removeWarpMasqueOutboundAction(): Promise<Res<WarpMasqueState>> {
  await assertAdmin();
  const r = await removeWarpMasqueOutbound();
  if (!r.ok) return { ok: false, error: r.error, msgs: r.msgs };
  return { ok: true, data: await getWarpMasqueState(), msgs: r.msgs };
}
