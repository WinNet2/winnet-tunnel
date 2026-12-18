"use client";
import { i18nT } from "@/lib/i18n";
import { useState } from "react";
import { saveTimezoneAction } from "@/app/maintenance-actions";
import { Field, Icon, Spinner, useUI } from "@/components/ui";
import { TZ_PRESETS } from "@/lib/maintenance-types";
const input = "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none transition focus:border-cyan-400/50";
const CUSTOM = "__custom__";
export default function TimezoneCard({ initial, onSaved }: {
    initial: string;
    onSaved?: () => void;
}) {
    const { notify } = useUI();
    const isPreset = TZ_PRESETS.some((p) => p.value === initial);
    const [choice, setChoice] = useState<string>(isPreset ? initial : CUSTOM);
    const [custom, setCustom] = useState<string>(isPreset ? "" : initial);
    const [busy, setBusy] = useState(false);
    const value = choice === CUSTOM ? custom.trim() : choice;
    async function save() {
        setBusy(true);
        try {
            const r = await saveTimezoneAction(value);
            notify({ ok: r.ok, error: r.error }, i18nT("\u0645\u0646\u0637\u0642\u0647\u200C\u06CC \u0632\u0645\u0627\u0646\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"));
            onSaved?.();
        }
        finally {
            setBusy(false);
        }
    }
    return (<div className="glass p-5">
      <div className="mb-4 flex items-center gap-2 font-bold">
        <Icon name="service" size={18} className="text-cyan-300"/>{" " + i18nT("\u0645\u0646\u0637\u0642\u0647\u200C\u06CC \u0632\u0645\u0627\u0646\u06CC") + " "}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u0646\u0637\u0642\u0647")} hint={i18nT("\u0633\u0627\u0639\u062A \u0628\u06A9\u0627\u067E \u0648 \u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0628\u0631 \u0627\u0633\u0627\u0633 \u0627\u06CC\u0646 \u0645\u0646\u0637\u0642\u0647 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u062F.")}>
          <select className={input} value={choice} onChange={(e) => setChoice(e.target.value)}>
            {TZ_PRESETS.map((p) => (<option key={p.value} value={p.value}>{i18nT(p.label)}</option>))}
            <option value={CUSTOM}>{i18nT("\u0633\u0641\u0627\u0631\u0634\u06CC (\u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0646 \u062F\u0633\u062A\u06CC)")}</option>
          </select>
        </Field>
        {choice === CUSTOM && (<Field label={i18nT("\u0646\u0627\u0645 \u0645\u0646\u0637\u0642\u0647 (IANA)")} hint={i18nT("\u0645\u062B\u0627\u0644: Europe/Berlin\u060C America/New_York\u060C Asia/Dubai")}>
            <input className={`${input} ltr`} dir="ltr" placeholder="Asia/Tehran" value={custom} onChange={(e) => setCustom(e.target.value)}/>
          </Field>)}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
        <span className="ltr text-xs text-slate-500" dir="ltr">{i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u0641\u0639\u0644\u06CC:") + " "}{value || "—"}</span>
        <button className="btn btn-sm btn-primary" disabled={busy || !value} onClick={save}>
          {busy && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0645\u0646\u0637\u0642\u0647\u200C\u06CC \u0632\u0645\u0627\u0646\u06CC") + " "}</button>
      </div>
    </div>);
}