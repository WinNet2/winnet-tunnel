"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getBridgeTimelineAction } from "@/app/timeline-actions";
import type { BridgeTimelineEvent } from "@/lib/bridge-timeline";
import { currentUiLang, i18nT } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { NOTIF_LABEL } from "@/lib/notif-types";
import { Icon, Spinner, timeAgo } from "@/components/ui";

/** خط زمانی واحد رخدادهای CDN، پروتکل، آی‌پی تمیز و گزارش‌های یک بریج. */
export default function BridgeTimeline({ bridgeId, name }: { bridgeId: string; name: string }) {
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState<BridgeTimelineEvent[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);
    const locale = currentUiLang() === "en" ? "en-GB" : "fa-IR";
    const load = useCallback(async () => {
        if (inFlight.current)
            return;
        inFlight.current = true;
        setBusy(true);
        try {
            const r = await getBridgeTimelineAction(bridgeId);
            if (r.ok && r.data) {
                setRows(r.data);
                setError(null);
            }
            else {
                setError(r.error ?? i18nT("بارگذاری خط زمانی ناموفق بود."));
            }
        }
        catch {
            setError(i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            inFlight.current = false;
            setBusy(false);
        }
    }, [bridgeId]);
    useEffect(() => {
        if (!open)
            return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const t = setInterval(() => { if (!document.hidden) void load(); }, 30000);
        return () => clearInterval(t);
    }, [open, load]);
    return (<details className="min-w-0 rounded-xl border border-white/[0.07] bg-black/10" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs text-slate-300">
        <span className="flex min-w-0 items-center gap-2 font-semibold"><Icon name="clock" size={14} className="shrink-0 text-cyan-300"/><span className="break-words">{i18nT("خط زمانی رخدادهای بریج")}</span></span>
        <span className="text-[0.62rem] text-slate-500">{i18nT("آخرین رخدادهای مانیتور، سوئیچ و اتصال")}</span>
      </summary>
      <div className="border-t border-white/[0.06] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-words text-[0.68rem] text-slate-500">{name}</span>
          <button type="button" className="btn btn-ghost btn-sm px-2 py-0.5 text-[0.68rem]" disabled={busy} onClick={() => void load()}>
            {busy ? <Spinner size={12}/> : <Icon name="refresh" size={13}/>}{" " + i18nT("بروزرسانی") + " "}
          </button>
        </div>
        {error && <div className="mb-2 break-words text-xs leading-5 text-rose-300">{runtimeT(error)}</div>}
        {rows === null && !error && <div className="skeleton h-16"/>}
        {rows !== null && rows.length === 0 && <div className="py-3 text-xs leading-6 text-slate-500">{i18nT("هنوز رخدادی برای این بریج ثبت نشده است.")}</div>}
        {rows !== null && rows.length > 0 && (<ol className="space-y-3">
            {rows.map((e) => {
                const when = new Date(e.at);
                const stamp = Number.isNaN(when.getTime()) ? "—" : when.toLocaleString(locale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
                const tone = e.level === "error" ? "bg-rose-400" : e.level === "warn" ? "bg-amber-400" : e.level === "ok" ? "bg-emerald-400" : "bg-cyan-400";
                return (<li key={e.id} className="relative border-s border-white/[0.08] ps-4">
                    <span className={`absolute -start-[5px] top-1.5 h-2.5 w-2.5 rounded-full ${tone}`}/>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="badge badge-mute text-[0.6rem]">{i18nT(NOTIF_LABEL[e.category])}</span>
                      <time className="text-[0.62rem] tabular-nums text-slate-500" dir="ltr" dateTime={e.at} title={timeAgo(e.at)}>{stamp}</time>
                    </div>
                    <div className="mt-1 break-words text-xs leading-6 text-slate-300" dir="auto">{runtimeT(e.message)}</div>
                  </li>);
            })}
          </ol>)}
      </div>
    </details>);
}
