"use client";
import { currentUiLang, i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    clearBridgeCleanBlacklistAction,
    getBridgeCleanIpAction,
    saveBridgeCleanIpAction,
    saveBridgeCleanSettingsAction,
    setBridgeCleanAutoAction,
    type BridgeCleanIpData,
    type BridgeMonView,
    type BridgesData,
    type CleanIpHealth,
    type CleanSwitchInfo,
    type CleanSettings,
} from "@/app/bridge-actions";
import { Icon, Spinner, Switch, useUI } from "@/components/ui";
import { broadcastCleanIpsChanged, onCleanIpsChanged } from "@/lib/clean-sync";
import { CDN_LABEL, CDNS, PROTOS, type Cdn, type Proto } from "@/lib/types";
const PROTO_NAME: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const NUM_FIELDS: { key: keyof CleanSettings; label: string; min: number; max: number }[] = [
    { key: "betterPct", label: "آستانه‌ی بهتر بودن (٪)", min: 1, max: 90 },
    { key: "minGainMs", label: "حداقل اختلاف پینگ (ms)", min: 0, max: 1000 },
    { key: "confirmRounds", label: "تعداد راندهای تأیید", min: 1, max: 10 },
    { key: "cooldownMin", label: "فاصله‌ی سوئیچ‌ها (دقیقه)", min: 0, max: 1440 },
    { key: "maxCandidates", label: "تعداد کاندیدهای بررسی", min: 1, max: 10 },
    { key: "blacklistMin", label: "مدت کنارگذاری IP ناموفق (دقیقه)", min: 0, max: 1440 },
];
/**
 * مانیتور آی‌پی تمیز بریج: کادر دستی جدا برای هر CDN + سوئیچ خودکار مشترک،
 * اما دو مانیتور مستقل برای Cloudflare و Arvan؛ هر مانیتور فقط سه پروتکل همان CDN را می‌سنجد
 * و آی‌پی فعال همان CDN را از لیست اسکن‌شده‌ی همان CDN انتخاب می‌کند.
 */
