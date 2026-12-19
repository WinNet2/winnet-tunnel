"use client";
import { i18nT } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getOutboundsAction, type OutboundsData } from "@/app/routing-actions";
import { pingExitsAction, type PingRow } from "@/app/exit-actions";
import { Empty, Icon, PageHeader, Spinner, fmtBytes, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import type { PingMode } from "@/lib/routing";
import WarpMasqueModal from "./WarpMasqueModal";
const PER_PAGE = 8;
const PING_ROWS = 10;
const PING_PER_PAGE = PING_ROWS * 2;
const PING_OPTIONS: {
    mode: PingMode;
    label: string;
}[] = [
    { mode: "tcp", label: "TCP" },
    { mode: "http", label: "HTTP" },
    { mode: "real", label: "Real" },
];
const CARD_GRID = "grid grid-cols-[minmax(0,1fr)_4.5rem_8.5rem_5.5rem] items-center gap-2";
export default function OutboundsView() {
    const { toast } = useUI();
    const [d, setD] = useState<OutboundsData | null>(null);
    const [mode, setMode] = useState<PingMode>("real");
    const [rows, setRows] = useState<PingRow[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [page, setPage] = useState(0);
    const [pingPage, setPingPage] = useState(0);
    const [warpOpen, setWarpOpen] = useState(false);
    const inFlight = useRef(false);
    const sortedRows = useMemo(() => {
        if (!rows)
            return null;
        return [...rows].sort((a, b) => {
            const pa = a.ms ?? Number.POSITIVE_INFINITY;
            const pb = b.ms ?? Number.POSITIVE_INFINITY;
            return pa - pb;
        });
    }, [rows]);
    const load = useCallback(async () => {
        if (inFlight.current || document.hidden)
            return;
        inFlight.current = true;
        try {
            const r = await getOutboundsAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        finally {
            inFlight.current = false;
        }
    }, []);
    useEffect(() => {
        void load();
        const t = setInterval(load, 15000);
        const vis = () => { if (!document.hidden) void load(); };
        document.addEventListener("visibilitychange", vis);
        return () => {
            clearInterval(t);
            document.removeEventListener("visibilitychange", vis);
        };
    }, [load]);
    async function ping() {
        setBusy(true);
        try {
            const r = await pingExitsAction(mode);
            if (r.ok && r.data) {
                setRows(r.data);
                setPingPage(0);
            }
            else
                toast("error", r.error ?? i18nT("\u062A\u0633\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(false);
        }
    }
    if (!d)
        return <div className="skeleton h-40"/>;
    if (d.role !== "kharej") {
        return (<div>
        <PageHeader title={i18nT("اوتباندها")}/>
        <Empty icon="link" title={i18nT("\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C (\u0628\u0631\u06CC\u062C) \u0627\u0633\u062A")}/>
      </div>);
    }
    const pages = Math.max(1, Math.ceil(d.bridgeOutbounds.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = d.bridgeOutbounds.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    const pingPages = Math.max(1, Math.ceil((sortedRows?.length ?? 0) / PING_PER_PAGE));
    const pingCur = Math.min(pingPage, pingPages - 1);
    const pingItems = sortedRows?.slice(pingCur * PING_PER_PAGE, pingCur * PING_PER_PAGE + PING_PER_PAGE) ?? [];
    return (<div>
      <PageHeader title={i18nT("اوتباندها")} subtitle={i18nT("\u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C. \u062F\u0631 \u0635\u0641\u062D\u0647 Routing \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u062A\u0631\u0627\u0641\u06CC\u06A9 \u0647\u0631 \u0627\u06CC\u0646\u0628\u0627\u0646\u062F \u0631\u0627 \u0628\u0647 \u06CC\u06A9\u06CC \u0627\u0632 \u0627\u06CC\u0646\u200C\u0647\u0627 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.")}/>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">{i18nT("\u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627\u06CC \u0628\u0631\u06CC\u062C \u2014 \u0634\u0627\u0645\u0644 WARP over MASQUE")}</span>
        <button className="btn btn-primary btn-sm" onClick={() => setWarpOpen(true)}>
          <Icon name="bolt" size={15}/> WARP over MASQUE
        </button>
      </div>

      <section className="glass p-4 sm:p-5">
        {items.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u062E\u0631\u0648\u062C\u06CC\u200C\u0627\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.")}</p>) : (<>
            <SlidePage k={cur}>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {items.map((o) => (<div key={o.tag} className="glass-flat flex flex-col gap-1.5 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                        <Icon name="link" size={14} className="shrink-0 text-cyan-300"/>
                        <span className="truncate">{runtimeT(o.label)}</span>
                      </span>
                      <span className={`badge shrink-0 text-[0.7rem] ${o.enabled ? "badge-ok" : "badge-mute"}`}>{o.enabled ? i18nT("\u0641\u0639\u0627\u0644") : i18nT("\u062E\u0627\u0645\u0648\u0634")}</span>
                    </div>
                    <span className="ltr truncate text-[0.7rem] text-slate-500" dir="ltr">{o.tag}</span>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1" dir="ltr">
                      <span className="min-w-0 flex-1 basis-[7rem] truncate text-[0.7rem] text-slate-400" dir="ltr">{runtimeT(o.detail)}</span>
                      <span className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-0.5 whitespace-nowrap text-[0.68rem] tabular-nums text-slate-300" dir="ltr"
                        title={`${i18nT("ترافیک عبوری از این اوتباند")} — ↑ ${fmtBytes(o.traffic.up)} · ↓ ${fmtBytes(o.traffic.down)} · ${i18nT("سرعت زنده:")} ↑ ${fmtBytes(o.traffic.rateUp)}/s · ↓ ${fmtBytes(o.traffic.rateDown)}/s${o.traffic.aggregated ? ` · ${i18nT("جمع ترافیک اعضای بالانسر")}` : ""}`}>
                        <span className="text-cyan-200">↑ {fmtBytes(o.traffic.up)}</span>
                        <span className="text-emerald-200">↓ {fmtBytes(o.traffic.down)}</span>
                      </span>
                    </div>
                  </div>))}
              </div>
            </SlidePage>
            <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>
          </>)}
      </section>

      <section className="glass mt-4 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-bold">{i18nT("\u062A\u0633\u062A \u067E\u06CC\u0646\u06AF \u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627")}</div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg-tabs text-xs">
              {PING_OPTIONS.map((o) => (<button key={o.mode} type="button" onClick={() => setMode(o.mode)} className="seg-tab flex-1 text-center" data-on={mode === o.mode}>
                  {o.label}
                </button>))}
            </div>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={ping}>
              {busy ? <Spinner size={12}/> : <Icon name="bolt" size={13}/>}{" " + i18nT("\u0634\u0631\u0648\u0639 \u062A\u0633\u062A") + " "}</button>
          </div>
        </div>

        {sortedRows === null ? (<p className="text-xs text-slate-500">{i18nT("\u06CC\u06A9 \u062D\u0627\u0644\u062A \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u0648 \u062A\u0633\u062A \u0631\u0627 \u0634\u0631\u0648\u0639 \u06A9\u0646\u06CC\u062F.")}</p>) : (<>
            <p className="mb-2 text-[0.65rem] text-slate-500">{i18nT("\u0646\u062A\u0627\u06CC\u062C \u0628\u0631 \u0627\u0633\u0627\u0633 \u06A9\u0645\u062A\u0631\u06CC\u0646 \u067E\u06CC\u0646\u06AF \u0645\u0631\u062A\u0628 \u0634\u062F\u0647\u200C\u0627\u0646\u062F")}</p>
            <SlidePage k={pingCur}>
              <div className="grid gap-1.5 sm:grid-cols-2">
              {pingItems.map((r) => (<div key={r.id} className={`${CARD_GRID} rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2`}>
                  <span className="min-w-0 truncate text-xs font-semibold">{r.name}</span>

                  <span className="text-center text-[0.7rem] tabular-nums" dir="ltr">
                    {r.ms !== null ? `${r.ms} ms` : "—"}
                  </span>

                  <span className="min-w-0 truncate text-center text-[0.7rem] tabular-nums" dir="ltr">
                    {r.ip ?? "—"}
                  </span>

                  <span className="flex justify-end">
                    {r.ok ? (<span className="badge badge-ok text-[0.65rem]">{i18nT("\u0645\u0648\u0641\u0642")}</span>) : (<span className="badge badge-bad max-w-full truncate text-[0.65rem]" title={r.error ?? i18nT("\u0646\u0627\u0645\u0648\u0641\u0642")}>
                        {r.error ?? i18nT("\u0646\u0627\u0645\u0648\u0641\u0642")}
                      </span>)}
                  </span>
                </div>))}
              </div>
            </SlidePage>
            {pingPages > 1 && <Pager page={pingCur + 1} pages={pingPages} onChange={(p) => setPingPage(p - 1)}/>}
          </>)} 
      </section>
      <WarpMasqueModal open={warpOpen} onClose={() => setWarpOpen(false)} onChanged={() => void load()}/>
    </div>);
}
