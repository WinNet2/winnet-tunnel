"use server";

import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { forwards, nodes as nodesT } from "@/db/schema";
import { applyConfig, type ApplyResult } from "@/lib/apply";
import { assertAdmin } from "@/lib/auth";
import { addEvent, listNodes, purgeNodes } from "@/lib/store";
import { dropSuggestions } from "@/lib/tgbot";

type Res = { ok: boolean; error?: string; msgs?: ApplyResult["msgs"] };

function done(r: ApplyResult): Res {
  return {
    ok: r.ok,
    msgs: r.msgs,
    error: r.ok ? undefined : r.msgs.filter((m) => m.level === "error").map((m) => m.text).join("\n"),
  };
}

function cleanIds(ids: string[]): string[] {
  return [...new Set(ids.filter((x) => typeof x === "string" && x.length > 0))];
}

async function existingNodes(ids: string[]) {
  const list = cleanIds(ids);
  if (list.length === 0) return [];
  return (await listNodes()).filter((n) => list.includes(n.id));
}

export async function setNodesEnabledAction(ids: string[], enabled: boolean): Promise<Res> {
  await assertAdmin();
  const all = await existingNodes(ids);
  if (all.length === 0) return { ok: false, error: "لوکیشنی برای تغییر پیدا نشد." };
  let targets = all.filter((n) => n.enabled !== enabled);
  if (targets.length === 0) return { ok: true };
  if (enabled) {
    const { getNodeQuotaViews } = await import("@/lib/quota");
    const quotas = await getNodeQuotaViews(targets.map((n) => n.id));
    const blocked = targets.filter((n) => quotas[n.id]?.level === 2);
    if (blocked.length > 0) {
      return {
        ok: false,
        error: "سقف ترافیک این لوکیشن پر شده است؛ برای فعال‌سازی دوباره، سقف را افزایش دهید یا شمارنده را صفر کنید.",
      };
    }
  }
  await db
    .update(nodesT)
    .set({ enabled })
    .where(inArray(nodesT.id, targets.map((n) => n.id)));
  // فقط تعداد؛ نام‌ها در نوتیف انبوه نمایش داده نمی‌شوند.
  await addEvent("info", "node", `${targets.length} لوکیشن ${enabled ? "فعال" : "غیرفعال"} شد`);
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

export async function deleteNodesAction(ids: string[]): Promise<Res> {
  await assertAdmin();
  const targets = await existingNodes(ids);
  if (targets.length === 0) return { ok: false, error: "لوکیشنی برای حذف پیدا نشد." };
  const targetIds = targets.map((n) => n.id);
  await db.delete(forwards).where(inArray(forwards.nodeId, targetIds));
  await db.delete(nodesT).where(inArray(nodesT.id, targetIds));
  // پاک‌سازی کامل داده‌های وابسته در دیتابیس
  await purgeNodes(targetIds);
  for (const id of targetIds) {
    await dropSuggestions("cdn", id);
    await dropSuggestions("proto", id);
  }
  // فقط تعداد؛ نام‌ها در نوتیف انبوه نمایش داده نمی‌شوند.
  await addEvent("warn", "node", `${targets.length} لوکیشن حذف شد`);
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}
