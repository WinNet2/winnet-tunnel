"use client";
import { currentUiLang, i18nT } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useState } from "react";
import Pager, { SlidePage } from "@/components/Pager";
import { Icon } from "@/components/ui";
import type { BridgeMonView } from "@/app/bridge-actions";
import { CDN_LABEL, CDNS, PROTOS, type Cdn, type Proto } from "@/lib/types";
const PER_PAGE = 2;
const PROTO_NAME: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
/** مانیتور آی‌پی تمیز در داشبورد بریج؛ تنها نمایش وضعیت، دو کارت CDN در هر صفحه‌ی اسلایدی. */
export default function BridgeCleanIps({ bridges }: {
    bridges: BridgeMonView[];
}) {
    const [page, setPage] = useState(0);
    const locale = currentUiLang() === "en" ? "en-GB" : "fa-IR";
    const fmtTime = (at?: number) => (at ? new Date(at).toLocaleTimeString(locale) : "—");
    const cards = bridges.flatMap((b) => CDNS.map((cdn) => ({ b, cdn })));
    if (cards.length === 0)
        return null;
    const pages = Math.max(1, Math.ceil(cards.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const pageCards = cards.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    return (<div className="mt-4">
      <section className="glass p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold"><Icon name="shield" size={16} className="text-cyan-300"/>{" " + i18nT("مانیتور آی‌پی تمیز") + " "}</div>
          <span className="badge badge-mute text-[0.65rem]">{i18nT("دو مانیتور مستقل برای دو CDN")}</span>
        </div>
        <SlidePage k={cur}>
          <div className="grid min-w-0 items-stretch gap-3 md:grid-cols-2">
            {pageCards.map(({ b, cdn }) => (<CleanIpCard key={`${b.id}:${cdn}`} b={b} cdn={cdn} showBridge={bridges.length > 1} fmtTime={fmtTime}/>))}
          </div>
        </SlidePage>
        {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
      </section>
    </div>);
}
function CleanIpCard({ b, cdn, showBridge, fmtTime }: {
    b: BridgeMonView;
    cdn: Cdn;
    showBridge: boolean;
    fmtTime: (at?: number) => string;
}) {
    const prov = b.cdn.providers.find((x) => x.cdn === cdn);
    const isOff = !!prov && !prov.enabled;
    const active = b.clean?.state.cdns[cdn]?.activeIp || b.cleanIps[cdn] || "";
    const manual = b.clean?.state.manualIps[cdn] || "";
    const h = b.clean?.health.find((x) => x.cdn === cdn);
    const si = b.clean?.switchInfo?.[cdn];
    const switched = !!(active && manual && active !== manual);
    const cdnState = b.cdn.states.find((x) => x.cdn === cdn);
    const inUse = !!prov && prov.enabled && prov.ready && !b.cdn.override.includes(cdn) && !cdnState?.down && b.quota?.level !== 2;
    const anyProtoOn = PROTOS.some((p) => b.proto.flags[p]);
    const status = isOff
        ? i18nT("خاموش")
        : !anyProtoOn
            ? i18nT("بدون پروتکل فعال")
            : !active
                ? i18nT("بدون آی‌پی")
                : h?.ok === true
                    ? i18nT("سالم")
                    : h?.ok === false
                        ? (h.note && (h.note.includes("چالش") || h.note.includes("security")) ? i18nT("چالش امنیتی CDN") : i18nT("قطع"))
                        : i18nT("در حال سنجش");
    const tone = isOff ? "badge-mute" : status === i18nT("سالم") ? "badge-ok" : status === i18nT("قطع") ? "badge-bad" : status === i18nT("خاموش") || status === i18nT("بدون آی‌پی") || status === i18nT("بدون پروتکل فعال") ? "badge-mute" : "badge-warn";
    const routes = h?.routes ?? [];
    return (<section className={"min-w-0 rounded-xl border p-3.5 " + (isOff ? "border-white/[0.06] bg-white/[0.015] opacity-80" : "border-white/[0.08] bg-white/[0.025]")}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"><Icon name="globe" size={14}/></span>
            <span className="font-bold">{CDN_LABEL[cdn]}</span>
            {showBridge && <span className="text-[0.62rem] text-slate-500">{b.name}</span>}
            <span className="text-[0.62rem] text-slate-500">{i18nT("سه پروتکل · فقط همین CDN")}</span>
          </div>
          <span className="flex flex-wrap items-center gap-1.5">
            {inUse && !isOff && h?.ok === true && (<span className="badge badge-ok">{i18nT("فعال")}</span>)}
            <span className={"badge badge-wrap " + tone}><span className="dot"/>{status}</span>
          </span>
        </div>

        <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <span className="text-slate-500">{i18nT("آی‌پی فعال:")}</span>
          {active ? (<span className="badge badge-ok ltr max-w-full overflow-hidden text-ellipsis" dir="ltr" title={active}>{active}</span>) : (<span className="badge badge-mute">{isOff ? i18nT("CDN خاموش") : i18nT("در انتظار انتخاب")}</span>)}
          {switched && (<span className="badge badge-warn ltr max-w-full overflow-hidden text-ellipsis" dir="ltr" title={active}>{i18nT("سوئیچ خودکار روی:")}{" "}{active}</span>)}
          {h?.latencyMs != null && (<span className="tabular-nums text-slate-400">{i18nT("میانه‌ی پینگ:")}{" "}<b dir="ltr">{h.latencyMs} ms</b></span>)}
          {h?.checkedAt && (<span className="text-slate-500">{i18nT("آخرین تست:")}{" "}{fmtTime(h.checkedAt)}</span>)}
        </div>

        <div className="mt-3 space-y-1.5">
          {PROTOS.map((pr) => {
                const rt = routes.find((x) => x.proto === pr);
                const protoOn = !!b.proto.flags[pr];
                const isPending = !!active && !isOff && (!rt || rt.ok === null);
                const ok = !isOff && protoOn && !isPending && rt?.ok === true;
                const bad = !isOff && protoOn && !isPending && rt?.ok === false;
                const label = isOff
                    ? i18nT("CDN خاموش")
                    : !protoOn
                        ? i18nT("پروتکل خاموش")
                        : isPending
                            ? i18nT("در حال سنجش")
                            : ok
                                ? i18nT("سالم")
                                : bad
                                    ? (rt?.note?.includes("چالش") ? i18nT("چالش امنیتی CDN") : i18nT("قطع"))
                                    : i18nT("—");
                const rowTone = ok ? "text-emerald-300" : bad ? "text-rose-300" : isPending ? "text-amber-300" : "text-slate-500";
                return (<div key={pr} className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-white/[0.05] bg-black/10 px-2.5 py-1.5 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={"dot " + (ok ? "bg-emerald-400" : bad ? "bg-rose-400" : isPending ? "bg-amber-400" : "bg-slate-600")}/>
                      <span className="font-semibold text-slate-200">{PROTO_NAME[pr]}</span>
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.66rem] tabular-nums">
                      <span className={"inline-flex items-center gap-1 " + rowTone}>{label}</span>
                      <span className="text-slate-400" dir="ltr">{rt?.latencyMs != null ? `${rt.latencyMs} ms` : "—"}</span>
                      <span className="text-slate-500" dir="ltr">{rt?.code ? `HTTP ${rt.code}` : "—"}</span>
                    </span>
                  </div>);
            })}
        </div>

        {h?.note && (<p className="mt-2.5 break-words text-[0.66rem] leading-5 text-slate-500">{runtimeT(h.note)}</p>)}
        <p className="mt-1.5 break-words text-[0.63rem] leading-5 text-slate-500">
          {si?.at ? (<>{i18nT("آخرین سوئیچ:")}{" "}{fmtTime(si.at)}{si.from && si.to ? <>{" · "}<span className="ltr" dir="ltr">{si.from} → {si.to}{si.ms != null ? ` · ${si.ms} ms` : ""}</span></> : null}</>) : i18nT("هنوز سوئیچی برای این CDN انجام نشده")}
        </p>
      </section>);
}