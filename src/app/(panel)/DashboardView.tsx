"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { dashboardAction, probeAction } from "@/app/actions";
import { AreaChart, Ring, type Series } from "@/components/Chart";
import Pager, { SlidePage } from "@/components/Pager";
import { CopyButton, Empty, Icon, PageHeader, Spinner, fmtBytes, timeAgo } from "@/components/ui";
import type { Dashboard, DashNode, LiveView } from "@/lib/dashboard";
import CdnMonitor from "./tunnel/CdnMonitor";
import ExitMonitor from "./exits/ExitMonitor";
import BridgeMonitors from "./BridgeMonitors";

const EMPTY_LIVE: LiveView = { up: [], down: [], cur: { up: 0, down: 0 } };
const C = {
  cyan: "#22d3ee",
  violet: "#a78bfa",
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
  if (sec === null || !Number.isFinite(sec)) return "—";
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function L({ children }: { children: React.ReactNode }) {
  return (
    <span dir="ltr" className="inline-block tabular-nums" style={{ unicodeBidi: "isolate" }}>
      {children}
    </span>
  );
}

/** آپ‌تایم Xray و OS؛ هر ثانیه روی سمت مرورگر شمارش می‌شود. */
function UptimeText({ xray, os }: { xray: number | null; os: number | null }) {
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

  return (
    <span dir="ltr" className="inline-block text-xs tabular-nums text-slate-400">
      Uptime : Xray » {fmtUptime(xr)} - OS » {fmtUptime(ot)}
    </span>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`glass p-5 ${className}`}>{children}</div>;
}

function Stat({ icon, label, value, sub, color }: { icon: string; label: string; value: React.ReactNode; sub?: React.ReactNode; color: string }) {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <span className="text-[0.8rem] text-slate-400">{label}</span>
        <span style={{ color }}>
          <Icon name={icon} size={18} />
        </span>
      </div>
      <div className="mt-3 text-[1.6rem] font-bold leading-none tracking-tight tabular-nums">{value}</div>
      {sub && <div className="mt-2 text-xs text-slate-500">{sub}</div>}
    </Card>
  );
}

function Gauge({ icon, label, pct, sub }: { icon: string; label: string; pct: number; sub: React.ReactNode }) {
  const color = tone(pct);
  return (
    <Card>
      <div className="flex items-center justify-between">
        <span className="text-[0.8rem] text-slate-400">{label}</span>
        <span style={{ color }}>
          <Icon name={icon} size={18} />
        </span>
      </div>
      <div className="mt-4 flex items-center gap-4">
        <div className="relative grid h-16 w-16 shrink-0 place-items-center">
          <Ring pct={pct} color={color} />
          <span className="absolute text-sm font-bold tabular-nums" dir="ltr">{Math.round(pct)}%</span>
        </div>
        <div className="min-w-0 text-xs leading-6 text-slate-500">{sub}</div>
      </div>
    </Card>
  );
}

function SpeedBox({ up, down }: { up: number; down: number }) {
  return (
    <div className="flex items-center gap-3 text-xs tabular-nums" dir="ltr">
      <span style={{ color: C.dl }}>↓ {fmtRate(down)}</span>
      <span style={{ color: C.ul }}>↑ {fmtRate(up)}</span>
    </div>
  );
}

function Legend({ down, up }: { down?: number; up?: number }) {
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1 text-[0.72rem] text-slate-400">
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: C.dl }} />
        دانلود
        {down !== undefined && <b className="font-semibold" style={{ color: C.dl }}><L>{fmtBytes(down)}</L></b>}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2 w-2 rounded-full" style={{ background: C.ul }} />
        آپلود
        {up !== undefined && <b className="font-semibold" style={{ color: C.ul }}><L>{fmtBytes(up)}</L></b>}
      </span>
    </div>
  );
}

function StatusBadge({ n, live }: { n: DashNode; live: boolean }) {
  if (!n.node.enabled) return <span className="badge badge-mute"><span className="dot" />غیرفعال</span>;
  if (!live) return <span className="badge badge-mute"><span className="dot" />بدون Xray</span>;
  if (!n.state || n.state.online === null) return <span className="badge badge-warn"><span className="dot" />در حال سنجش</span>;
  return n.state.online ? (
    <span className="badge badge-ok"><span className="dot dot-live" />متصل</span>
  ) : (
    <span className="badge badge-bad"><span className="dot" />قطع</span>
  );
}

