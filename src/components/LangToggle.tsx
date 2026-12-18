"use client";

import { useState } from "react";
import { setUiLangAction } from "@/app/ui-actions";
import type { UiLang } from "@/lib/i18n";

/** Language picker. The choice is stored in the DB by the server action. */
export default function LangToggle({ lang, className = "" }: { lang: UiLang; className?: string }) {
  const [busy, setBusy] = useState(false);
  async function choose(next: UiLang) {
    if (next === lang || busy) return;
    setBusy(true);
    try {
      await setUiLangAction(next);
      window.location.reload();
    } finally {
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
