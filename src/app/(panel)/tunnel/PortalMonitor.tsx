"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getPortalAction, type PortalData } from "@/app/portal-actions";
import { Icon, Spinner, timeAgo } from "@/components/ui";
import { PROTO_LABEL, type Proto } from "@/lib/types";

const SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const CHALLENGE = "چالش امنیتی Cloudflare";
const PENDING = ["مشکوک", "در حال سنجش"];

export default function PortalMonitor() {
  const [d, setD] = useState<PortalData | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current || document.hidden) return;
    inFlight.current = true;
    try {
      const r = await getPortalAction();
      if (r.ok && r.data) setD(r.data);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  if (!d || d.role !== "iran") return null;

  const cur = d.proto.find((p) => p.inUse)?.proto ?? null;
  const cdnStatus = (x: PortalData["cdn"][number]) =>
    x.blocked ? CHALLENGE : x.ok === null ? "در حال سنجش" : x.down ? "قطع" : x.ok ? "سالم" : "مشکوک";
  const toneOf = (s: string) => (s === "سالم" ? "badge-ok" : s === "قطع" ? "badge-bad" : s === "در حال سنجش" ? "badge-mute" : "badge-warn");

  const enabledCdns = d.cdn.filter((x) => x.enabled);
  const shownCdns = enabledCdns.filter((x) => !PENDING.includes(cdnStatus(x)));

  return (
    <div className="grid items-stretch gap-4 xl:grid-cols-2">
      {/* ── CDN ── */}
      <div className="glass-flat p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold"><Icon name="globe" size={17} className="text-cyan-300" /> مانیتور CDN</div>
          <button className="btn btn-sm" disabled={busy} onClick={async () => { setBusy(true); await load(); setBusy(false); }}>
            {busy ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} تست همین حالا
          </button>
        </div>
        {enabledCdns.length === 0 && <div className="text-sm text-slate-500">CDN فعال با دامنه ندارید.</div>}
        {enabledCdns.length > 0 && shownCdns.length === 0 && (
          <div className="text-sm text-slate-500">CDNها در حال سنجش هستند و بعد از نتیجه‌ی تست نمایش داده می‌شوند.</div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {shownCdns.map((x) => {
            const st = cdnStatus(x);
            return (
              <div key={x.cdn} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{x.label}</span>
                  <span className={`badge ${toneOf(st)}`}><span className="dot" />{st}</span>
                </div>
                <div className="ltr mt-1.5 truncate text-xs text-slate-500" dir="ltr">{x.sni} → {x.addr}</div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                  <span>تأخیر: <b>{x.latencyMs ? `${x.latencyMs} ms` : "—"}</b></span>
                  <span>HTTP: <b>{x.code || "—"}</b></span>
                  {x.checkedAt ? <span className="text-slate-500">{timeAgo(x.checkedAt)}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Protocol ── */}
      <div className="glass-flat p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2 font-bold"><Icon name="tunnel" size={17} className="text-cyan-300" /> مانیتور پروتکل</div>
        <p className="mb-4 text-xs leading-6 text-slate-500">
          وضعیت پروتکل‌ها از دید این سرور نمایش داده می‌شود. پروتکل «در حال استفاده» همانی است که بریج همین الان روی آن وصل است.
        </p>
        {d.proto.length === 0 && <div className="text-sm text-slate-500">هیچ پروتکلی فعال نیست.</div>}
        <div className="grid gap-2">
          {d.proto.map((p) => {
            const st = p.blocked ? CHALLENGE : p.ok === null ? "در حال سنجش" : p.ok ? "سالم" : "قطع";
            const isCur = p.proto === cur;
            return (
              <div key={p.proto} className={`rounded-xl border p-3 ${isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]"}`}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                  <span className="text-sm font-semibold">{SHORT[p.proto]}</span>
                  <span className="flex items-center gap-1.5">
                    {isCur && <span className="badge badge-ok">در حال استفاده</span>}
                    {!(isCur && st === "سالم") && <span className={`badge ${toneOf(st)}`}><span className="dot" />{st}</span>}
                  </span>
                </div>
                <div className="mt-1 text-[0.7rem] text-slate-500">{PROTO_LABEL[p.proto]} · :{p.port}</div>
                <div className="mt-2 flex gap-4 text-xs tabular-nums">
                  <span>تأخیر: <b>{p.latencyMs ? `${p.latencyMs} ms` : "—"}</b></span>
                  <span>HTTP: <b>{p.code || "—"}</b></span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
