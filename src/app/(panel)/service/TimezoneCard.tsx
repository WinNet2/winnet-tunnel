"use client";

import { useState } from "react";
import { saveTimezoneAction } from "@/app/maintenance-actions";
import { Field, Icon, Spinner, useUI } from "@/components/ui";
import { TZ_PRESETS } from "@/lib/maintenance-types";

const input =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none transition focus:border-cyan-400/50";

const CUSTOM = "__custom__";

export default function TimezoneCard({ initial, onSaved }: { initial: string; onSaved?: () => void }) {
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
      notify({ ok: r.ok, error: r.error }, "منطقه‌ی زمانی ذخیره شد");
      onSaved?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass p-5">
      <div className="mb-4 flex items-center gap-2 font-bold">
        <Icon name="service" size={18} className="text-cyan-300" /> منطقه‌ی زمانی
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="انتخاب منطقه" hint="ساعت بکاپ و پاک‌سازی بر اساس این منطقه اجرا می‌شود.">
          <select className={input} value={choice} onChange={(e) => setChoice(e.target.value)}>
            {TZ_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
            <option value={CUSTOM}>سفارشی (وارد کردن دستی)</option>
          </select>
        </Field>
        {choice === CUSTOM && (
          <Field label="نام منطقه (IANA)" hint="مثال: Europe/Berlin، America/New_York، Asia/Dubai">
            <input
              className={`${input} ltr`}
              dir="ltr"
              placeholder="Asia/Tehran"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
          </Field>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
        <span className="ltr text-xs text-slate-500" dir="ltr">انتخاب فعلی: {value || "—"}</span>
        <button className="btn btn-sm btn-primary" disabled={busy || !value} onClick={save}>
          {busy && <Spinner size={14} />} ذخیره منطقه‌ی زمانی
        </button>
      </div>
    </div>
  );
}
