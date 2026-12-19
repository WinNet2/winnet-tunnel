"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { checkUpdatesAction, getUpdatePanelAction, startUpdateAction, type UpdatePanelData } from "@/app/update-actions";
import { Icon, Spinner, timeAgo, useUI } from "@/components/ui";
import type { UpdateJobStep } from "./update-types";
const stepIcon: Record<string, string> = {
    pending: "○",
    running: "◔",
    ok: "✓",
    error: "✕",
};
export default function UpdatePanel() {
    const { toast, confirm } = useUI();
    const [d, setD] = useState<UpdatePanelData | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [gone, setGone] = useState(false);
    const prevStatus = useRef<string | null>(null);
    const load = useCallback(async () => {
        try {
            const r = await getUpdatePanelAction();
            if (r.ok && r.data) {
                setD(r.data);
                setGone(false);
                const st = r.data.job?.status ?? null;
                if ((prevStatus.current === "running" || prevStatus.current === "restarting") && st === "done") {
                    toast("ok", r.data.job?.kind === "panel" ? i18nT("\u067E\u0646\u0644 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F") : i18nT("\u0647\u0633\u062A\u0647\u200C\u06CC Xray \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F"));
                }
                prevStatus.current = st;
            }
        }
        catch {
            // During a panel restart requests fail for a few seconds; keep polling.
            setGone(true);
        }
    }, [toast]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);
    const live = !!d && (d.job?.status === "running" || d.job?.status === "restarting");
    useEffect(() => {
        if (!live && !gone)
            return;
        const t = setInterval(() => void load(), live ? 1500 : 2500);
        return () => clearInterval(t);
    }, [live, gone, load]);
    useEffect(() => {
        if (live || gone)
            return;
        const t = setInterval(() => { if (!document.hidden) void load(); }, 15000);
        const vis = () => { if (!document.hidden) void load(); };
        document.addEventListener("visibilitychange", vis);
        return () => {
            clearInterval(t);
            document.removeEventListener("visibilitychange", vis);
        };
    }, [live, gone, load]);
    async function check() {
        setBusy("check");
        try {
            const r = await checkUpdatesAction();
            if (r.ok && r.data)
                setD(r.data);
            else
                toast("error", r.error ?? i18nT("\u0628\u0631\u0631\u0633\u06CC \u0622\u067E\u062F\u06CC\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
        }
        catch {
            toast("error", i18nT("\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function run(kind: "panel" | "xray") {
        const ok = await confirm({
            title: kind === "panel" ? i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644\u061F") : i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0647\u0633\u062A\u0647\u200C\u06CC Xray\u061F"),
            body: kind === "panel"
                ? i18nT("\u0633\u0648\u0631\u0633 \u062C\u062F\u06CC\u062F \u0627\u0632 GitHub \u062F\u0631\u06CC\u0627\u0641\u062A\u060C \u0628\u06CC\u0644\u062F \u0648 \u0633\u067E\u0633 \u067E\u0646\u0644 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0645\u06CC\u200C\u0634\u0648\u062F. \u0686\u0646\u062F \u062B\u0627\u0646\u06CC\u0647 \u0627\u062A\u0635\u0627\u0644 \u067E\u0646\u0644 \u0642\u0637\u0639 \u0645\u06CC\u200C\u0634\u0648\u062F.") : i18nT("\u0628\u0627\u06CC\u0646\u0631\u06CC \u062C\u062F\u06CC\u062F \u062F\u0627\u0646\u0644\u0648\u062F\u060C \u062A\u0633\u062A \u0648 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B Xray \u06CC\u06A9 \u0628\u0627\u0631 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0645\u06CC\u200C\u0634\u0648\u062F \u062A\u0627 \u0646\u0633\u062E\u0647\u200C\u06CC \u062C\u062F\u06CC\u062F \u0628\u0627\u0644\u0627 \u0628\u06CC\u0627\u06CC\u062F."),
            okText: i18nT("\u0634\u0631\u0648\u0639 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC"),
        });
        if (!ok)
            return;
        setBusy(kind);
        try {
            const r = await startUpdateAction(kind);
            if (!r.ok)
                return toast("error", r.error ?? i18nT("\u0634\u0631\u0648\u0639 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
            if (r.data)
                setD(r.data);
        }
        catch {
            toast("error", i18nT("\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    if (!d)
        return <div className="skeleton h-64"/>;
    const { info, job } = d;
    const running = !!job && (job.status === "running" || job.status === "restarting");
    const later = (v: string | null) => (v ? <span className="ltr" dir="ltr">{v}</span> : <span className="text-slate-500">—</span>);
    return (<div className="space-y-4">
      <div className="glass p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold">
            <Icon name="refresh" size={18} className="text-cyan-300"/>{" " + i18nT("\u0628\u0631\u0631\u0633\u06CC \u0646\u0633\u062E\u0647\u200C\u0647\u0627 \u0648 \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC") + " "}</div>
          <button className="btn btn-sm" disabled={busy === "check" || running} onClick={check}>
            {busy === "check" ? <Spinner size={14}/> : <Icon name="refresh" size={15}/>}{" " + i18nT("\u0628\u0631\u0631\u0633\u06CC \u0622\u067E\u062F\u06CC\u062A") + " "}</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="glass-flat p-4">
            <div className="mb-2 flex items-center justify-between">
              <b>{i18nT("\u067E\u0646\u0644 WinNet Tunnel")}</b>
              {info.panel.hasUpdate ? <span className="badge badge-ok">{i18nT("\u0646\u0633\u062E\u0647 \u062C\u062F\u06CC\u062F")}</span> : <span className="badge badge-mute">{i18nT("\u0628\u0647\u200C\u0631\u0648\u0632")}</span>}
            </div>
            <div className="text-sm text-slate-300">{i18nT("\u0646\u0635\u0628\u200C\u0634\u062F\u0647:") + " "}{later(info.panel.current)}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-slate-300">
              <span>{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u0646\u0633\u062E\u0647:")}</span>{later(info.panel.latest)}
              {info.panel.url && (<a className="text-cyan-300 hover:underline" href={info.panel.url} target="_blank" rel="noreferrer">GitHub</a>)}
            </div>
            {info.panel.error && <div className="mt-1 text-xs text-amber-300">{i18nT("\u062E\u0637\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC:") + " "}{info.panel.error}</div>}
            <button className="btn btn-sm btn-primary mt-3" disabled={!!busy || running || !info.live || !info.panel.hasUpdate} onClick={() => run("panel")}>
              {busy === "panel" ? <Spinner size={14}/> : <Icon name="bolt" size={15}/>}{" " + i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644") + " "}</button>
          </div>
          <div className="glass-flat p-4">
            <div className="mb-2 flex items-center justify-between">
              <b>{i18nT("\u0647\u0633\u062A\u0647\u200C\u06CC Xray Core")}</b>
              {info.xray.hasUpdate ? <span className="badge badge-ok">{i18nT("\u0646\u0633\u062E\u0647 \u062C\u062F\u06CC\u062F")}</span> : <span className="badge badge-mute">{i18nT("\u0628\u0647\u200C\u0631\u0648\u0632")}</span>}
            </div>
            <div className="text-sm text-slate-300">{i18nT("\u0646\u0635\u0628\u200C\u0634\u062F\u0647:") + " "}{later(info.xray.current || null)}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-slate-300">
              <span>{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u0646\u0633\u062E\u0647:")}</span>{later(info.xray.latest)}
              {info.xray.url && (<a className="text-cyan-300 hover:underline" href={info.xray.url} target="_blank" rel="noreferrer">GitHub</a>)}
            </div>
            {info.xray.error && <div className="mt-1 text-xs text-amber-300">{i18nT("\u062E\u0637\u0627\u06CC \u0628\u0631\u0631\u0633\u06CC:") + " "}{info.xray.error}</div>}
            <button className="btn btn-sm btn-primary mt-3" disabled={!!busy || running || !info.live || !info.xray.hasUpdate} onClick={() => run("xray")}>
              {busy === "xray" ? <Spinner size={14}/> : <Icon name="bolt" size={15}/>}{" " + i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC Xray") + " "}</button>
          </div>
        </div>
        <div className="mt-3 text-xs text-slate-500">
          {info.checkedAt ? i18nTV("\u0622\u062E\u0631\u06CC\u0646 \u0628\u0631\u0631\u0633\u06CC: \u27E60\u27E7", timeAgo(info.checkedAt)) : i18nT("\u0647\u0646\u0648\u0632 \u0628\u0631\u0631\u0633\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}{" " + i18nT("\u00B7 \u0628\u0631\u0631\u0633\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0647\u0631 \u06F6 \u0633\u0627\u0639\u062A \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u062F\u0631 \u0635\u0648\u0631\u062A \u0648\u062C\u0648\u062F \u0646\u0633\u062E\u0647\u200C\u06CC \u062C\u062F\u06CC\u062F \u0646\u0648\u062A\u06CC\u0641 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.") + " "}{!info.live && i18nT(" (\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634: \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0641\u0642\u0637 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u0648\u0627\u0642\u0639\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.)")}
        </div>
      </div>

      {job && (<div className="glass p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold">
              {job.kind === "panel" ? i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u067E\u0646\u0644") : i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC Xray")}:
              <span className="ltr mr-1" dir="ltr"> {job.fromVersion || "?"} → {job.toVersion || "?"}</span>
            </div>
            <span className={`badge ${job.status === "error" ? "badge-bad" : job.status === "done" ? "badge-ok" : "badge-mute"}`}>
              {job.status === "running" ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0627\u062C\u0631\u0627") : job.status === "restarting" ? i18nT("\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A") : job.status === "done" ? i18nT("\u062A\u0645\u0627\u0645 \u0634\u062F") : i18nT("\u062E\u0637\u0627")}
            </span>
          </div>
          <ol className="space-y-2">
            {job.steps.map((s: UpdateJobStep) => (<li key={s.key} className="flex items-start gap-2 text-sm">
                <span className={`inline-grid h-5 w-5 shrink-0 place-items-center rounded-full border text-xs ${s.status === "ok" ? "border-emerald-400/50 text-emerald-300" : s.status === "error" ? "border-rose-400/50 text-rose-300" : s.status === "running" ? "border-cyan-400/60 text-cyan-300" : "border-white/15 text-slate-500"}`}>
                  {s.status === "running" ? <Spinner size={13}/> : stepIcon[s.status]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className={s.status === "pending" ? "text-slate-500" : "text-slate-200"}>{runtimeT(s.title)}</div>
                  {s.detail && <div className="mt-0.5 whitespace-pre-line break-words text-xs text-slate-500">{runtimeT(s.detail)}</div>}
                </div>
              </li>))}
          </ol>
          {job.error && <div className="mt-3 whitespace-pre-line break-words rounded-lg bg-rose-500/10 p-3 text-xs leading-6 text-rose-300"><div className="mb-1 font-bold">{i18nT("\u0639\u0644\u062A \u062E\u0637\u0627")}</div>{runtimeT(job.error)}</div>}
          {job.status === "restarting" && (<div className="mt-3 text-sm text-cyan-300">{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u067E\u0646\u0644... \u0635\u0641\u062D\u0647 \u062A\u0627 \u0686\u0646\u062F \u062B\u0627\u0646\u06CC\u0647 \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u0628\u0627\u0634\u062F.")}</div>)}
          {job.finishedAt && <div className="mt-2 text-xs text-slate-500">{i18nT("\u067E\u0627\u06CC\u0627\u0646:") + " "}{timeAgo(job.finishedAt)}</div>}
        </div>)}
    </div>);
}
