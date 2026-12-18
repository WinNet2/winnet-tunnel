"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { clearCleanIpsAction, deleteCleanIpAction, getCleanIpsAction, getScanProgressAction, pingCleanIpsAction, startScanAction, type ScanProgressView, } from "@/app/clean-ips-actions";
import { Empty, Icon, PageHeader, Spinner, useUI } from "@/components/ui";
import { CDNS, CDN_LABEL, PROTOS, PROTO_LABEL, type Cdn, type Proto } from "@/lib/types";
import type { PingMode } from "@/lib/routing";
const COUNT_OPTS = [20, 50, 100, 200];
const PING_OPTIONS: {
    mode: PingMode;
    label: string;
}[] = [
    { mode: "tcp", label: "TCP" },
    { mode: "http", label: "HTTP" },
    { mode: "real", label: "Real" },
];
/** گرید کارت‌های تست پینگ: IP سمت راست ثابت، پینگ وسط ثابت، وضعیت سمت چپ */
const PING_CARD_GRID = "grid grid-cols-[minmax(0,1fr)_5rem_minmax(0,1fr)] items-center gap-2";
interface Item {
    ip: string;
    latencyMs: number | null;
    code: number | null;
    okAt: number;
}
interface PingRow {
    ip: string;
    ok: boolean;
    ms: number | null;
    code: number;
    error?: string;
}
export default function CleanIpsView() {
    const { toast, confirm } = useUI();
    const [role, setRole] = useState<"iran" | "kharej" | null>(null);
    const [bridges, setBridges] = useState<{
        id: string;
        name: string;
    }[]>([]);
    const [items, setItems] = useState<Item[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [bridgeId, setBridgeId] = useState("");
    const [cdn, setCdn] = useState<Cdn>("cloudflare");
    const [proto, setProto] = useState<Proto>("ws");
    const [count, setCount] = useState<number>(50);
    const [jobId, setJobId] = useState<string | null>(null);
    const [progress, setProgress] = useState<ScanProgressView | null>(null);
    const [pingMode, setPingMode] = useState<PingMode>("real");
    const [pingRows, setPingRows] = useState<PingRow[] | null>(null);
    const [pingBusy, setPingBusy] = useState(false);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const busy = !!progress?.running;
    const load = useCallback(async (keepBridge = false) => {
        const r = await getCleanIpsAction(cdn, proto);
        if (!r.ok || !r.data) {
            toast("error", r.error ?? i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
            return;
        }
        setRole(r.data.role);
        setBridges(r.data.bridges);
        setItems(r.data.items);
        setLoaded(true);
        if (r.data.bridges.length && (!keepBridge || !bridgeId)) {
            setBridgeId((prev) => (r.data!.bridges.some((b) => b.id === prev) ? prev : r.data!.bridges[0].id));
        }
    }, [cdn, proto, bridgeId, toast]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cdn, proto]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPingRows(null);
    }, [cdn, proto]);
    useEffect(() => {
        if (!jobId)
            return;
        const tick = async () => {
            const r = await getScanProgressAction(jobId);
            if (!r.ok || !r.data)
                return;
            setProgress(r.data);
            if (r.data.done) {
                if (pollRef.current) {
                    clearInterval(pollRef.current);
                    pollRef.current = null;
                }
                setJobId(null);
                if (r.data.error)
                    toast("error", r.data.error);
                else
                    toast("ok", i18nTV("\u0627\u0633\u06A9\u0646 \u062A\u0645\u0627\u0645 \u0634\u062F\u061B \u27E60\u27E7 \u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u067E\u06CC\u062F\u0627 \u0648 \u062B\u0628\u062A \u0634\u062F.", r.data.passed));
                await load(true);
            }
        };
        void tick();
        pollRef.current = setInterval(tick, 1500);
        return () => {
            if (pollRef.current) {
                clearInterval(pollRef.current);
                pollRef.current = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jobId]);
    async function start() {
        if (!bridgeId) {
            toast("error", i18nT("\u0628\u0631\u06CC\u062C \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F."));
            return;
        }
        const r = await startScanAction(bridgeId, cdn, proto, count);
        if (!r.ok || !r.jobId) {
            toast("error", r.error ?? i18nT("\u0634\u0631\u0648\u0639 \u0627\u0633\u06A9\u0646 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
            return;
        }
        setProgress(null);
        setJobId(r.jobId);
    }
    async function ping() {
        setPingBusy(true);
        try {
            const r = await pingCleanIpsAction(cdn, proto, pingMode);
            if (r.ok && r.data) {
                setPingRows(r.data);
                await load(true);
            }
            else
                toast("error", r.error ?? i18nT("\u062A\u0633\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setPingBusy(false);
        }
    }
    async function removeItem(ip: string) {
        const r = await deleteCleanIpAction(ip, cdn, proto);
        if (r.ok) {
            toast("ok", i18nT("IP \u062D\u0630\u0641 \u0634\u062F."), 2000);
            await load(true);
        }
        else {
            toast("error", i18nT("\u062D\u0630\u0641 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
        }
    }
    async function clearAll() {
        const ok = await confirm({
            title: i18nT("\u062D\u0630\u0641 \u0647\u0645\u0647\u200C\u06CC \u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627\u06CC \u062A\u0645\u06CC\u0632\u061F"),
            body: i18nTV("\u0647\u0645\u0647\u200C\u06CC \u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627\u06CC \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647 \u0628\u0631\u0627\u06CC \u27E60\u27E7 \u00B7 \u27E61\u27E7 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.", CDN_LABEL[cdn], PROTO_LABEL[proto]),
            okText: i18nT("\u062D\u0630\u0641"),
            danger: true,
        });
        if (!ok)
            return;
        const r = await clearCleanIpsAction(cdn, proto);
        if (r.ok) {
            toast("ok", i18nT("\u067E\u0627\u06A9 \u0634\u062F."));
            await load(true);
        }
        else
            toast("error", i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
    }
    if (!loaded)
        return <div className="skeleton h-40"/>;
    if (role !== "kharej") {
        return (<div>
        <PageHeader title={i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u06A9\u0644\u0648\u062F\u0641\u0644\u0631")}/>
        <Empty icon="shield" title={i18nT("\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C (\u0628\u0631\u06CC\u062C) \u0627\u0633\u062A")} body={i18nT("\u0627\u0633\u06A9\u0646\u0631 \u0628\u0627\u06CC\u062F \u0627\u0632 \u0633\u0645\u062A \u0628\u0631\u06CC\u062C \u0627\u062C\u0631\u0627 \u0634\u0648\u062F \u062A\u0627 \u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627 \u0627\u0632 \u0647\u0645\u0627\u0646 \u0646\u0642\u0637\u0647\u200C\u06CC \u062E\u0631\u0648\u062C\u06CC \u062A\u0633\u062A \u0634\u0648\u0646\u062F.")}/>
      </div>);
    }
    if (!bridges.length) {
        return (<div>
        <PageHeader title={i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u06A9\u0644\u0648\u062F\u0641\u0644\u0631")}/>
        <Empty icon="shield" title={i18nT("\u0647\u06CC\u0686 \u0628\u0631\u06CC\u062C\u06CC \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F")} body={i18nT("\u0627\u0628\u062A\u062F\u0627 \u0627\u0632 \u0635\u0641\u062D\u0647\u200C\u06CC \u00AB\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u06CC\u062C\u00BB \u06CC\u06A9 Bundle \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.")}/>
      </div>);
    }
    const percent = progress ? Math.min(100, Math.round((progress.tested / Math.max(1, progress.count)) * 100)) : 0;
    const sortedPing = pingRows
        ? [...pingRows].sort((a, b) => (a.ms ?? Number.POSITIVE_INFINITY) - (b.ms ?? Number.POSITIVE_INFINITY))
        : null;
    return (<div>
      <PageHeader title={i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u06A9\u0644\u0648\u062F\u0641\u0644\u0631")} subtitle={i18nT("\u0627\u0632 \u0628\u0627\u0632\u0647\u200C\u0647\u0627\u06CC \u0631\u0633\u0645\u06CC IP \u06A9\u0644\u0648\u062F\u0641\u0644\u0631 \u0648 \u0622\u0631\u0648\u0627\u0646 \u0646\u0645\u0648\u0646\u0647\u200C\u06AF\u06CC\u0631\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0647\u0631 \u0622\u06CC\u200C\u067E\u06CC \u0628\u0627 \u062A\u0633\u062A \u0648\u0627\u0642\u0639\u06CC \u0627\u0632 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0628\u0631\u06CC\u062C \u0628\u0631\u0631\u0633\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0641\u0642\u0637 \u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627\u06CC \u0648\u0627\u0642\u0639\u0627\u064B \u0633\u0627\u0644\u0645 \u062B\u0628\u062A \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")}/>

      <div className="space-y-4">
        <section className="glass p-4 sm:p-5">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto]">
            <Field label={i18nT("\u0628\u0631\u06CC\u062C")}>
              <select className="field h-10 w-full" value={bridgeId} onChange={(e) => setBridgeId(e.target.value)} disabled={busy}>
                {bridges.map((b) => (<option key={b.id} value={b.id}>
                    {b.name}
                  </option>))}
              </select>
            </Field>
            <Field label="CDN">
              <select className="field h-10 w-full" value={cdn} onChange={(e) => setCdn(e.target.value as Cdn)} disabled={busy}>
                {CDNS.map((c) => (<option key={c} value={c}>
                    {CDN_LABEL[c]}
                  </option>))}
              </select>
            </Field>
            <Field label={i18nT("\u067E\u0631\u0648\u062A\u06A9\u0644")}>
              <select className="field h-10 w-full" value={proto} onChange={(e) => setProto(e.target.value as Proto)} disabled={busy}>
                {PROTOS.map((p) => (<option key={p} value={p}>
                    {PROTO_LABEL[p]}
                  </option>))}
              </select>
            </Field>
            <Field label={i18nT("\u062A\u0639\u062F\u0627\u062F \u0622\u06CC\u200C\u067E\u06CC")}>
              <select className="field h-10 w-full" value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={busy}>
                {COUNT_OPTS.map((n) => (<option key={n} value={n}>
                    {n}
                  </option>))}
              </select>
            </Field>
            <div>
              <button className="btn btn-primary h-10 w-full" disabled={busy || !bridgeId} onClick={start}>
                {busy ? <Spinner size={14}/> : <Icon name="shield" size={14}/>}
                {busy ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0627\u0633\u06A9\u0646...") : i18nT("\u0634\u0631\u0648\u0639 \u0627\u0633\u06A9\u0646")}
              </button>
            </div>
          </div>

          {progress && (<div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between text-xs text-slate-400">
                <span>{" " + i18nT("\u062A\u0633\u062A") + " "}{progress.tested} / {progress.count}
                </span>
                <span className={progress.passed > 0 ? "text-emerald-300" : "text-slate-500"}>
                  {progress.passed}{" " + i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u067E\u06CC\u062F\u0627 \u0634\u062F") + " "}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-indigo-400 transition-all duration-300" style={{ width: `${percent}%` }}/>
              </div>
            </div>)}
        </section>

        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold">{" " + i18nT("\u062A\u0639\u062F\u0627\u062F \u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u0630\u062E\u06CC\u0631\u0647\u200C \u0634\u062F\u0647 :") + " "}{items.length}{" " + i18nT("\u0639\u062F\u062F") + " "}</div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500">
                {CDN_LABEL[cdn]} · {PROTO_LABEL[proto]}
              </span>
              {items.length > 0 && (<button className="btn btn-sm btn-danger" onClick={clearAll} disabled={busy}>
                  <Icon name="trash" size={13}/>{" " + i18nT("\u062D\u0630\u0641 \u0647\u0645\u0647") + " "}</button>)}
            </div>
          </div>

          {items.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0647\u0646\u0648\u0632 \u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u062A\u0631\u06A9\u06CC\u0628 \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</p>) : (<div className="overflow-x-auto" dir="rtl">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-500">
                    <th className="p-2 text-center font-medium">IP</th>
                    <th className="p-2 text-center font-medium">Real Delay</th>
                    <th className="p-2 text-center font-medium">{i18nT("\u06A9\u062F")}</th>
                    <th className="p-2 text-center font-medium">{i18nT("\u0632\u0645\u0627\u0646 \u062A\u0633\u062A")}</th>
                    <th className="w-12 p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (<tr key={it.ip} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                      <td className="p-2 text-center whitespace-nowrap font-mono text-xs">
                        <span dir="ltr">{it.ip}</span>
                      </td>
                      <td className="p-2 text-center whitespace-nowrap text-xs">
                        {it.latencyMs != null ? (<span dir="ltr" className={it.latencyMs < 300
                        ? "text-emerald-300"
                        : it.latencyMs < 800
                            ? "text-amber-300"
                            : "text-rose-300"}>
                            {it.latencyMs} ms
                          </span>) : (<span className="text-slate-500">—</span>)}
                      </td>
                      <td className="p-2 text-center whitespace-nowrap font-mono text-xs text-slate-400">
                        <span dir="ltr">{it.code ?? "—"}</span>
                      </td>
                      <td className="p-2 text-center whitespace-nowrap text-xs text-slate-400">
                        <span>{new Date(it.okAt).toLocaleString("fa-IR")}</span>
                      </td>
                      <td className="p-2 text-center">
                        <button className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" title={i18nT("\u062D\u0630\u0641")} onClick={() => removeItem(it.ip)} disabled={busy}>
                          <Icon name="trash" size={13}/>
                        </button>
                      </td>
                    </tr>))}
                </tbody>
              </table>
            </div>)}
        </section>

        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold">{i18nT("\u062A\u0633\u062A \u067E\u06CC\u0646\u06AF \u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627\u06CC \u062A\u0645\u06CC\u0632")}</div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-white/10 bg-white/[0.02] p-0.5 text-xs">
                {PING_OPTIONS.map((o) => (<button key={o.mode} type="button" onClick={() => setPingMode(o.mode)} className={`rounded-md px-2.5 py-1 transition ${pingMode === o.mode ? "bg-gradient-to-l from-cyan-400/25 to-indigo-400/25 font-bold text-white" : "text-slate-400 hover:text-slate-200"}`}>
                    {o.label}
                  </button>))}
              </div>
              <button className="btn btn-primary btn-sm" disabled={pingBusy || busy || items.length === 0} onClick={ping}>
                {pingBusy ? <Spinner size={12}/> : <Icon name="bolt" size={13}/>}{" " + i18nT("\u0634\u0631\u0648\u0639 \u062A\u0633\u062A") + " "}</button>
            </div>
          </div>

          {sortedPing === null ? (<p className="text-xs text-slate-500">{i18nT("\u06CC\u06A9 \u062D\u0627\u0644\u062A \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u0648 \u062A\u0633\u062A \u0631\u0627 \u0634\u0631\u0648\u0639 \u06A9\u0646\u06CC\u062F.")}</p>) : sortedPing.length === 0 ? (<p className="text-xs text-slate-500">{i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632\u06CC \u0628\u0631\u0627\u06CC \u062A\u0633\u062A \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.")}</p>) : (<>
              <p className="mb-2 text-[0.65rem] text-slate-500">{i18nT("\u0646\u062A\u0627\u06CC\u062C \u0628\u0631 \u0627\u0633\u0627\u0633 \u06A9\u0645\u062A\u0631\u06CC\u0646 \u067E\u06CC\u0646\u06AF \u0645\u0631\u062A\u0628 \u0634\u062F\u0647\u200C\u0627\u0646\u062F")}</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {sortedPing.map((r) => (<div key={r.ip} className={`${PING_CARD_GRID} rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2`}>
                    <span className="min-w-0 truncate text-end text-xs font-semibold" dir="ltr">
                      {r.ip}
                    </span>

                    <span className="text-center text-[0.7rem] tabular-nums" dir="ltr">
                      {r.ms !== null ? `${r.ms} ms` : "—"}
                    </span>

                    <span className="flex justify-end">
                      {r.ok ? (<span className="badge badge-ok text-[0.65rem]">{i18nT("\u0645\u0648\u0641\u0642")}</span>) : (<span className="badge badge-bad max-w-full truncate text-[0.65rem]" title={r.error ?? i18nT("\u0646\u0627\u0645\u0648\u0641\u0642")}>
                          {r.error ?? i18nT("\u0646\u0627\u0645\u0648\u0641\u0642")}
                        </span>)}
                    </span>
                  </div>))}
              </div>
            </>)}
        </section>
      </div>
    </div>);
}
function Field({ label, children }: {
    label: string;
    children: ReactNode;
}) {
    return (<label className="block min-w-0">
      <span className="mb-1.5 block text-[0.72rem] font-medium text-slate-400">{label}</span>
      {children}
    </label>);
}
