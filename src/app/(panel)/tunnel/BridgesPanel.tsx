"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { addBridgeAction, getBridgesAction, pullBridgeConfigAction, removeBridgeAction, setBridgeCdnAutoUpdateAction, type BridgesData, } from "@/app/bridge-actions";
import { Icon, Spinner, Switch, useUI } from "@/components/ui";
import QuotaBar from "@/components/QuotaBar";
import Pager, { SlidePage } from "@/components/Pager";
import CdnMonitor from "./CdnMonitor";
import CleanIpPicker from "./CleanIpPicker";
import BridgeTimeline from "./BridgeTimeline";
import { onCleanIpsChanged } from "@/lib/clean-sync";
const PER_PAGE = 4;
export default function BridgesPanel() {
    const { notify, confirm, toast } = useUI();
    const [d, setD] = useState<BridgesData | null>(null);
    const [text, setText] = useState("");
    const [busy, setBusy] = useState<string | null>(null);
    const [page, setPage] = useState(0);
    const inFlight = useRef(false);
    const load = useCallback(async () => {
        if (inFlight.current || document.hidden)
            return;
        inFlight.current = true;
        try {
            const r = await getBridgesAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        finally {
            inFlight.current = false;
        }
    }, []);
    useEffect(() => {
        void load();
        const t = setInterval(() => { if (!document.hidden) void load(); }, 5000);
        const vis = () => { if (!document.hidden) void load(); };
        document.addEventListener("visibilitychange", vis);
        return () => {
            clearInterval(t);
            document.removeEventListener("visibilitychange", vis);
        };
    }, [load]);
    useEffect(() => onCleanIpsChanged(() => void load()), [load]);
    if (!d)
        return <div className="skeleton h-40"/>;
    const onBridge = d.role === "kharej";
    async function add() {
        setBusy("add");
        try {
            const r = await addBridgeAction(text);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nT("\u0628\u0631\u06CC\u062C \u0627\u0636\u0627\u0641\u0647 \u0634\u062F"));
            if (r.data)
                setD(r.data);
            if (r.ok)
                setText("");
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function remove(id: string, name: string) {
        const ok = await confirm({ title: i18nTV("\u062D\u0630\u0641 \u0628\u0631\u06CC\u062C \u00AB\u27E60\u27E7\u00BB\u061F", name), body: i18nT("\u0641\u0642\u0637 \u0647\u0645\u06CC\u0646 \u0628\u0631\u06CC\u062C \u0648 \u0645\u0627\u0646\u06CC\u062A\u0648\u0631 \u0648 \u0633\u0648\u0626\u06CC\u0686 \u0622\u0646 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u062F."), okText: i18nT("\u062D\u0630\u0641"), danger: true });
        if (!ok)
            return;
        setBusy("rm" + id);
        try {
            const r = await removeBridgeAction(id);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nT("\u0628\u0631\u06CC\u062C \u062D\u0630\u0641 \u0634\u062F"));
            if (r.data)
                setD(r.data);
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function pullConfig(id: string) {
        setBusy("pull" + id);
        try {
            const r = await pullBridgeConfigAction(id);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, r.note ?? i18nT("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0628\u0647\u200C\u0631\u0648\u0632 \u0634\u062F"));
            if (r.data)
                setD(r.data);
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function toggleAuto(id: string, on: boolean) {
        setBusy("auto" + id);
        try {
            const r = await setBridgeCdnAutoUpdateAction(id, on);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, r.note ?? i18nT("\u062A\u0646\u0638\u06CC\u0645 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"));
            if (r.data)
                setD(r.data);
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    const pages = Math.max(1, Math.ceil(d.bridges.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = d.bridges.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    return (<div className="min-w-0 space-y-4">
      {onBridge && (<div className="glass-flat p-4 sm:p-5">
          <div className="mb-2 flex items-center gap-2 font-bold"><Icon name="link" size={16} className="text-cyan-300"/>{" " + i18nT("\u0627\u0641\u0632\u0648\u062F\u0646 \u0628\u0631\u06CC\u062C \u062C\u062F\u06CC\u062F")}</div>
          <textarea className="field ltr min-h-20" dir="ltr" placeholder="WNT2.eyJ2Ijo0LC..." value={text} onChange={(e) => setText(e.target.value)}/>
          <div className="mt-3 flex justify-end">
            <button className="btn btn-primary" disabled={busy === "add" || !text.trim()} onClick={add}>
              {busy === "add" ? <Spinner /> : <Icon name="plus" size={16}/>}{" " + i18nT("\u0627\u0641\u0632\u0648\u062F\u0646 \u0628\u0631\u06CC\u062C") + " "}</button>
          </div>
        </div>)}

      {d.bridges.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0647\u0646\u0648\u0632 \u0628\u0631\u06CC\u062C\u06CC \u0627\u0636\u0627\u0641\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</p>) : (<>
          <SlidePage k={cur}>
            <div className="min-w-0 space-y-2">
              {items.map((b) => (<details key={b.id} className="glass group min-w-0 max-w-full overflow-hidden p-4">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
                    <span className="flex items-center gap-2">
                      <Icon name="link" size={16} className="text-violet-300"/>
                      <span className="font-bold">{i18nT("\u062A\u0627\u0646\u0644 -") + " "}{b.name}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="badge badge-mute">{b.paths}{" " + i18nT("\u0645\u0633\u06CC\u0631")}</span>
                      {b.portalRevoked ? (<span className="badge badge-bad"><span className="dot"/>{i18nT("\u0628\u0627\u0637\u0644\u200C\u0634\u062F\u0647 \u062F\u0631 \u067E\u0648\u0631\u062A\u0627\u0644")}</span>) : (<span className={`badge ${b.live ? "badge-ok" : "badge-mute"}`}><span className="dot"/>{b.live ? i18nT("\u0632\u0646\u062F\u0647") : i18nT("\u0628\u062F\u0648\u0646 \u0622\u0645\u0627\u0631")}</span>)}
                    </span>
                  </summary>
                  <div className="mt-4 min-w-0 space-y-4 border-t border-white/[0.06] pt-4">
                    {onBridge && (<div className="glass-flat flex flex-wrap items-center justify-between gap-3 p-3">
                        <button className="btn btn-sm" disabled={!!busy} onClick={() => pullConfig(b.id)}>
                          {busy === "pull" + b.id ? <Spinner size={14}/> : <Icon name="refresh" size={14}/>}{" " + i18nT("\u0627\u067E\u062F\u06CC\u062A \u062A\u0646\u0638\u06CC\u0645\u0627\u062A CDN \u0648 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0627\u0632 \u067E\u0648\u0631\u062A\u0627\u0644") + " "}</button>
                        <div className="flex items-center gap-2 text-sm text-slate-300">
                          <span>{i18nT("\u0627\u067E\u062F\u06CC\u062A \u062E\u0648\u062F\u06A9\u0627\u0631")}</span>
                          <Switch checked={!!d.autoUpdate?.[b.id]} label={i18nT("\u0627\u067E\u062F\u06CC\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0632 \u067E\u0648\u0631\u062A\u0627\u0644")} onChange={(v) => toggleAuto(b.id, v)}/>
                        </div>
                      </div>)}
                    <CdnMonitor b={b} variant="page" onData={setD} readOnly={onBridge}/>
                    {onBridge && <CleanIpPicker b={b} onData={setD}/>}
                    <BridgeTimeline bridgeId={b.id} name={b.name}/>
                    {b.quota && (<QuotaBar usedBytes={b.quota.usedBytes} limitGb={b.quota.limitGb}/>)}
                    {onBridge && (<div className="flex justify-end">
                        <button className="btn btn-danger btn-sm" disabled={!!busy} onClick={() => remove(b.id, b.name)}>
                          {busy === "rm" + b.id ? <Spinner size={14}/> : <Icon name="trash" size={14}/>}{" " + i18nT("\u062D\u0630\u0641 \u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C") + " "}</button>
                      </div>)}
                  </div>
                </details>))}
            </div>
          </SlidePage>
          {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
        </>)}
    </div>);
}
