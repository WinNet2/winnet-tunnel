import { getSetting, setSetting } from "./store";
import { normalizeUiLang, type UiLang } from "./i18n";

/** UI language is stored in the settings table (default: Persian). */
export async function getUiLang(): Promise<UiLang> {
  try {
    return normalizeUiLang(await getSetting<unknown>("uiLang", "fa"));
  } catch {
    return "fa";
  }
}

export async function saveUiLang(lang: UiLang): Promise<void> {
  await setSetting("uiLang", lang);
}
