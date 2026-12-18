"use client";
import { i18nT } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { applyAction, clearLogsAction, logsAction, serviceControlAction } from "@/app/actions";
import { getMaintenanceAction } from "@/app/maintenance-actions";
import { CopyButton, Icon, PageHeader, Spinner, timeAgo, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import MaintenancePanel from "./MaintenancePanel";
import TimezoneCard from "./TimezoneCard";
import UpdatePanel from "./UpdatePanel";
type Logs = NonNullable<Awaited<ReturnType<typeof logsAction>>["data"]>;
type Tab = "events" | "journal" | "config" | "maint" | "update";
export default function ServiceView() {
    const { notify, confirm, toast } = useUI();
    const [d, setD] = useState<Logs | null>(null);
    const [tz, setTz] = useState<string | null>(null);
    const [tab, setTab] = useState<Tab>("events");
    const [busy, setBusy] = useState<string | null>(null);
    const [evPage, setEvPage] = useState(0);
    const load = useCallback(async () => {
        try {
            const r = await logsAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        catch {
            toast("error", i18nT("\u062F\u0631\u06CC\u0627\u0641\u062A \u0644\u0627\u06AF \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
        }
    }, [toast]);
    const loadTz = useCallback(async () => {
        const r = await getMaintenanceAction();
        if (r.ok && r.data)
            setTz(r.data.timezone.tz);
    }, []);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        void loadTz();
    }, [load, loadTz]);
    async function ctl(act: "start" | "stop" | "restart") {
        if (act === "stop" && !(await confirm({ title: i18nT("\u062A\u0648\u0642\u0641 Xray\u061F"), body: i18nT("\u062A\u0645\u0627\u0645 \u062A\u0627\u0646\u0644\u200C\u0647\u0627 \u062A\u0627 \u0634\u0631\u0648\u0639 \u062F\u0648\u0628\u0627\u0631\u0647 \u0642\u0637\u0639 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."), okText: i18nT("\u062A\u0648\u0642\u0641"), danger: true })))
            return;
        setBusy(act);
        try {
            notify(await serviceControlAction(act), act === "stop" ? i18nT("\u0645\u062A\u0648\u0642\u0641 \u0634\u062F") : i18nT("Xray \u0627\u062C\u0631\u0627 \u0634\u062F"));
            await load();
        }
        finally {
            setBusy(null);
        }
    }
    const tabs: [
        Tab,
        string
    ][] = [
        ["events", i18nT("\u0631\u0648\u06CC\u062F\u0627\u062F\u0647\u0627")],
        ["journal", i18nT("\u0644\u0627\u06AF Xray")],
        ["config", i18nT("\u06A9\u0627\u0646\u0641\u06CC\u06AF \u062A\u0648\u0644\u06CC\u062F\u0634\u062F\u0647")],
        ["maint", i18nT("\u0628\u06A9\u0627\u067E\u060C \u062A\u0644\u06AF\u0631\u0627\u0645 \u0648 \u0644\u0627\u06AF")],
        ["update", i18nT("\u0628\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC")],
    ];
    const EV_PER = 15;
    const evPages = Math.max(1, Math.ceil((d?.events.length ?? 0) / EV_PER));
    const evCur = Math.min(evPage, evPages - 1);
    const evItems = d ? d.events.slice(evCur * EV_PER, evCur * EV_PER + EV_PER) : [];
    return (<div>
      <PageHeader title={i18nT("\u0633\u0631\u0648\u06CC\u0633 \u0648 \u0644\u0627\u06AF")} subtitle={i18nT("\u06A9\u0646\u062A\u0631\u0644 Xray\u060C \u0644\u0627\u06AF\u200C\u0647\u0627\u060C \u0628\u06A9\u0627\u067E \u0648 \u0632\u0645\u0627\u0646\u200C\u0628\u0646\u062F\u06CC\u200C\u0647\u0627.")}/>

      <div className="glass mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <div className={`grid h-12 w-12 place-items-center rounded-2xl border border-white/10 ${d?.info.active ? "bg-emerald-400/10 text-emerald-300" : "bg-white/5 text-slate-400"}`}>
            <Icon name="power" size={22}/>
          </div>
          <div>
            <div className="flex items-center gap-2 font-bold">
              Xray-core{" "}
              {d &&
            (d.info.active ? (<span className="badge badge-ok"><span className="dot dot-live"/>{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627")}</span>) : (<span className="badge badge-mute"><span className="dot"/>{d.info.live ? i18nT("\u0645\u062A\u0648\u0642\u0641") : i18nT("\u0646\u0635\u0628 \u0646\u06CC\u0633\u062A")}</span>))}
            </div>
            <div className="ltr mt-1 text-xs text-slate-500" dir="ltr">
              {d?.info.version || "—"} {d?.info.uptime ? `· since ${d.info.uptime}` : ""}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm" disabled={!!busy} onClick={() => ctl("restart")}>
            {busy === "restart" ? <Spinner size={14}/> : <Icon name="refresh" size={15}/>}{" " + i18nT("\u0627\u0639\u0645\u0627\u0644 \u0648 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A") + " "}</button>
          <button className="btn btn-sm btn-danger" disabled={!!busy} onClick={() => ctl("stop")}>
            <Icon name="power" size={15}/>{" " + i18nT("\u062A\u0648\u0642\u0641") + " "}</button>
          <button className="btn btn-sm" disabled={!!busy} onClick={async () => {
            setBusy("apply");
            try {
                notify(await applyAction(), i18nT("\u0627\u0639\u0645\u0627\u0644 \u0634\u062F"));
                await load();
            }
            finally {
                setBusy(null);
            }
        }}>
            {busy === "apply" ? <Spinner size={14}/> : <Icon name="bolt" size={15}/>}{" " + i18nT("\u0627\u0639\u0645\u0627\u0644 \u0645\u062C\u062F\u062F") + " "}</button>
        </div>
      </div>

      <div className="mb-6">
        {tz !== null && <TimezoneCard initial={tz} onSaved={loadTz}/>}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="glass-flat inline-flex flex-wrap p-1 text-sm">
          {tabs.map(([k, l]) => (<button key={k} onClick={() => setTab(k)} className={`rounded-[10px] px-4 py-1.5 transition ${tab === k ? "bg-white/10 font-bold" : "text-slate-400 hover:text-slate-200"}`}>
              {l}
            </button>))}
        </div>
        {(tab === "events" || tab === "journal" || tab === "config") && (<div className="flex gap-2">
            <button className="btn btn-sm" onClick={load}>
              <Icon name="refresh" size={15}/>{" " + i18nT("\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
            {tab === "events" && (<button className="btn btn-sm btn-danger" onClick={async () => {
                    if (!(await confirm({ title: i18nT("\u067E\u0627\u06A9 \u06A9\u0631\u062F\u0646 \u0644\u0627\u06AF\u200C\u0647\u0627\u061F"), body: i18nT("\u062A\u0627\u0631\u06CC\u062E\u0686\u0647 \u0631\u0648\u06CC\u062F\u0627\u062F\u0647\u0627 \u0648 \u067E\u0631\u0648\u0628\u200C\u0647\u0627 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u062F."), okText: i18nT("\u067E\u0627\u06A9 \u06A9\u0646"), danger: true })))
                        return;
                    notify(await clearLogsAction(), i18nT("\u067E\u0627\u06A9 \u0634\u062F"));
                    await load();
                }}>
                <Icon name="trash" size={15}/>{" " + i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC") + " "}</button>)}
          </div>)}
      </div>

      {tab === "update" ? (<UpdatePanel />) : tab === "maint" ? (<MaintenancePanel />) : !d ? (<div className="skeleton h-64"/>) : tab === "events" ? (<>
          <SlidePage k={evCur}>
            <div className="glass divide-y divide-white/[0.06] overflow-hidden">
              {d.events.length === 0 && <div className="p-8 text-center text-sm text-slate-500">{i18nT("\u0631\u0648\u06CC\u062F\u0627\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</div>}
              {evItems.map((e) => (<div key={e.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                  <span className={`dot mt-2 shrink-0 ${e.level === "error" ? "text-rose-400" : e.level === "warn" ? "text-amber-400" : e.level === "ok" ? "text-emerald-400" : "text-cyan-300"}`}/>
                  <span className="badge badge-mute shrink-0">{e.scope}</span>
                  <span className="flex-1 whitespace-pre-line break-words leading-7 text-slate-300">{e.message}</span>
                  <span className="shrink-0 pt-0.5 text-xs text-slate-500">{timeAgo(e.at)}</span>
                </div>))}
            </div>
          </SlidePage>
          <Pager page={evCur + 1} pages={evPages} onChange={(p) => setEvPage(p - 1)}/>
        </>) : tab === "journal" ? (<pre className="code max-h-[32rem]">{d.journal || (d.info.live ? i18nT("\u0644\u0627\u06AF\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.") : i18nT("Xray \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0627\u0634\u06CC\u0646 \u0646\u0635\u0628 \u0646\u06CC\u0633\u062A."))}</pre>) : (<div>
          <div className="mb-2 flex justify-end">
            <CopyButton text={d.config} label={i18nT("\u06A9\u067E\u06CC \u06A9\u0627\u0646\u0641\u06CC\u06AF")}/>
          </div>
          <pre className="code max-h-[34rem]">{d.config}</pre>
          <p className="mt-2 text-xs text-slate-500">{i18nT("UUID\u0647\u0627 \u0628\u0631\u0627\u06CC \u0627\u0645\u0646\u06CC\u062A \u0645\u062E\u0641\u06CC \u0634\u062F\u0647\u200C\u0627\u0646\u062F.")}</p>
        </div>)}
    </div>);
}
