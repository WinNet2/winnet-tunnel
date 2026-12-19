"use server";

import { assertAdmin } from "@/lib/auth";
import { buildBridgeTimeline, type BridgeTimelineEvent } from "@/lib/bridge-timeline";
import { getBridge, recentEvents } from "@/lib/store";

export interface BridgeTimelineResult {
  ok: boolean;
  data?: BridgeTimelineEvent[];
  error?: string;
}

/** خط زمانی واحد یک بریج؛ فقط وقتی کاربر آن را باز می‌کند از پنل صدا زده می‌شود. */
export async function getBridgeTimelineAction(bridgeId: string): Promise<BridgeTimelineResult> {
  await assertAdmin();
  const b = await getBridge(String(bridgeId));
  if (!b) return { ok: false, error: "بریج پیدا نشد." };
  const events = await recentEvents(300);
  return { ok: true, data: buildBridgeTimeline(events, b.name, 60) };
}
