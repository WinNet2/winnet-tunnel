"use server";

import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { forwards } from "@/db/schema";
import { applyConfig, type ApplyResult } from "@/lib/apply";
import { assertAdmin } from "@/lib/auth";

type Res = { ok: boolean; error?: string; msgs?: ApplyResult["msgs"] };

function done(r: ApplyResult): Res {
  return {
    ok: r.ok,
    msgs: r.msgs,
    error: r.ok ? undefined : r.msgs.filter((m) => m.level === "error").map((m) => m.text).join("\n"),
  };
}

function cleanIds(ids: number[]): number[] {
  return [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
}

export async function setForwardsEnabledAction(ids: number[], enabled: boolean): Promise<Res> {
  await assertAdmin();
  const list = cleanIds(ids);
  if (list.length === 0) return { ok: false, error: "موردی انتخاب نشده است." };
  await db.update(forwards).set({ enabled }).where(inArray(forwards.id, list));
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}

export async function deleteForwardsAction(ids: number[]): Promise<Res> {
  await assertAdmin();
  const list = cleanIds(ids);
  if (list.length === 0) return { ok: false, error: "موردی انتخاب نشده است." };
  await db.delete(forwards).where(inArray(forwards.id, list));
  const r = await applyConfig();
  revalidatePath("/", "layout");
  return done(r);
}
