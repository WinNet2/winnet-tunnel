"use client";

import { useState } from "react";
import { setUiLangAction } from "@/app/ui-actions";
import type { UiLang } from "@/lib/i18n";
import { useUI } from "./ui";

/** Language picker. The choice is stored in the DB by the server action. */
export default function LangToggle({ lang, className = "" }: { lang: UiLang; className?: string }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useUI();
  async function choose(next: UiLang) {
    if (next === lang || busy) return;
    setBusy(true);
    try {
      const r = await setUiLangAction(next);
      if (!r.ok) throw new Error(r.error || "language");
      // Make the direction change immediately, then reload once. The server
      // has already stored the cookie + DB setting; no RSC revalidation race.
      document.documentElement.lang = next;
      document.documentElement.dir = next === "fa" ? "rtl" : "ltr";
      window.setTimeout(() => window.location.reload(), 40);
    } catch {
      toast("error", lang === "fa" ? "تغییر زبان انجام نشد؛ دوباره تلاش کن." : "Could not change the language. Please try again.");
      setBusy(false);
    }
  }
  return (
    <div className={`lang-toggle ${className}`} role="group" aria-label={lang === "fa" ? "زبان" : "Language"}>
      <button type="button" className="lang-toggle-btn" data-on={lang === "fa"} disabled={busy} onClick={() => void choose("fa")}>فارسی</button>
      <button type="button" className="lang-toggle-btn" data-on={lang === "en"} disabled={busy} onClick={() => void choose("en")}>English</button>
    </div>
  );
}
