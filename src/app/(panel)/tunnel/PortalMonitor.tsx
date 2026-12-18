"use client";
import { i18nT } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { getPortalAction, type PortalData } from "@/app/portal-actions";
import { Icon, Spinner, timeAgo } from "@/components/ui";
import { PROTO_LABEL, type Proto } from "@/lib/types";
const SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const CHALLENGE = "\u0686\u0627\u0644\u0634 \u0627\u0645\u0646\u06CC\u062A\u06CC Cloudflare";
const PENDING = ["مشکوک", "در حال سنجش"];
export default function PortalMonitor() {
    const [d, setD] = useState<PortalData | null>(null);
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);
    const load = useCallback(async () => {
        if (inFlight.current || document.hidden)
            return;
        inFlight.current = true;
        try {
            const r = await getPortalAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        finally {
            inFlight.current = false;
        }
    }, []);
    useEffect(() => {
        void load();
        const t = setInterval(load, 10000);
        return () => clearInterval(t);
    }, [load]);
    if (!d || d.role !== "iran")
        return null;
    const cur = d.proto.find((p) => p.inUse)?.proto ?? null;
    const cdnStatus = (x: PortalData["cdn"][number]) => x.blocked ? i18nT(CHALLENGE) : x.ok === null ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634") : x.down ? i18nT("\u0642\u0637\u0639") : x.ok ? i18nT("\u0633\u0627\u0644\u0645") : i18nT("\u0645\u0634\u06A9\u0648\u06A9");
    const toneOf = (s: string) => (s === i18nT("\u0633\u0627\u0644\u0645") ? "badge-ok" : s === i18nT("\u0642\u0637\u0639") ? "badge-bad" : s === i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634") ? "badge-mute" : "badge-warn");
    const enabledCdns = d.cdn.filter((x) => x.enabled);
    const shownCdns = enabledCdns.filter((x) => !PENDING.some((s) => i18nT(s) === cdnStatus(x)));
    return (<div className="grid min-w-0 items-stretch gap-4 xl:grid-cols-2">
      {/* ── CDN ── */}
      <div className="glass-flat min-w-0 max-w-full p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold"><Icon name="globe" size={17} className="text-cyan-300"/>{" " + i18nT("\u0645\u0627\u0646\u06CC\u062A\u0648\u0631 CDN")}</div>
          <button className="btn btn-sm" disabled={busy} onClick={async () => { setBusy(true); await load(); setBusy(false); }}>
            {busy ? <Spinner size={14}/> : <Icon name="refresh" size={15}/>}{" " + i18nT("\u062A\u0633\u062A \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627") + " "}</button>
        </div>
        {enabledCdns.length === 0 && <div className="text-sm text-slate-500">{i18nT("CDN \u0641\u0639\u0627\u0644 \u0628\u0627 \u062F\u0627\u0645\u0646\u0647 \u0646\u062F\u0627\u0631\u06CC\u062F.")}</div>}
        {enabledCdns.length > 0 && shownCdns.length === 0 && (<div className="text-sm text-slate-500">{i18nT("CDN\u0647\u0627 \u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634 \u0647\u0633\u062A\u0646\u062F \u0648 \u0628\u0639\u062F \u0627\u0632 \u0646\u062A\u06CC\u062C\u0647\u200C\u06CC \u062A\u0633\u062A \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")}</div>)}
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {shownCdns.map((x) => {
            const st = cdnStatus(x);
            return (<div key={x.cdn} className="min-w-0 max-w-full overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{x.label}</span>
                  <span className={`badge ${toneOf(st)}`}><span className="dot"/>{st}</span>
                </div>
                <div className="ltr mt-1.5 break-all text-xs text-slate-500" dir="ltr">{x.sni} → {x.addr}</div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                  <span>{i18nT("\u062A\u0623\u062E\u06CC\u0631:") + " "}<b>{x.latencyMs ? `${x.latencyMs} ms` : "—"}</b></span>
                  <span>HTTP: <b>{x.code || "—"}</b></span>
                  {x.checkedAt ? <span className="text-slate-500">{timeAgo(x.checkedAt)}</span> : null}
                </div>
              </div>);
        })}
        </div>
      </div>

      {/* ── Protocol ── */}
      <div className="glass-flat min-w-0 max-w-full p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2 font-bold"><Icon name="tunnel" size={17} className="text-cyan-300"/>{" " + i18nT("\u0645\u0627\u0646\u06CC\u062A\u0648\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")}</div>
        <p className="mb-4 text-xs leading-6 text-slate-500">{" " + i18nT("\u0648\u0636\u0639\u06CC\u062A \u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627 \u0627\u0632 \u062F\u06CC\u062F \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F. \u067E\u0631\u0648\u062A\u06A9\u0644 \u00AB\u062F\u0631 \u062D\u0627\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647\u00BB \u0647\u0645\u0627\u0646\u06CC \u0627\u0633\u062A \u06A9\u0647 \u0628\u0631\u06CC\u062C \u0647\u0645\u06CC\u0646 \u0627\u0644\u0627\u0646 \u0631\u0648\u06CC \u0622\u0646 \u0648\u0635\u0644 \u0627\u0633\u062A.") + " "}</p>
        {d.proto.length === 0 && <div className="text-sm text-slate-500">{i18nT("\u0647\u06CC\u0686 \u067E\u0631\u0648\u062A\u06A9\u0644\u06CC \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.")}</div>}
        <div className="grid min-w-0 gap-2">
          {d.proto.map((p) => {
            const st = p.blocked ? i18nT(CHALLENGE) : p.ok === null ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634") : p.ok ? i18nT("\u0633\u0627\u0644\u0645") : i18nT("\u0642\u0637\u0639");
            const isCur = p.proto === cur;
            return (<div key={p.proto} className={`min-w-0 max-w-full overflow-hidden rounded-xl border p-3 ${isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]"}`}>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                  <span className="text-sm font-semibold">{SHORT[p.proto]}</span>
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {isCur && <span className="badge badge-ok">{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647")}</span>}
                    {!(isCur && st === i18nT("\u0633\u0627\u0644\u0645")) && <span className={`badge ${toneOf(st)}`}><span className="dot"/>{st}</span>}
                  </span>
                </div>
                <div className="mt-1 text-[0.7rem] text-slate-500">{PROTO_LABEL[p.proto]} · :{p.port}</div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                  <span>{i18nT("\u062A\u0623\u062E\u06CC\u0631:") + " "}<b>{p.latencyMs ? `${p.latencyMs} ms` : "—"}</b></span>
                  <span>HTTP: <b>{p.code || "—"}</b></span>
                </div>
              </div>);
        })}
        </div>
      </div>
    </div>);
}
