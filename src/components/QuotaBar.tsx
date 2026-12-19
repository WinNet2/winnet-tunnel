"use client";
import { i18nT } from "@/lib/i18n";
import { fmtBytes } from "./ui";
import { quotaLevel, quotaPercent } from "@/lib/quota-view";

/** نمایش نوار مصرف ترافیک؛ فقط خواندنی است و تغییری در سقف/شمارنده اعمال نمی‌کند. */
export default function QuotaBar({ usedBytes, limitGb, className = "" }: {
  usedBytes: number;
  limitGb: number;
  className?: string;
}) {
  if (!limitGb || limitGb <= 0) return null;
  const pct = quotaPercent(usedBytes, limitGb) ?? 0;
  const level = quotaLevel(usedBytes, limitGb);
  const tone = level === 2 ? "bg-rose-400" : level === 1 ? "bg-amber-400" : "bg-cyan-400";
  return (<div className={`min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 ${className}`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <span className="font-medium text-slate-300">{i18nT("مصرف ترافیک")}</span>
        <span className="text-[0.68rem] tabular-nums text-slate-400" dir="ltr">{fmtBytes(usedBytes)} / {limitGb} GB · {Math.round(pct)}%</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full transition-all ${tone}`} style={{ width: `${pct}%` }}/>
      </div>
      {level === 2 && (<div className="mt-1.5 text-[0.65rem] text-rose-300">{i18nT("سقف ترافیک پر شده است")}</div>)}
    </div>);
}
