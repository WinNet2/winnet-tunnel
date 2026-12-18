"use server";

import { cookies } from "next/headers";
import { normalizeUiLang } from "@/lib/i18n";
import { saveUiLang } from "@/lib/ui-lang";

/** Public (also used on the login screen): switch the panel language and persist it in DB. */
export async function setUiLangAction(lang: string): Promise<{ ok: boolean; lang?: string; error?: string }> {
  if (lang !== "fa" && lang !== "en") return { ok: false, error: "Invalid language" };
  const v = normalizeUiLang(lang);
  await saveUiLang(v);
  // Mirror the choice in a cookie so the very next page load has the right
  // direction before the database round-trip. Deliberately no revalidatePath
  // here: it made the client router refetch an RSC tree while the browser was
  // already reloading (the transient "This page couldn't load" screen).
  (await cookies()).set("uiLang", v, { path: "/", maxAge: 365 * 24 * 3600, sameSite: "lax" });
  return { ok: true, lang: v };
}
