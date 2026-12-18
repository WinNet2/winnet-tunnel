"use client";
import { i18nT } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { dashboardAction, probeAction } from "@/app/actions";
import { AreaChart, type Series } from "@/components/Chart";
import Pager, { SlidePage } from "@/components/Pager";
import { CopyButton, Empty, Icon, PageHeader, Spinner, fmtBytes, timeAgo } from "@/components/ui";
import type { Dashboard, DashNode, LiveView } from "@/lib/dashboard";
import CdnMonitor from "./tunnel/CdnMonitor";
import ExitMonitor from "./exits/ExitMonitor";
import BridgeMonitors from "./BridgeMonitors";
const EMPTY_LIVE: LiveView = { up: [], down: [], cur: { up: 0, down: 0 } };
const C = {
    cyan: "#9d8fff",
    violet: "#c084fc",
    emerald: "#34d399",
    amber: "#fbbf24",
    rose: "#fb7185",
    dl: "#38bdf8",
    ul: "#f97316",
};
const CHART_H = 84;
const NODE_PER = 2;
const fmtRate = (n: number) => `${fmtBytes(n)}/s`;
const PROTO_NAME: Record<string, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const dlSeries = (l: LiveView): Series[] => [
    { values: l.down, color: C.dl },
    { values: l.up, color: C.ul },
];
const tone = (p: number) => (p >= 85 ? C.rose : p >= 65 ? C.amber : C.cyan);
/** نمایش آپ‌تایم به‌صورت یک واحد: 10s، 38m، 1h، 2d */
function fmtUptime(sec: number | null): string {
    if (sec === null || !Number.isFinite(sec))
        return "—";
    const s = Math.max(0, Math.floor(sec));
    if (s < 60)
        return `${s}s`;
    if (s < 3600)
        return `${Math.floor(s / 60)}m`;
    if (s < 86400)
        return `${Math.floor(s / 3600)}h`;
    return `${Math.floor(s / 86400)}d`;
}
function L({ children }: {
    children: React.ReactNode;
}) {
    return (<span dir="ltr" className="inline-block tabular-nums" style={{ unicodeBidi: "isolate" }}>
      {children}
    </span>);
}
/** آپ‌تایم Xray و OS؛ هر ثانیه روی سمت مرورگر شمارش می‌شود. */
function UptimeText({ xray, os }: {
    xray: number | null;
    os: number | null;
}) {
    const [base, setBase] = useState<number | null>(null);
    const [now, setNow] = useState<number | null>(null);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setBase(Date.now());
        setNow(Date.now());
    }, [xray, os]);
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, []);
    const extra = base !== null && now !== null ? Math.max(0, Math.floor((now - base) / 1000)) : 0;
    const xr = xray === null ? null : xray + extra;
    const ot = os === null ? null : os + extra;
    return (<span dir="ltr" className="inline-block text-xs tabular-nums text-slate-400">
      Uptime : Xray » {fmtUptime(xr)} - OS » {fmtUptime(ot)}
    </span>);
}
function Card({ children, className = "" }: {
    children: React.ReactNode;
    className?: string;
}) {
    return <div className={`glass p-5 ${className}`}>{children}</div>;
}
function Stat({ icon, label, value, sub, color }: {
    icon: string;
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
    color: string;
}) {
    return (<Card>
      <div className="dash-stat-top">
        <span className="dash-stat-label">{label}</span>
        <span className="dash-stat-icon" style={{ color }}>
          <Icon name={icon} size={16}/>
        </span>
      </div>
      <div className="dash-stat-value tabular-nums">{value}</div>
      {sub && <div className="dash-stat-sub">{sub}</div>}
    </Card>);
}
function Gauge({ icon, label, pct, sub }: {
    icon: string;
    label: string;
    pct: number;
    sub: React.ReactNode;
}) {
    const color = tone(pct);
    const safe = Math.max(0, Math.min(100, pct));
    return (<div className="res-meter">
      <div className="res-meter-top">
        <span className="res-meter-label"><Icon name={icon} size={14}/>{label}</span>
        <span className="res-meter-value" style={{ color }} dir="ltr">{Math.round(pct)}%</span>
      </div>
      <div className="res-meter-track"><span className="res-meter-fill" style={{ width: `${safe}%`, background: color }}/></div>
      <div className="res-meter-sub">{sub}</div>
    </div>);
}
function SpeedBox({ up, down }: {
    up: number;
    down: number;
}) {
    return (<div className="flex items-center gap-3 text-xs tabular-nums" dir="ltr">
      <span style={{ color: C.dl }}>↓ {fmtRate(down)}</span>
      <span style={{ color: C.ul }}>↑ {fmtRate(up)}</span>
    </div>);
}
function Legend({ down, up }: {
    down?: number;
    up?: number;
}) {
    return (<div className="flex flex-wrap gap-x-6 gap-y-1 text-[0.72rem] text-slate-400">
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: C.dl }}/>{" " + i18nT("\u062F\u0627\u0646\u0644\u0648\u062F") + " "}{down !== undefined && <b className="font-semibold" style={{ color: C.dl }}><L>{fmtBytes(down)}</L></b>}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: C.ul }}/>{" " + i18nT("\u0622\u067E\u0644\u0648\u062F") + " "}{up !== undefined && <b className="font-semibold" style={{ color: C.ul }}><L>{fmtBytes(up)}</L></b>}
      </span>
    </div>);
}
function StatusBadge({ n, live }: {
    n: DashNode;
    live: boolean;
}) {
    if (!n.node.enabled)
        return <span className="badge badge-mute"><span className="dot"/>{i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644")}</span>;
    if (!live)
        return <span className="badge badge-mute"><span className="dot"/>{i18nT("\u0628\u062F\u0648\u0646 Xray")}</span>;
    if (!n.state || n.state.online === null)
        return <span className="badge badge-warn"><span className="dot"/>{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634")}</span>;
    return n.state.online ? (<span className="badge badge-ok"><span className="dot dot-live"/>{i18nT("\u0645\u062A\u0635\u0644")}</span>) : (<span className="badge badge-bad"><span className="dot"/>{i18nT("\u0642\u0637\u0639")}</span>);
}
export default function DashboardView({ initial, hasDomain, fouOn }: {
    initial: Dashboard;
    hasDomain: boolean;
    fouOn: boolean;
}) {
    const [d, setD] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [nodePage, setNodePage] = useState(0);
    const inFlight = useRef(false);
    const refresh = useCallback(async () => {
        if (inFlight.current || document.hidden)
            return;
        inFlight.current = true;
        try {
            const r = await dashboardAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        catch {
            /* ignore */
        }
        finally {
            inFlight.current = false;
        }
    }, []);
    useEffect(() => {
        const t = setInterval(refresh, 6000);
        return () => clearInterval(t);
    }, [refresh]);
    async function probe() {
        setBusy(true);
        try {
            const r = await probeAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        finally {
            setBusy(false);
        }
    }
    const iran = d.role === "iran";
    const s = d.system;
    const enabled = d.nodes.filter((n) => n.node.enabled);
    const online = enabled.filter((n) => n.state?.online).length;
    const lat = enabled.map((n) => n.state?.latencyMs).filter((x): x is number => typeof x === "number");
    const avg = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null;
    const totalUp = d.nodes.reduce((a, n) => a + n.traffic.up, 0);
    const totalDown = d.nodes.reduce((a, n) => a + n.traffic.down, 0);
    const tot = d.liveTraffic["total"] ?? EMPTY_LIVE;
    const memPct = s && s.memTotal ? (s.memUsed / s.memTotal) * 100 : 0;
    const diskPct = s && s.diskTotal ? (s.diskUsed / s.diskTotal) * 100 : 0;
    const loadPct = s ? Math.min(100, (s.load1 / Math.max(1, s.cpus)) * 100) : 0;
    const showMonitor = iran || !!d.bridge;
    const nPages = Math.max(1, Math.ceil(d.nodes.length / NODE_PER));
    const nCur = Math.min(nodePage, nPages - 1);
    const nItems = d.nodes.slice(nCur * NODE_PER, nCur * NODE_PER + NODE_PER);
    const steps = [
        { done: hasDomain, text: i18nT("\u062F\u0627\u0645\u0646\u0647\u200C\u06CC \u067E\u0634\u062A CDN \u0631\u0627 \u062F\u0631 \u00AB\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062A\u0627\u0646\u0644\u00BB \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F"), href: "/tunnel" },
        { done: d.nodes.length > 0, text: i18nT("\u0628\u0631\u0627\u06CC \u0647\u0631 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u06CC\u06A9 \u00AB\u0644\u0648\u06A9\u06CC\u0634\u0646\u00BB \u0628\u0633\u0627\u0632\u06CC\u062F"), href: "/nodes" },
        { done: d.service.active, text: i18nT("\u00AB\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644\u00BB \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F \u062A\u0627 \u062A\u0627\u0646\u0644 \u0628\u0627\u0644\u0627 \u0628\u06CC\u0627\u06CC\u062F"), href: "/tunnel" },
        { done: online > 0, text: i18nT("Bundle \u0631\u0627 \u062F\u0631 \u067E\u0646\u0644 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F \u062A\u0627 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u00AB\u0645\u062A\u0635\u0644\u00BB \u0634\u0648\u062F"), href: "/nodes" },
    ];
    const showGuide = iran && !fouOn && !steps.every((x) => x.done);
    return (<div>
      <PageHeader title={i18nT("\u062F\u0627\u0634\u0628\u0648\u0631\u062F")} subtitle={iran ? i18nT("\u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u200C\u06CC \u0633\u0631\u0648\u0631 \u0648 \u062A\u0627\u0646\u0644\u200C\u0647\u0627\u061B \u0647\u0631 \u06F4 \u062B\u0627\u0646\u06CC\u0647 \u0628\u0647\u200C\u0631\u0648\u0632 \u0645\u06CC\u200C\u0634\u0648\u062F.") : i18nT("\u0648\u0636\u0639\u06CC\u062A \u0632\u0646\u062F\u0647\u200C\u06CC \u0633\u0631\u0648\u0631 \u0648 \u0628\u0631\u06CC\u062C \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C.")} actions={<div className="flex flex-wrap items-center gap-3">
            <UptimeText xray={d.service.uptimeSec} os={s ? s.uptime : null}/>
            {iran && d.live && (<button className="btn" onClick={probe} disabled={busy}>
                {busy ? <Spinner /> : <Icon name="refresh" size={16}/>}{" " + i18nT("\u062A\u0633\u062A \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627") + " "}</button>)}
          </div>}/>

      {!d.live && (<div className="glass mb-6 flex items-start gap-3 border-amber-400/25 p-4 text-sm leading-7">
          <Icon name="info" className="mt-1 shrink-0 text-amber-300"/>
          <div>
            <b className="text-amber-200">{i18nT("\u062D\u0627\u0644\u062A \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634:")}</b>{" " + i18nT("Xray/systemd \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0627\u0634\u06CC\u0646 \u0646\u0635\u0628 \u0646\u06CC\u0633\u062A \u0648 \u062A\u0627\u0646\u0644 \u0648\u0627\u0642\u0639\u06CC \u0627\u062C\u0631\u0627 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F.") + " "}</div>
        </div>)}

      {!iran && d.bridge?.revoked && (<div className="glass mb-6 flex items-start gap-3 border-rose-400/30 p-4 text-sm leading-7 text-rose-200">
          <Icon name="alert" className="mt-1 shrink-0 text-rose-300"/>
          <div>
            <b>{i18nT("\u067E\u0648\u0631\u062A\u0627\u0644 \u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C \u0631\u0627 \u0646\u067E\u0630\u06CC\u0631\u0641\u062A.")}</b>{" " + i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u062F\u0631 \u067E\u0648\u0631\u062A\u0627\u0644 \u062D\u0630\u0641 \u0634\u062F\u0647 \u06CC\u0627 UUID \u0622\u0646 \u0686\u0631\u062E\u06CC\u062F\u0647 \u0627\u0633\u062A\u061B \u062A\u0627 \u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0646 Bundle \u062C\u062F\u06CC\u062F\u060C \u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C \u062F\u0631 \u067E\u0648\u0631\u062A\u0627\u0644 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.") + " "}</div>
        </div>)}

      {showGuide && (<div className="glass mb-6 p-5">
          <div className="mb-4 flex items-center gap-2 font-bold"><Icon name="bolt" className="text-cyan-300" size={18}/>{" " + i18nT("\u0631\u0627\u0647\u200C\u0627\u0646\u062F\u0627\u0632\u06CC \u062F\u0631 \u06F4 \u0642\u062F\u0645")}</div>
          <ol className="grid gap-2.5 sm:grid-cols-2">
            {steps.map((x, i) => (<li key={i}>
                <Link href={x.href} className="glass-flat flex items-center gap-3 p-3 transition hover:border-cyan-400/30">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${x.done ? "bg-emerald-400/20 text-emerald-300" : "bg-white/[0.06] text-slate-400"}`}>
                    {x.done ? <Icon name="check" size={15}/> : i + 1}
                  </span>
                  <span className={`text-sm leading-6 ${x.done ? "text-slate-500 line-through" : "text-slate-200"}`}>{x.text}</span>
                </Link>
              </li>))}
          </ol>
        </div>)}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon="power" label={i18nT("\u0633\u0631\u0648\u06CC\u0633 Xray")} color={d.service.active ? C.emerald : "#94a3b8"} value={d.service.active ? i18nT("\u0641\u0639\u0627\u0644") : i18nT("\u062E\u0627\u0645\u0648\u0634")} sub={d.service.version ? <L>{d.service.version}</L> : d.live ? "—" : i18nT("\u0646\u0635\u0628 \u0646\u06CC\u0633\u062A")}/>
        {iran ? (<>
            <Stat icon="nodes" label={i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627\u06CC \u0645\u062A\u0635\u0644")} color={C.cyan} value={<L>{online}<span className="text-base text-slate-500"> / {enabled.length}</span></L>} sub={<><L>{d.nodes.length}</L>{" " + i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u062B\u0628\u062A\u200C\u0634\u062F\u0647")}</>}/>
            <Stat icon="bolt" label={i18nT("\u0645\u06CC\u0627\u0646\u06AF\u06CC\u0646 \u062A\u0623\u062E\u06CC\u0631")} color={C.amber} value={avg !== null ? <L>{avg}<span className="text-base text-slate-500"> ms</span></L> : "—"} sub={i18nT("\u0627\u0632 \u0645\u0633\u06CC\u0631 \u06A9\u0627\u0645\u0644 \u062A\u0627\u0646\u0644")}/>
            <Stat icon="globe" label={i18nT("\u062A\u0631\u0627\u0641\u06CC\u06A9 \u06A9\u0644 (\u062A\u062C\u0645\u0639\u06CC)")} color={C.violet} value={<L>{fmtBytes(totalUp + totalDown)}</L>} sub={<span className="flex flex-wrap gap-x-3">
                  <span style={{ color: C.ul }}>↑ <L>{fmtBytes(totalUp)}</L></span>
                  <span style={{ color: C.dl }}>↓ <L>{fmtBytes(totalDown)}</L></span>
                </span>}/>
          </>) : (<>
            <Stat icon="link" label={i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631")} color={C.cyan} value={d.bridge?.name ?? "—"} sub={d.bridge ? i18nT("Bundle \u0648\u0627\u0631\u062F \u0634\u062F\u0647") : i18nT("Bundle \u0648\u0627\u0631\u062F \u0646\u0634\u062F\u0647")}/>
            <Stat icon="tunnel" label={i18nT("\u0645\u0633\u06CC\u0631\u0647\u0627\u06CC \u062A\u0639\u0631\u06CC\u0641\u200C\u0634\u062F\u0647")} color={C.violet} value={<L>{d.bridge?.paths ?? 0}</L>} sub={i18nT("CDN \u00D7 \u067E\u0631\u0648\u062A\u06A9\u0644")}/>
            <Stat icon="bolt" label={i18nT("\u0627\u062A\u0635\u0627\u0644 \u0632\u0646\u062F\u0647 \u0628\u0647 \u067E\u0648\u0631\u062A\u0627\u0644")} color={d.bridge?.connections ? C.emerald : C.rose} value={<L>{d.bridge?.connections ?? 0}</L>} sub={d.bridge?.revoked ? i18nT("\u067E\u0648\u0631\u062A\u0627\u0644 \u0628\u0631\u06CC\u062C \u0631\u0627 \u0646\u067E\u0630\u06CC\u0631\u0641\u062A") : d.bridge?.connections ? i18nT("\u062A\u0627\u0646\u0644 \u0628\u0631\u0642\u0631\u0627\u0631 \u0627\u0633\u062A") : i18nT("\u0627\u062A\u0635\u0627\u0644\u06CC \u062F\u06CC\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F")}/>
          </>)}
      </div>

      {s ? (<Card className="dash-resources mt-6">
          <div className="dash-resources-head">
            <span className="dash-resources-title">{i18nT("منابع سیستم")}</span>
            <span className="text-[0.63rem] text-slate-500">{i18nT("وضعیت لحظه‌ای سرور")}</span>
          </div>
          <div className="dash-resources-grid">
          <Gauge icon="service" label="CPU" pct={s.cpu} sub={<><L>{s.cpus}</L>{" " + i18nT("\u0647\u0633\u062A\u0647")}</>}/>
          <Gauge icon="dashboard" label="RAM" pct={memPct} sub={<><L>{fmtBytes(s.memUsed)}</L>{" " + i18nT("\u0627\u0632") + " "}<L>{fmtBytes(s.memTotal)}</L></>}/>
          <Gauge icon="nodes" label={i18nT("\u062F\u06CC\u0633\u06A9")} pct={diskPct} sub={<><L>{fmtBytes(s.diskUsed)}</L>{" " + i18nT("\u0627\u0632") + " "}<L>{fmtBytes(s.diskTotal)}</L></>}/>
          <Gauge icon="bolt" label={i18nT("\u0628\u0627\u0631 \u0633\u06CC\u0633\u062A\u0645 (1 \u062F\u0642\u06CC\u0642\u0647)")} pct={loadPct} sub={<>Load: <L>{s.load1.toFixed(2)}</L></>}/>
          </div>
        </Card>) : (<div className="glass mt-6 p-5 text-sm text-slate-500">{i18nT("\u067E\u0627\u06CC\u0634 \u0645\u0646\u0627\u0628\u0639 \u0633\u06CC\u0633\u062A\u0645 \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0627\u0634\u06CC\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.")}</div>)}

      <div className="mt-6 grid items-stretch gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card className="flex flex-1 flex-col">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold">{i18nT("\u062A\u0631\u0627\u0641\u06CC\u06A9 \u062A\u0627\u0646\u0644\u200C\u0647\u0627 (\u0632\u0646\u062F\u0647)")}</div>
              <SpeedBox up={tot.cur.up} down={tot.cur.down}/>
            </div>
            <AreaChart series={dlSeries(tot)} height={CHART_H}/>
            <div className="mt-auto pt-3">
              <Legend down={iran ? totalDown : undefined} up={iran ? totalUp : undefined}/>
            </div>
          </Card>

          {s && (<Card className="flex flex-1 flex-col">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold">{iran ? i18nT("\u0634\u0628\u06A9\u0647 \u0633\u0631\u0648\u0631 (\u0632\u0646\u062F\u0647)") : i18nT("\u062A\u0631\u0627\u0641\u06CC\u06A9 \u0634\u0628\u06A9\u0647 \u0633\u0631\u0648\u0631 (\u0632\u0646\u062F\u0647)")}</div>
                <SpeedBox up={s.txRate} down={s.rxRate}/>
              </div>
              <AreaChart series={[{ values: d.sys.rx, color: C.dl }, { values: d.sys.tx, color: C.ul }]} height={CHART_H}/>
              <div className="mt-auto pt-3">
                <Legend down={s.rxTotal} up={s.txTotal}/>
              </div>
            </Card>)}
        </div>

        <Card>
          <div className="mb-3 font-bold">{i18nT("\u0633\u0631\u0639\u062A \u0647\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")}</div>
          <div className="grid gap-2">
            {d.tunnelPorts.length === 0 && <div className="text-sm text-slate-500">{i18nT("\u067E\u0631\u0648\u062A\u06A9\u0644 \u062A\u0627\u0646\u0644 CDN \u0641\u0639\u0627\u0644\u06CC \u0646\u06CC\u0633\u062A.")}</div>}
            {d.tunnelPorts.map((p) => {
            const l = d.liveTraffic[`proto:${p.proto}`] ?? EMPTY_LIVE;
            return (<div key={p.proto} className={`glass-flat px-3 py-2.5 ${p.inUse ? "ring-1 ring-emerald-400/40" : ""}`} dir="ltr">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold"><span>{PROTO_NAME[p.proto] ?? p.proto}</span>{p.inUse && <span className="badge badge-ok text-[0.6rem]">{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0639\u0628\u0648\u0631 \u062A\u0631\u0627\u0641\u06CC\u06A9")}</span>}</span>
                    <span className="tabular-nums text-slate-500">:{p.port}</span>
                  </div>
                  <div className="mt-1.5">
                    <AreaChart series={dlSeries(l)} height={36}/>
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2 text-[0.7rem] tabular-nums">
                    <span style={{ color: C.dl }}>↓ {fmtRate(l.cur.down)}</span>
                    <span style={{ color: C.ul }}>↑ {fmtRate(l.cur.up)}</span>
                    <span className="text-right text-slate-400">{i18nT("Ping (\u0645\u06CC\u0627\u0646\u0647)") + " "}{p.ms !== null ? `${p.ms} ms` : "—"}</span>
                  </div>
                </div>);
        })}
          </div>
        </Card>
      </div>

      {showMonitor && (<section className="dash-section">
          <div className="dash-section-head"><h2>{i18nT("\u0645\u0627\u0646\u06CC\u062A\u0648\u0631\u06CC\u0646\u06AF \u0648 \u0633\u0648\u0626\u06CC\u0686")}</h2></div>
          <BridgeMonitors />
          {iran === false && (<div className="mt-6">
              <ExitMonitor variant="dashboard"/>
            </div>)}
        </section>)}

      {iran ? (<section className="dash-section">
          <div className="dash-section-head"><h2>{i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627")}</h2></div>
          {d.nodes.length === 0 ? (<Empty icon="nodes" title={i18nT("\u0647\u0646\u0648\u0632 \u0644\u0648\u06A9\u06CC\u0634\u0646\u06CC \u0646\u0633\u0627\u062E\u062A\u0647\u200C\u0627\u06CC\u062F")} body={i18nT("\u0628\u0631\u0627\u06CC \u0647\u0631 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u06CC\u06A9 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0628\u0633\u0627\u0632\u06CC\u062F\u061B \u067E\u0646\u0644 \u06CC\u06A9 \u0622\u062F\u0631\u0633 SOCKS \u0644\u0648\u06A9\u0627\u0644 \u0628\u0631\u0627\u06CC \u0647\u0645\u0627\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0628\u0647 \u0634\u0645\u0627 \u0645\u06CC\u200C\u062F\u0647\u062F.")} action={<Link href="/nodes" className="btn btn-primary"><Icon name="plus" size={16}/>{" " + i18nT("\u0633\u0627\u062E\u062A \u0644\u0648\u06A9\u06CC\u0634\u0646")}</Link>}/>) : (<>
              <SlidePage k={nCur}>
                <div className="grid gap-4 md:grid-cols-2">
                  {nItems.map((n) => {
                    const l = n.live ?? EMPTY_LIVE;
                    const latSeries = n.history.map((x) => (x.ok && x.ms ? x.ms : 0));
                    return (<Card key={n.node.id}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-base font-bold">{n.node.name}</div>
                            <div className="ltr mt-1 text-xs text-slate-500" dir="ltr">{n.node.ip || i18nT("IP \u062B\u0628\u062A \u0646\u0634\u062F\u0647")}</div>
                          </div>
                          <StatusBadge n={n} live={d.live}/>
                        </div>
                        <div className="mt-4 flex items-center justify-between text-[0.7rem] text-slate-500">
                          <span>{i18nT("\u062A\u0623\u062E\u06CC\u0631")}</span>
                          <span>{n.state?.latencyMs ? <L>{n.state.latencyMs} ms</L> : "—"}</span>
                        </div>
                        <AreaChart series={[{ values: latSeries, color: C.emerald }]} height={48}/>
                        <div className="mt-3 flex items-center justify-between text-[0.7rem] text-slate-500">
                          <span>{i18nT("\u0633\u0631\u0639\u062A \u0632\u0646\u062F\u0647")}</span>
                          <SpeedBox up={l.cur.up} down={l.cur.down}/>
                        </div>
                        <AreaChart series={dlSeries(l)} height={48}/>
                        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="glass-flat py-2"><div className="text-slate-500">{i18nT("\u062A\u0631\u0627\u0641\u06CC\u06A9")}</div><div className="mt-0.5 font-bold"><L>{fmtBytes(n.traffic.up + n.traffic.down)}</L></div></div>
                          <div className="glass-flat py-2"><div className="text-slate-500">{i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062E\u0631\u0648\u062C\u06CC")}</div><div className="ltr mt-0.5 truncate px-1 font-bold" dir="ltr">{n.state?.exitIp ?? "—"}</div></div>
                          <div className="glass-flat py-2"><div className="text-slate-500">{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u062A\u0633\u062A")}</div><div className="mt-0.5 font-bold">{n.state ? timeAgo(n.state.checkedAt) : "—"}</div></div>
                        </div>
                        {n.state && n.state.online === false && n.state.reason && (<div className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-xs leading-6 text-rose-200">{n.state.reason}</div>)}
                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-4">
                          <span className="ltr text-slate-400" dir="ltr">127.0.0.1:{n.node.socksPort}</span>
                          <CopyButton text={`127.0.0.1:${n.node.socksPort}`} label={i18nT("\u06A9\u067E\u06CC SOCKS")}/>
                        </div>
                      </Card>);
                })}
                </div>
              </SlidePage>
              {nPages > 1 && <Pager page={nCur + 1} pages={nPages} onChange={(p) => setNodePage(p - 1)}/>}
            </>)}
        </section>) : (!d.bridge && (<div className="mt-8">
            <Empty icon="link" title={i18nT("\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0647\u0646\u0648\u0632 \u0628\u0647 \u067E\u0648\u0631\u062A\u0627\u0644 \u0648\u0635\u0644 \u0646\u0634\u062F\u0647")} body={i18nT("\u062F\u0631 \u067E\u0646\u0644 \u0627\u06CC\u0631\u0627\u0646 \u0628\u0631\u0627\u06CC \u0647\u0645\u06CC\u0646 \u0633\u0631\u0648\u0631 \u06CC\u06A9 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0628\u0633\u0627\u0632\u06CC\u062F\u060C Bundle \u0631\u0627 \u06A9\u067E\u06CC \u06A9\u0646\u06CC\u062F \u0648 \u0627\u06CC\u0646\u062C\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.")} action={<Link href="/tunnel" className="btn btn-primary"><Icon name="link" size={16}/>{" " + i18nT("\u0648\u0627\u0631\u062F \u06A9\u0631\u062F\u0646 Bundle")}</Link>}/>
          </div>))}

      <section className="dash-section">
        <div className="dash-section-head justify-between">
          <h2>{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u0631\u0648\u06CC\u062F\u0627\u062F\u0647\u0627")}</h2>
          <Link href="/service" className="text-[0.7rem] text-cyan-300/80 hover:underline">{i18nT("\u0647\u0645\u0647 \u0631\u0648\u06CC\u062F\u0627\u062F\u0647\u0627")}</Link>
        </div>
        <div className="glass dash-event-list divide-y divide-white/[0.05] overflow-hidden">
          {d.events.length === 0 && <div className="p-5 text-center text-xs text-slate-600">{i18nT("\u0631\u0648\u06CC\u062F\u0627\u062F\u06CC \u062B\u0628\u062A \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</div>}
          {d.events.slice(0, 5).map((e) => (<div key={e.id} className="flex items-start gap-3 px-4 py-2 text-xs">
              <span className={`mt-2 dot shrink-0 opacity-70 ${e.level === "error" ? "text-rose-400" : e.level === "warn" ? "text-amber-400" : e.level === "ok" ? "text-emerald-400" : "text-cyan-300"}`}/>
              <span className="flex-1 leading-6 text-slate-400">{runtimeT(e.message)}</span>
              <span className="shrink-0 pt-0.5 text-[0.68rem] text-slate-600">{timeAgo(e.at)}</span>
            </div>))}
        </div>
      </section>
    </div>);
}
