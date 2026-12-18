// Shared (client + server) UI translation helper. The dictionary is keyed by the
// normalized Persian source string, so components can keep readable source copy.
import { EN_TPL, EN_UI } from "./i18n-en";

export type UiLang = "fa" | "en";
export const UI_LANG_KEY = "uiLang";

export function normalizeUiLang(v: unknown): UiLang {
  return String(v ?? "").toLowerCase() === "en" ? "en" : "fa";
}

/** Server-side request language for the current render (set by the root layout). */
export function setServerLang(lang: UiLang) {
  (globalThis as typeof globalThis & { __WINNET_UI_LANG?: UiLang }).__WINNET_UI_LANG = lang;
}

export function currentUiLang(): UiLang {
  if (typeof document !== "undefined") {
    return document.documentElement.lang === "en" ? "en" : "fa";
  }
  return (globalThis as typeof globalThis & { __WINNET_UI_LANG?: UiLang }).__WINNET_UI_LANG ?? "fa";
}

export function normCopy(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Translate a Persian UI source string. In Persian it is returned untouched. */
export function t(text: string): string {
  if (currentUiLang() !== "en") return text;
  return EN_UI[normCopy(text)] ?? text;
}
/** Translate a template message with ⟦n⟧ slots; English may reorder the slots. */
export function tv(pattern: string, ...values: unknown[]): string {
  const source = currentUiLang() === "en" ? EN_TPL[pattern] ?? EN_UI[normCopy(pattern)] ?? pattern : pattern;
  return source.replace(/⟦(\d+)⟧/g, (_m, i: string) => String(values[Number(i)] ?? ""));
}
/** Aliases used by the codemodded UI components. */
export const i18nT = t;
export const i18nTV = tv;