export default function CleanIpPicker({ b, onData }: {
    b: BridgeMonView;
    onData?: (d: BridgesData) => void;
}) {
    const { notify, toast } = useUI();
    const [data, setData] = useState<BridgeCleanIpData | null>(null);
    const [inputs, setInputs] = useState<Record<Cdn, string>>({ cloudflare: "", arvan: "" });
    const [dirty, setDirty] = useState<Record<Cdn, boolean>>({ cloudflare: false, arvan: false });
    const [settingsDraft, setSettingsDraft] = useState<CleanSettings | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const dirtyRef = useRef<Record<Cdn, boolean>>({ cloudflare: false, arvan: false });
    const settingsDirtyRef = useRef(false);
    const load = useCallback(async () => {
        try {
            const r = await getBridgeCleanIpAction(b.id);
            if (r.ok && r.data) {
                setData(r.data);
                setInputs((prev) => {
                    const next = { ...prev };
                    for (const cdn of CDNS) if (!dirtyRef.current[cdn]) next[cdn] = r.data!.state.manualIps[cdn] || "";
                    return next;
                });
                if (!settingsDirtyRef.current) {
                    setSettingsDraft(r.data.settings);
                }
            }
        }
        catch {
            /* ignore */
        }
    }, [b.id]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const off = onCleanIpsChanged(() => void load());
        const t = setInterval(() => { if (!document.hidden) void load(); }, 3000);
        const vis = () => { if (!document.hidden) void load(); };
        document.addEventListener("visibilitychange", vis);
        return () => {
            off();
            clearInterval(t);
            document.removeEventListener("visibilitychange", vis);
        };
    }, [load]);
    function changeInput(cdn: Cdn, v: string) {
        dirtyRef.current[cdn] = true;
        setDirty((prev) => ({ ...prev, [cdn]: true }));
        setInputs((prev) => ({ ...prev, [cdn]: v }));
    }
    async function saveManual(cdn: Cdn, value = inputs[cdn]) {
        setBusy(`save:${cdn}`);
        try {
            const v = value.trim();
            const r = await saveBridgeCleanIpAction(b.id, cdn, v || null);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, v ? i18nTV("آی‌پی تمیز ⟦0⟧ اعمال شد", `${v} · ${CDN_LABEL[cdn]}`) : i18nTV("آی‌پی تمیز دستی ⟦0⟧ پاک شد؛ از لیست اسکن‌شده انتخاب می‌شود", CDN_LABEL[cdn]));
            if (r.ok) {
                dirtyRef.current[cdn] = false;
                setDirty((prev) => ({ ...prev, [cdn]: false }));
                if (r.data)
                    onData?.(r.data);
                broadcastCleanIpsChanged();
                await load();
            }
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setBusy(null);
        }
    }
    async function toggleAuto(on: boolean) {
        setBusy("auto");
        try {
            const r = await setBridgeCleanAutoAction(b.id, on);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, on ? i18nT("سوئیچ خودکار آی‌پی تمیز روشن شد") : i18nT("سوئیچ خودکار آی‌پی تمیز خاموش شد"));
            if (r.data)
                onData?.(r.data);
            broadcastCleanIpsChanged();
            await load();
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setBusy(null);
        }
    }
    async function saveSettings() {
        if (!settingsDraft)
            return;
        setBusy("settings");
        try {
            const r = await saveBridgeCleanSettingsAction(b.id, settingsDraft);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nT("تنظیمات سوئیچ خودکار ذخیره شد"));
            if (r.ok) {
                settingsDirtyRef.current = false;
                if (r.data) {
                    setSettingsDraft(r.data.settings);
                    setData(r.data);
                }
                await load();
            }
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setBusy(null);
        }
    }
    async function clearBlacklist() {
        setBusy("blacklist");
        try {
            const r = await clearBridgeCleanBlacklistAction(b.id);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nT("لیست سیاه موقت پاک شد."));
            if (r.data)
                setData(r.data);
            await load();
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setBusy(null);
        }
    }
    const state = data?.state ?? { manualIps: { cloudflare: "", arvan: "" }, auto: false, cdns: { cloudflare: { activeIp: "" }, arvan: { activeIp: "" } } };
    const locale = currentUiLang() === "en" ? "en-GB" : "fa-IR";
    const fmtTime = (at?: number) => (at ? new Date(at).toLocaleTimeString(locale) : "—");
    const healthOf = (cdn: Cdn): CleanIpHealth | undefined => data?.health.find((h) => h.cdn === cdn);
    const switchOf = (cdn: Cdn): CleanSwitchInfo | undefined => data?.switchInfo?.[cdn];
    const latestSwitch = Object.values(data?.switchInfo ?? {}).filter((x): x is CleanSwitchInfo => !!x?.at).sort((a, x) => x.at - a.at)[0];
    return (<div className="glass-flat min-w-0 p-4 sm:p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 font-bold">
          <Icon name="shield" size={17} className="shrink-0 text-cyan-300"/>{" "}
          <span className="min-w-0 break-words">{i18nT("مانیتور آی‌پی تمیز")}</span>
        </div>
        <span className="badge badge-mute text-[0.65rem]">{i18nT("دو مانیتور مستقل برای دو CDN")}</span>
      </div>
      <p className="mb-4 text-xs leading-6 text-slate-500">{i18nT("برای هر CDN یک کادر دستی جداگانه است؛ هر IP فقط روی همان CDN و همه‌ی پروتکل‌های آن اعمال می‌شود. اگر کادر خالی باشد، همان CDN بهترین IP سالم لیست خودش را جداگانه انتخاب می‌کند. مانیتور Cloudflare فقط سه پروتکل Cloudflare و مانیتور Arvan فقط سه پروتکل Arvan را می‌سنجد.")}</p>

      <div className="grid min-w-0 gap-3 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
        {CDNS.map((cdn) => {
            const manual = state.manualIps[cdn] || "";
            const val = inputs[cdn] || "";
            return (<label key={cdn} className="block min-w-0">
                <span className="mb-1.5 block text-[0.72rem] font-medium text-slate-400">{i18nTV("آی‌پی تمیز دستی ⟦0⟧ (برای همه‌ی پروتکل‌های همین CDN)", CDN_LABEL[cdn])}</span>
                <div className="flex min-w-0 flex-wrap gap-2">
                  <input className="field ltr font-vazir min-w-0 flex-1 basis-[10rem]" dir="ltr" inputMode="text" spellCheck={false}
                    placeholder={i18nT("مثلاً 104.16.1.1 (خالی = خودکار از لیست اسکن‌شده)")}
                    value={val} disabled={!!busy}
                    onChange={(e) => changeInput(cdn, e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void saveManual(cdn); }}/>
                  <button className="btn btn-primary btn-sm h-10" disabled={!!busy || (!dirty[cdn] && !val && !manual)} onClick={() => void saveManual(cdn)}>
                    {busy === `save:${cdn}` ? <Spinner size={14}/> : <Icon name="check" size={14}/>}{" " + i18nT("ذخیره و اعمال") + " "}
                  </button>
                  {(val || manual) && (<button className="btn btn-sm h-10" disabled={!!busy} onClick={() => { changeInput(cdn, ""); void saveManual(cdn, ""); }} title={i18nT("خالی کردن کادر و استفاده از لیست اسکن‌شده")}>
                      {i18nT("خالی کردن")}
                    </button>)}
                </div>
              </label>);
        })}
        <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 xl:justify-start">
          <span className="text-xs text-slate-400">{i18nT("سوئیچ خودکار")}</span>
          <Switch checked={state.auto} label={i18nT("سوئیچ خودکار آی‌پی تمیز")} disabled={!!busy} onChange={(v) => void toggleAuto(v)}/>
        </div>
      </div>

      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-xs">
        <span className="text-slate-500">{i18nT("آی‌پی تمیز فعال:")}</span>
        {CDNS.map((c) => {
            const ip = state.cdns[c]?.activeIp || "";
            return (<span key={c} className={"badge ltr max-w-full overflow-hidden text-ellipsis " + (ip ? "badge-ok" : "badge-mute")} dir="ltr" title={ip}>
                <span className="font-sans">{CDN_LABEL[c]}:</span>{" "}{ip || i18nT("هنوز انتخاب نشده")}
              </span>);
        })}
        {latestSwitch?.at && (<span className="text-slate-500">{i18nT("آخرین سوئیچ:")}{" "}{fmtTime(latestSwitch.at)}</span>)}
      </div>
      {latestSwitch && (<p className="mt-2 break-words text-[0.65rem] leading-5 text-slate-500">
          {latestSwitch.cdn ? CDN_LABEL[latestSwitch.cdn] + " · " : ""}
          {latestSwitch.from && latestSwitch.to ? (<><span className="ltr" dir="ltr">{latestSwitch.from} → {latestSwitch.to}{latestSwitch.ms != null ? ` · ${latestSwitch.ms} ms` : ""}</span>{" · "}</>) : null}
          {latestSwitch.note ? runtimeT(latestSwitch.note) : null}
        </p>)}

      <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
        {CDNS.map((cdn) => {
            const prov = b.cdn.providers.find((x) => x.cdn === cdn);
            const isOff = !!prov && !prov.enabled;
            const active = state.cdns[cdn]?.activeIp || "";
            const manual = state.manualIps[cdn] || "";
            const h = healthOf(cdn);
            const si = switchOf(cdn);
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
            const activeProto = routes.filter((rt) => rt.ok === true).length;
            return (<section key={cdn} className={"min-w-0 rounded-xl border p-3.5 " + (isOff ? "border-white/[0.06] bg-white/[0.015] opacity-80" : "border-white/[0.08] bg-white/[0.025]")}>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="grid h-7 w-7 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"><Icon name="globe" size={14}/></span>
                    <span className="font-bold">{CDN_LABEL[cdn]}</span>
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
                            <span className={"inline-flex items-center gap-1 " + rowTone}>
                              {isPending && <Spinner size={11}/>}
                              {label}
                            </span>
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
        })}
      </div>

      {data && data.items.length > 0 && (<details className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">{i18nT("آی‌پی‌های تمیز اسکن‌شده")} ({data.items.length})</summary>
          <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pe-1">
            {data.items.slice(0, 30).map((it) => (<div key={it.cdn + it.ip} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-black/10 px-2.5 py-1.5 text-xs">
                <span className="ltr min-w-0 break-all font-mono text-slate-300" dir="ltr">{it.ip}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-slate-500">
                  <span>{CDN_LABEL[it.cdn]}</span>
                  {PROTOS.map((p) => (<span key={p} className="tabular-nums">{PROTO_NAME[p]} {it.protocols[p]?.latencyMs != null ? `${it.protocols[p]?.latencyMs}ms` : "—"}</span>))}
                  <button type="button" className="btn btn-ghost btn-sm h-6 px-2 text-[0.62rem]" onClick={() => { changeInput(it.cdn, it.ip); }}>{i18nT("استفاده")}</button>
                </span>
              </div>))}
          </div>
        </details>)}

      {data && settingsDraft && (<details className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">{i18nT("تنظیمات هوشمند سوئیچ خودکار")}</summary>
          <p className="mt-2 text-[0.66rem] leading-5 text-slate-500">{i18nT("این مقادیر برای سوئیچ خودکار هر دو CDN این بریج اعمال می‌شوند؛ هر CDN جداگانه ارزیابی می‌شود. کاندیدها با گرم‌کردن و میانه‌ی ۳ نمونه سنجیده می‌شوند؛ کاندید ناموفق تا مدت تعیین‌شده از انتخاب کنار گذاشته می‌شود.")}</p>
          <div className="mt-3 grid min-w-0 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {NUM_FIELDS.map((f) => (<label key={f.key} className="block min-w-0">
                <span className="mb-1 block text-[0.68rem] text-slate-400">{i18nT(f.label)}</span>
                <input type="number" min={f.min} max={f.max} step={1} className="field ltr h-9 w-full" dir="ltr" value={settingsDraft[f.key]} disabled={!!busy} onChange={(e) => {
                settingsDirtyRef.current = true;
                setSettingsDraft({ ...settingsDraft, [f.key]: Number(e.target.value) });
            }}/>
              </label>))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.65rem] text-slate-500">{i18nT("عدد بهتر بودن: درصد سریع‌تر بودن از IP فعلی همان CDN؛ فاصله و لیست سیاه بر حسب دقیقه.")}</span>
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void saveSettings()}>
              {busy === "settings" ? <Spinner size={14}/> : <Icon name="check" size={14}/>}{" " + i18nT("ذخیره تنظیمات") + " "}</button>
          </div>
          {data.blacklisted > 0 && (<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.05] px-3 py-2 text-[0.68rem] text-amber-200">
              <span>{i18nTV("⟦0⟧ آی‌پی ناموفق موقتاً در لیست سیاه است", data.blacklisted)}</span>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void clearBlacklist()}>
                {busy === "blacklist" ? <Spinner size={12}/> : null}{" " + i18nT("پاک کردن لیست سیاه") + " "}</button>
            </div>)}
        </details>)}
    </div>);
}
