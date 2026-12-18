import { cookies } from "next/headers";
import { getSetting, setSetting } from "./store";
import { normalizeUiLang, type UiLang } from "./i18n";

/** UI language is stored in the settings table (default: Persian). */
export async function getUiLang(): Promise<UiLang> {
  try {
    const c = (await cookies()).get("uiLang")?.value;
    if (c === "fa" || c === "en") return c;
  } catch {
    /* outside a request (build-time helpers): fall back to the DB setting */
  }
  try {
    return normalizeUiLang(await getSetting<unknown>("uiLang", "fa"));
  } catch {
    return "fa";
  }
}

export async function saveUiLang(lang: UiLang): Promise<void> {
  await setSetting("uiLang", lang);
}
