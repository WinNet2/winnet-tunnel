"use client";
import { currentUiLang, i18nT, i18nTV } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
    clearCleanIpsAction,
    deleteCleanIpAction,
    getCleanIpsAction,
    getScanProgressAction,
    startScanAction,
    verifyCleanIpsAction,
    type ScanProgressView,
} from "@/app/clean-ips-actions";
import { broadcastCleanIpsChanged, onCleanIpsChanged } from "@/lib/clean-sync";
import { runtimeT } from "@/lib/i18n-runtime";
import { Empty, Icon, PageHeader, Spinner, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import { CDN_LABEL, PROTOS, type Cdn, type Proto } from "@/lib/types";
import type { CleanIpSummary } from "@/lib/cleanips";
const COUNT_OPTS = [20, 50, 100, 200];
const PROTO_SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
export default function CleanIpsView() {
    const { toast, confirm } = useUI();
    const [role, setRole] = useState<"iran" | "kharej" | null>(null);
    const [bridges, setBridges] = useState<{ id: string; name: string }[]>([]);
    const [items, setItems] = useState<CleanIpSummary[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [bridgeId, setBridgeId] = useState("");
    const [count, setCount] = useState<number>(50);
    const [maxPing, setMaxPing] = useState(500);
    const maxDirty = useRef(false);
    const [jobId, setJobId] = useState<string | null>(null);
    const [progress, setProgress] = useState<ScanProgressView | null>(null);
    const [verifying, setVerifying] = useState(false);
    const [page, setPage] = useState(0);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const busy = !!progress?.running;
    const load = useCallback(async (keepBridge = false) => {
        const r = await getCleanIpsAction();
        if (!r.ok || !r.data) {
            toast("error", runtimeT(r.error ?? i18nT("بارگذاری ناموفق بود.")));
            return;
        }
        setRole(r.data.role);
        setBridges(r.data.bridges);
        setItems(r.data.items);
        if (!maxDirty.current)
            setMaxPing(r.data.maxPingMs);
        setBridgeId((prev) => (prev && r.data!.bridges.some((b) => b.id === prev) ? prev : r.data!.bridges[0]?.id ?? ""));
        void keepBridge;
        setLoaded(true);
    }, [toast]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const refresh = () => void load(true);
        const off = onCleanIpsChanged(refresh);
        const t = setInterval(() => { if (!document.hidden) refresh(); }, 20000);
        return () => {
            off();
            clearInterval(t);
        };
    }, [load]);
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
                maxDirty.current = false;
                if (r.data.error)
                    toast("error", runtimeT(r.data.error));
                else
                    toast("ok", i18nTV("اسکن تمام شد؛ ⟦0⟧ آی‌پی سالم (همه‌ی پروتکل‌ها) پیدا و ثبت شد.", r.data.passed));
                broadcastCleanIpsChanged();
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
            toast("error", i18nT("بریج را انتخاب کنید."));
            return;
        }
        const r = await startScanAction(bridgeId, count, maxPing);
        if (!r.ok || !r.jobId) {
            toast("error", runtimeT(r.error ?? i18nT("شروع اسکن ناموفق بود.")));
            return;
        }
        setProgress(null);
        setJobId(r.jobId);
    }
    async function verify() {
        if (!bridgeId)
            return;
        setVerifying(true);
        try {
            const r = await verifyCleanIpsAction(bridgeId);
            if (!r.ok || !r.data) {
                toast("error", runtimeT(r.error ?? i18nT("تست ناموفق بود.")));
                return;
            }
            const d = r.data;
            toast("ok", d.tested
                ? i18nTV("تست انجام شد: ⟦0⟧ سالم، ⟦1⟧ حذف از ⟦2⟧ آی‌پی.", d.alive, d.removed, d.tested)
                : i18nT("آی‌پی تمیزی برای تست وجود ندارد."));
            broadcastCleanIpsChanged();
            await load(true);
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setVerifying(false);
        }
    }
    async function removeItem(ip: string, cdn: Cdn) {
        const r = await deleteCleanIpAction(ip, cdn);
        if (r.ok) {
            toast("ok", i18nT("آی‌پی حذف شد."), 2000);
            broadcastCleanIpsChanged();
            await load(true);
        }
        else
            toast("error", i18nT("حذف ناموفق بود."));
    }
    async function clearAll() {
        const ok = await confirm({
            title: i18nT("حذف همه‌ی آی‌پی‌های تمیز؟"),
            body: i18nT("همه‌ی آی‌پی‌های تمیز ذخیره‌شده برای همه‌ی CDNها و پروتکل‌ها حذف می‌شوند."),
            okText: i18nT("حذف"),
            danger: true,
        });
        if (!ok)
            return;
        const r = await clearCleanIpsAction();
        if (r.ok) {
            toast("ok", i18nT("پاک شد."));
            broadcastCleanIpsChanged();
            await load(true);
        }
        else
            toast("error", i18nT("پاک‌سازی ناموفق بود."));
    }
    if (!loaded)
        return <div className="skeleton h-40"/>;
    if (role !== "kharej") {
        return (<div>
        <PageHeader title={i18nT("اسکنر آی‌پی")}/>
        <Empty icon="shield" title={i18nT("این بخش فقط روی سرور خارج (بریج) است")} body={i18nT("اسکنر باید از سمت بریج اجرا شود تا آی‌پی‌ها از همان نقطه‌ی خروجی تست شوند.")}/>
      </div>);
    }
    if (!bridges.length) {
        return (<div>
        <PageHeader title={i18nT("اسکنر آی‌پی")}/>
        <Empty icon="shield" title={i18nT("هیچ بریجی روی این سرور پیدا نشد")} body={i18nT("ابتدا از صفحه‌ی «اتصال بریج» یک Bundle وارد کنید.")}/>
      </div>);
    }
    const percent = progress ? Math.min(100, Math.round((progress.tested / Math.max(1, progress.count)) * 100)) : 0;
    const locale = currentUiLang() === "en" ? "en-GB" : "fa-IR";
    const PER_PAGE = 10;
    const pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const pageItems = items.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    return (<div>
      <PageHeader title={i18nT("اسکنر آی‌پی")} subtitle={i18nT("آی‌پی‌های هر CDN فعال با تست واقعی همه‌ی پروتکل‌ها (WebSocket، HTTPUpgrade و XHTTP) از روی همین سرور بریج بررسی می‌شوند؛ فقط آی‌پی‌های سالم و زیر سقف پینگ ثبت می‌شوند و آی‌پی قطع‌شده از لیست حذف می‌شود.")}/>

      <div className="space-y-4">
        <section className="glass p-4 sm:p-5">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={i18nT("بریج")} className="min-w-[10rem] flex-1 basis-[11rem]">
              <select className="field h-10 w-full" value={bridgeId} onChange={(e) => setBridgeId(e.target.value)} disabled={busy || verifying}>
                {bridges.map((b) => (<option key={b.id} value={b.id}>
                    {b.name}
                  </option>))}
              </select>
            </Field>
            <Field label={i18nT("تعداد آی‌پی")} className="min-w-[7.5rem] flex-1 basis-[8rem]">
              <select className="field h-10 w-full" value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={busy || verifying}>
                {COUNT_OPTS.map((n) => (<option key={n} value={n}>
                    {n}
                  </option>))}
              </select>
            </Field>
            <Field label={i18nT("حداکثر پینگ مجاز (ms)")} className="min-w-[8rem] flex-1 basis-[9rem]">
              <input className="field ltr h-10 w-full" dir="ltr" type="number" min={50} max={5000} step={10} value={maxPing} onChange={(e) => {
            maxDirty.current = true;
            setMaxPing(Number(e.target.value));
        }} disabled={busy || verifying}/>
            </Field>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary h-10" disabled={busy || verifying || !bridgeId} onClick={start}>
                {busy ? <Spinner size={14}/> : <Icon name="shield" size={14}/>}
                {busy ? i18nT("در حال اسکن...") : i18nT("شروع اسکن همه‌ی پروتکل‌ها")}
              </button>
              <button className="btn h-10" disabled={busy || verifying || !bridgeId || items.length === 0} onClick={() => void verify()}>
                {verifying ? <Spinner size={14}/> : <Icon name="refresh" size={14}/>}{" " + i18nT("تست سلامت همه") + " "}
              </button>
            </div>
          </div>
          <p className="mt-3 text-[0.68rem] leading-6 text-slate-500">{i18nT("هر CDN فعال و هر سه پروتکل در یک اسکن بررسی می‌شوند؛ آی‌پی بالاتر از سقف پینگ یا ناموفق در هر پروتکل ثبت نمی‌شود.")}</p>

          {progress && (<div className="mt-4">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span dir="ltr">{" " + i18nT("تست") + " "}{progress.tested} / {progress.count}
                </span>
                <span className={progress.passed > 0 ? "text-emerald-300" : "text-slate-500"}>
                  {progress.passed}{" " + i18nT("آی‌پی سالم پیدا شد") + " "}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
                <div className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-violet-400 transition-all duration-300" style={{ width: `${percent}%` }}/>
              </div>
            </div>)}
        </section>

        <section className="glass min-w-0 p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold">{i18nT("آی‌پی‌های تمیز ذخیره‌شده")}: {items.length}{" " + i18nT("عدد") + " "}</div>
            {items.length > 0 && (<button className="btn btn-sm btn-danger" onClick={() => void clearAll()} disabled={busy || verifying}>
                <Icon name="trash" size={13}/>{" " + i18nT("حذف همه") + " "}</button>)}
          </div>
          {items.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("هنوز آی‌پی تمیزی اسکن نشده است؛ از بالای همین صفحه اسکن کنید.")}</p>) : (<>
              <SlidePage k={cur}>
                <div className="overflow-x-auto" dir="rtl">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-500">
                    <th className="p-2 text-center font-medium">IP</th>
                    <th className="p-2 text-center font-medium">CDN</th>
                    {PROTOS.map((p) => (<th key={p} className="p-2 text-center font-medium">{PROTO_SHORT[p]}</th>))}
                    <th className="p-2 text-center font-medium">{i18nT("زمان تست")}</th>
                    <th className="w-12 p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((it) => (<tr key={`${it.cdn}:${it.ip}`} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                      <td className="p-2 text-center whitespace-nowrap font-mono text-xs"><span dir="ltr">{it.ip}</span></td>
                      <td className="p-2 text-center whitespace-nowrap text-xs text-slate-400">{CDN_LABEL[it.cdn]}</td>
                      {PROTOS.map((p) => {
                    const pr = it.protocols[p];
                    return (<td key={p} className="p-2 text-center whitespace-nowrap text-xs tabular-nums">
                          {pr?.latencyMs != null ? (<span dir="ltr" className={pr.latencyMs < 300 ? "text-emerald-300" : pr.latencyMs < 800 ? "text-amber-300" : "text-rose-300"}>{pr.latencyMs} ms</span>) : (<span className="text-slate-600">—</span>)}
                        </td>);
                })}
                      <td className="p-2 text-center whitespace-nowrap text-xs text-slate-400">
                        <span>{new Date(it.okAt).toLocaleString(locale)}</span>
                      </td>
                      <td className="p-2 text-center">
                        <button className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" title={i18nT("حذف")} onClick={() => void removeItem(it.ip, it.cdn)} disabled={busy || verifying}>
                          <Icon name="trash" size={13}/>
                        </button>
                      </td>
                    </tr>))}
                </tbody>
              </table>
                </div>
              </SlidePage>
              {pages > 1 && (<div className="mt-1">
                  <div className="text-[0.65rem] text-slate-500">{i18nTV("نمایش ⟦0⟧ تا ⟦1⟧ از ⟦2⟧ آی‌پی", cur * PER_PAGE + 1, Math.min(items.length, (cur + 1) * PER_PAGE), items.length)}</div>
                  <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>
                </div>)}
            </>)}
        </section>
      </div>
    </div>);
}
function Field({ label, children, className = "" }: {
    label: string;
    children: ReactNode;
    className?: string;
}) {
    return (<label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 block text-[0.72rem] font-medium text-slate-400">{label}</span>
      {children}
    </label>);
}
