"use server";

import { revalidatePath } from "next/cache";
import { normalizeUiLang } from "@/lib/i18n";
import { saveUiLang } from "@/lib/ui-lang";

/** Public (also used on the login screen): switch the panel language and persist it in DB. */
export async function setUiLangAction(lang: string): Promise<{ ok: boolean; lang?: string; error?: string }> {
  if (lang !== "fa" && lang !== "en") return { ok: false, error: "Invalid language" };
  const v = normalizeUiLang(lang);
  await saveUiLang(v);
  revalidatePath("/", "layout");
  return { ok: true, lang: v };
}
