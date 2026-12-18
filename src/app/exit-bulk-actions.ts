"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { applyConfig, type Msg } from "@/lib/apply";
import { addEvent, getConfig } from "@/lib/store";
import { dropExitRules } from "@/lib/routing-store";
import { deleteExit, listExits, setExitEnabled } from "@/lib/proxies";

export type BulkOp = "enable" | "disable" | "delete";

export async function bulkExitAction(
  ids: string[],
  op: BulkOp,
): Promise<{ ok: boolean; error?: string; done: number; msgs?: Msg[] }> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false, error: "این بخش فقط روی سرور خارج (بریج) است.", done: 0 };

  const valid = new Set((await listExits()).map((e) => e.id));
  const list = [...new Set(ids)].filter((id) => valid.has(id)).slice(0, 200);
  if (!list.length) return { ok: false, error: "موردی انتخاب نشده است.", done: 0 };

  let done = 0;
  const errs: string[] = [];
  for (const id of list) {
    if (op === "delete") {
      // silent: برای عملیات انبوه یک پیام خلاصه کافی است.
      // پاک‌سازی exitActive هم داخل deleteExit انجام می‌شود.
      const r = await deleteExit(id, true);
      if (r.ok) {
        await dropExitRules(id);
        done++;
      } else errs.push(r.error ?? "خطا");
    } else {
      const r = await setExitEnabled(id, op === "enable", true);
      if (r.ok) done++;
      else errs.push(r.error ?? "خطا");
    }
  }

  if (done > 0) {
    const label = op === "delete" ? "حذف شد" : op === "enable" ? "فعال شد" : "غیرفعال شد";
    await addEvent("info", "exit", `${done} خروجی ${label}`);
  }

  const ap = await applyConfig();
  revalidatePath("/exits");
  revalidatePath("/outbounds");
  revalidatePath("/routing");
  revalidatePath("/");
  return {
    ok: ap.ok && errs.length === 0,
    error: errs.length ? errs.join("\n") : ap.ok ? undefined : "اعمال ناموفق",
    done,
    msgs: ap.msgs,
  };
}