export default function DashboardView({ initial, hasDomain, fouOn }: { initial: Dashboard; hasDomain: boolean; fouOn: boolean }) {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [nodePage, setNodePage] = useState(0);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current || document.hidden) return;
    inFlight.current = true;
    try {
      const r = await dashboardAction();
      if (r.ok && r.data) setD(r.data);
    } catch {
      /* ignore */
    } finally {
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
      if (r.ok && r.data) setD(r.data);
    } finally {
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
    { done: hasDomain, text: "دامنه‌ی پشت CDN را در «تنظیمات تانل» وارد کنید", href: "/tunnel" },
    { done: d.nodes.length > 0, text: "برای هر سرور خارج یک «لوکیشن» بسازید", href: "/nodes" },
    { done: d.service.active, text: "«ذخیره و اعمال» را بزنید تا تانل بالا بیاید", href: "/tunnel" },
    { done: online > 0, text: "Bundle را در پنل سرور خارج وارد کنید تا لوکیشن «متصل» شود", href: "/nodes" },
  ];
  const showGuide = iran && !fouOn && !steps.every((x) => x.done);

  return (
    <div>
      <PageHeader
        title="داشبورد"
        subtitle={iran ? "وضعیت زنده‌ی سرور و تانل‌ها؛ هر ۴ ثانیه به‌روز می‌شود." : "وضعیت زنده‌ی سرور و بریج این سرور خارج."}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <UptimeText xray={d.service.uptimeSec} os={s ? s.uptime : null} />
            {iran && d.live && (
              <button className="btn" onClick={probe} disabled={busy}>
                {busy ? <Spinner /> : <Icon name="refresh" size={16} />} تست همین حالا
              </button>
            )}
          </div>
        }
      />

      {!d.live && (
        <div className="glass mb-6 flex items-start gap-3 border-amber-400/25 p-4 text-sm leading-7">
          <Icon name="info" className="mt-1 shrink-0 text-amber-300" />
          <div>
            <b className="text-amber-200">حالت پیش‌نمایش:</b> Xray/systemd روی این ماشین نصب نیست و تانل واقعی اجرا نمی‌شود.
          </div>
        </div>
      )}

      {!iran && d.bridge?.revoked && (
        <div className="glass mb-6 flex items-start gap-3 border-rose-400/30 p-4 text-sm leading-7 text-rose-200">
          <Icon name="alert" className="mt-1 shrink-0 text-rose-300" />
          <div>
            <b>پورتال این بریج را نپذیرفت.</b> لوکیشن در پورتال حذف شده یا UUID آن چرخیده است؛ تا وارد کردن Bundle جدید، این بریج در پورتال فعال نیست.
          </div>
        </div>
      )}

      {showGuide && (
        <div className="glass mb-6 p-5">
          <div className="mb-4 flex items-center gap-2 font-bold"><Icon name="bolt" className="text-cyan-300" size={18} /> راه‌اندازی در ۴ قدم</div>
          <ol className="grid gap-2.5 sm:grid-cols-2">
            {steps.map((x, i) => (
              <li key={i}>
                <Link href={x.href} className="glass-flat flex items-center gap-3 p-3 transition hover:border-cyan-400/30">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${x.done ? "bg-emerald-400/20 text-emerald-300" : "bg-white/[0.06] text-slate-400"}`}>
                    {x.done ? <Icon name="check" size={15} /> : i + 1}
                  </span>
                  <span className={`text-sm leading-6 ${x.done ? "text-slate-500 line-through" : "text-slate-200"}`}>{x.text}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon="power" label="سرویس Xray" color={d.service.active ? C.emerald : "#94a3b8"} value={d.service.active ? "فعال" : "خاموش"} sub={d.service.version ? <L>{d.service.version}</L> : d.live ? "—" : "نصب نیست"} />
        {iran ? (
          <>
            <Stat icon="nodes" label="لوکیشن‌های متصل" color={C.cyan} value={<L>{online}<span className="text-base text-slate-500"> / {enabled.length}</span></L>} sub={<><L>{d.nodes.length}</L> لوکیشن ثبت‌شده</>} />
            <Stat icon="bolt" label="میانگین تأخیر" color={C.amber} value={avg !== null ? <L>{avg}<span className="text-base text-slate-500"> ms</span></L> : "—"} sub="از مسیر کامل تانل" />
            <Stat
              icon="globe"
              label="ترافیک کل (تجمعی)"
              color={C.violet}
              value={<L>{fmtBytes(totalUp + totalDown)}</L>}
              sub={
                <span className="flex flex-wrap gap-x-3">
                  <span style={{ color: C.ul }}>↑ <L>{fmtBytes(totalUp)}</L></span>
                  <span style={{ color: C.dl }}>↓ <L>{fmtBytes(totalDown)}</L></span>
                </span>
              }
            />
          </>
        ) : (
          <>
            <Stat icon="link" label="لوکیشن این سرور" color={C.cyan} value={d.bridge?.name ?? "—"} sub={d.bridge ? "Bundle وارد شده" : "Bundle وارد نشده"} />
            <Stat icon="tunnel" label="مسیرهای تعریف‌شده" color={C.violet} value={<L>{d.bridge?.paths ?? 0}</L>} sub="CDN × پروتکل" />
            <Stat icon="bolt" label="اتصال زنده به پورتال" color={d.bridge?.connections ? C.emerald : C.rose} value={<L>{d.bridge?.connections ?? 0}</L>} sub={d.bridge?.revoked ? "پورتال بریج را نپذیرفت" : d.bridge?.connections ? "تانل برقرار است" : "اتصالی دیده نمی‌شود"} />
          </>
        )}
      </div>

      {s ? (
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Gauge icon="service" label="CPU" pct={s.cpu} sub={<><L>{s.cpus}</L> هسته</>} />
          <Gauge icon="dashboard" label="RAM" pct={memPct} sub={<><L>{fmtBytes(s.memUsed)}</L> از <L>{fmtBytes(s.memTotal)}</L></>} />
          <Gauge icon="nodes" label="دیسک" pct={diskPct} sub={<><L>{fmtBytes(s.diskUsed)}</L> از <L>{fmtBytes(s.diskTotal)}</L></>} />
          <Gauge icon="bolt" label="بار سیستم (1 دقیقه)" pct={loadPct} sub={<>Load: <L>{s.load1.toFixed(2)}</L></>} />
        </div>
      ) : (
        <div className="glass mt-6 p-5 text-sm text-slate-500">پایش منابع سیستم روی این ماشین در دسترس نیست.</div>
      )}

      <div className="mt-6 grid items-stretch gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card className="flex flex-1 flex-col">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold">ترافیک تانل‌ها (زنده)</div>
              <SpeedBox up={tot.cur.up} down={tot.cur.down} />
            </div>
            <AreaChart series={dlSeries(tot)} height={CHART_H} />
            <div className="mt-auto pt-3">
              <Legend down={iran ? totalDown : undefined} up={iran ? totalUp : undefined} />
            </div>
          </Card>

          {s && (
            <Card className="flex flex-1 flex-col">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold">{iran ? "شبکه سرور (زنده)" : "ترافیک شبکه سرور (زنده)"}</div>
                <SpeedBox up={s.txRate} down={s.rxRate} />
              </div>
              <AreaChart series={[{ values: d.sys.rx, color: C.dl }, { values: d.sys.tx, color: C.ul }]} height={CHART_H} />
              <div className="mt-auto pt-3">
                <Legend down={s.rxTotal} up={s.txTotal} />
              </div>
            </Card>
          )}
        </div>

        <Card>
          <div className="mb-3 font-bold">سرعت هر پروتکل</div>
          <div className="grid gap-2">
            {d.tunnelPorts.length === 0 && <div className="text-sm text-slate-500">پروتکل تانل CDN فعالی نیست.</div>}
            {d.tunnelPorts.map((p) => {
              const l = d.liveTraffic[`proto:${p.proto}`] ?? EMPTY_LIVE;
              return (
                <div key={p.proto} className={`glass-flat px-3 py-2.5 ${p.inUse ? "ring-1 ring-emerald-400/40" : ""}`} dir="ltr">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold"><span>{PROTO_NAME[p.proto] ?? p.proto}</span>{p.inUse && <span className="badge badge-ok text-[0.6rem]">در حال عبور ترافیک</span>}</span>
                    <span className="tabular-nums text-slate-500">:{p.port}</span>
                  </div>
                  <div className="mt-1.5">
                    <AreaChart series={dlSeries(l)} height={36} />
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-2 text-[0.7rem] tabular-nums">
                    <span style={{ color: C.dl }}>↓ {fmtRate(l.cur.down)}</span>
                    <span style={{ color: C.ul }}>↑ {fmtRate(l.cur.up)}</span>
                    <span className="text-right text-slate-400">Ping {p.ms !== null ? `${p.ms} ms` : "—"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {showMonitor && (
        <section className="mt-8">
          <h2 className="mb-4 text-lg font-bold">مانیتورینگ و سوئیچ</h2>
          <BridgeMonitors />
          {iran === false && (
            <div className="mt-6">
              <ExitMonitor variant="dashboard" />
            </div>
          )}
        </section>
      )}

      {iran ? (
        <section className="mt-8">
          <h2 className="mb-4 text-lg font-bold">لوکیشن‌ها</h2>
          {d.nodes.length === 0 ? (
            <Empty icon="nodes" title="هنوز لوکیشنی نساخته‌اید" body="برای هر سرور خارج یک لوکیشن بسازید؛ پنل یک آدرس SOCKS لوکال برای همان لوکیشن به شما می‌دهد." action={<Link href="/nodes" className="btn btn-primary"><Icon name="plus" size={16} /> ساخت لوکیشن</Link>} />
          ) : (
            <>
              <SlidePage k={nCur}>
                <div className="grid gap-4 md:grid-cols-2">
                  {nItems.map((n) => {
                    const l = n.live ?? EMPTY_LIVE;
                    const latSeries = n.history.map((x) => (x.ok && x.ms ? x.ms : 0));
                    return (
                      <Card key={n.node.id}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-base font-bold">{n.node.name}</div>
                            <div className="ltr mt-1 text-xs text-slate-500" dir="ltr">{n.node.ip || "IP ثبت نشده"}</div>
                          </div>
                          <StatusBadge n={n} live={d.live} />
                        </div>
                        <div className="mt-4 flex items-center justify-between text-[0.7rem] text-slate-500">
                          <span>تأخیر</span>
                          <span>{n.state?.latencyMs ? <L>{n.state.latencyMs} ms</L> : "—"}</span>
                        </div>
                        <AreaChart series={[{ values: latSeries, color: C.emerald }]} height={48} />
                        <div className="mt-3 flex items-center justify-between text-[0.7rem] text-slate-500">
                          <span>سرعت زنده</span>
                          <SpeedBox up={l.cur.up} down={l.cur.down} />
                        </div>
                        <AreaChart series={dlSeries(l)} height={48} />
                        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="glass-flat py-2"><div className="text-slate-500">ترافیک</div><div className="mt-0.5 font-bold"><L>{fmtBytes(n.traffic.up + n.traffic.down)}</L></div></div>
                          <div className="glass-flat py-2"><div className="text-slate-500">آی‌پی خروجی</div><div className="ltr mt-0.5 truncate px-1 font-bold" dir="ltr">{n.state?.exitIp ?? "—"}</div></div>
                          <div className="glass-flat py-2"><div className="text-slate-500">آخرین تست</div><div className="mt-0.5 font-bold">{n.state ? timeAgo(n.state.checkedAt) : "—"}</div></div>
                        </div>
                        {n.state && n.state.online === false && n.state.reason && (
                          <div className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-xs leading-6 text-rose-200">{n.state.reason}</div>
                        )}
                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-4">
                          <span className="ltr text-slate-400" dir="ltr">127.0.0.1:{n.node.socksPort}</span>
                          <CopyButton text={`127.0.0.1:${n.node.socksPort}`} label="کپی SOCKS" />
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </SlidePage>
              {nPages > 1 && <Pager page={nCur + 1} pages={nPages} onChange={(p) => setNodePage(p - 1)} />}
            </>
          )}
        </section>
      ) : (
        !d.bridge && (
          <div className="mt-8">
            <Empty icon="link" title="این سرور هنوز به پورتال وصل نشده" body="در پنل ایران برای همین سرور یک لوکیشن بسازید، Bundle را کپی کنید و اینجا وارد کنید." action={<Link href="/tunnel" className="btn btn-primary"><Icon name="link" size={16} /> وارد کردن Bundle</Link>} />
          </div>
        )
      )}

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-400">آخرین رویدادها</h2>
          <Link href="/service" className="text-[0.7rem] text-cyan-300/80 hover:underline">همه رویدادها</Link>
        </div>
        <div className="glass divide-y divide-white/[0.05] overflow-hidden">
          {d.events.length === 0 && <div className="p-5 text-center text-xs text-slate-600">رویدادی ثبت نشده است.</div>}
          {d.events.slice(0, 5).map((e) => (
            <div key={e.id} className="flex items-start gap-3 px-4 py-2 text-xs">
              <span className={`mt-2 dot shrink-0 opacity-70 ${e.level === "error" ? "text-rose-400" : e.level === "warn" ? "text-amber-400" : e.level === "ok" ? "text-emerald-400" : "text-cyan-300"}`} />
              <span className="flex-1 leading-6 text-slate-400">{e.message}</span>
              <span className="shrink-0 pt-0.5 text-[0.68rem] text-slate-600">{timeAgo(e.at)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
