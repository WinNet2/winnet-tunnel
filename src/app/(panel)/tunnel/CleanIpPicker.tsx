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
    type CleanSettings,
} from "@/app/bridge-actions";
import { Icon, Spinner, Switch, useUI } from "@/components/ui";
import { broadcastCleanIpsChanged, onCleanIpsChanged } from "@/lib/clean-sync";
import { CDN_LABEL, type Proto } from "@/lib/types";
const PROTO_SHORT: Record<Proto, string> = { ws: "WS", httpupgrade: "HU", xhttp: "XH" };
const NUM_FIELDS: { key: keyof CleanSettings; label: string; min: number; max: number }[] = [
    { key: "betterPct", label: "آستانه‌ی بهتر بودن (٪)", min: 1, max: 90 },
    { key: "minGainMs", label: "حداقل اختلاف پینگ (ms)", min: 0, max: 1000 },
    { key: "confirmRounds", label: "تعداد راندهای تأیید", min: 1, max: 10 },
    { key: "cooldownMin", label: "فاصله‌ی سوئیچ‌ها (دقیقه)", min: 0, max: 1440 },
    { key: "maxCandidates", label: "تعداد کاندیدهای بررسی", min: 1, max: 10 },
    { key: "blacklistMin", label: "مدت کنارگذاری IP ناموفق (دقیقه)", min: 0, max: 1440 },
];
/**
 * مانیتور آی‌پی تمیز بریج: یک کادر دستی مشترک برای همه‌ی CDNها و پروتکل‌ها + سوئیچ خودکار.
 * کادر خالی یعنی انتخاب و سوئیچ خودکار از آی‌پی‌های اسکن‌شده.
 */
export default function CleanIpPicker({ b, onData }: {
    b: BridgeMonView;
    onData?: (d: BridgesData) => void;
}) {
    const { notify, toast } = useUI();
    const [data, setData] = useState<BridgeCleanIpData | null>(null);
    const [input, setInput] = useState("");
    const [dirty, setDirty] = useState(false);
    const [settingsDraft, setSettingsDraft] = useState<CleanSettings | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const dirtyRef = useRef(false);
    const settingsDirtyRef = useRef(false);
    const load = useCallback(async () => {
        try {
            const r = await getBridgeCleanIpAction(b.id);
            if (r.ok && r.data) {
                setData(r.data);
                if (!dirtyRef.current) {
                    setInput(r.data.state.manualIp);
                    setDirty(false);
                }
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
        const t = setInterval(load, 15000);
        return () => {
            off();
            clearInterval(t);
        };
    }, [load]);
    function changeInput(v: string) {
        dirtyRef.current = true;
        setDirty(true);
        setInput(v);
    }
    async function saveManual(value = input) {
        setBusy("save");
        try {
            const v = value.trim();
            const r = await saveBridgeCleanIpAction(b.id, v || null);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, v ? i18nTV("آی‌پی تمیز ⟦0⟧ اعمال شد", v) : i18nT("آی‌پی تمیز دستی پاک شد؛ از لیست اسکن‌شده انتخاب می‌شود"));
            if (r.ok) {
                dirtyRef.current = false;
                setDirty(false);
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
    const state = data?.state ?? { manualIp: "", activeIp: "", auto: false };
    const active = state.activeIp || state.manualIp;
    const switched = !!(state.activeIp && state.manualIp && state.activeIp !== state.manualIp);
    const health: CleanIpHealth | undefined = data?.health[0];
    const si = data?.switchInfo;
    const switchTime = si?.at ? new Date(si.at).toLocaleTimeString(currentUiLang() === "en" ? "en-GB" : "fa-IR") : "—";
    return (<div className="glass-flat min-w-0 p-4 sm:p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 font-bold">
          <Icon name="shield" size={17} className="shrink-0 text-cyan-300"/>{" "}
          <span className="min-w-0 break-words">{i18nT("مانیتور آی‌پی تمیز")}</span>
        </div>
        {active && (<span className={"badge shrink-0 " + (health?.ok === true ? "badge-ok" : health?.ok === false ? "badge-bad" : "badge-mute")}>
            <span className="dot"/>{health?.ok === true ? i18nT("سالم") : health?.ok === false ? i18nT("قطع") : i18nT("در حال سنجش")}
          </span>)}
      </div>
      <p className="mb-4 text-xs leading-6 text-slate-500">{i18nT("یک آی‌پی تمیز برای همه‌ی CDNها و همه‌ی پروتکل‌ها. اگر کادر دستی خالی باشد، خودش از آی‌پی‌های اسکن‌شده انتخاب می‌کند و با سوئیچ خودکار هنگام قطع، جایگزین سالم را اعمال می‌کند.")}</p>

      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="block min-w-0">
          <span className="mb-1.5 block text-[0.72rem] font-medium text-slate-400">{i18nT("آی‌پی تمیز دستی (برای همه‌ی CDNها و پروتکل‌ها)")}</span>
          <div className="flex min-w-0 flex-wrap gap-2">
            <input className="field ltr min-w-0 flex-1 basis-[10rem]" dir="ltr" inputMode="text" spellCheck={false}
              placeholder={i18nT("مثلاً 104.16.1.1 (خالی = خودکار از لیست اسکن‌شده)")}
              value={input} disabled={!!busy}
              onChange={(e) => changeInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void saveManual(); }}/>
            <button className="btn btn-primary btn-sm h-10" disabled={!!busy || (!dirty && !input && !state.manualIp)} onClick={() => void saveManual()}>
              {busy === "save" ? <Spinner size={14}/> : <Icon name="check" size={14}/>}{" " + i18nT("ذخیره و اعمال") + " "}
            </button>
            {(input || state.manualIp) && (<button className="btn btn-sm h-10" disabled={!!busy} onClick={() => { changeInput(""); void saveManual(""); }} title={i18nT("خالی کردن کادر و استفاده از لیست اسکن‌شده")}>
                {i18nT("خالی کردن")}
              </button>)}
          </div>
        </label>
        <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 sm:justify-start">
          <span className="text-xs text-slate-400">{i18nT("سوئیچ خودکار")}</span>
          <Switch checked={state.auto} label={i18nT("سوئیچ خودکار آی‌پی تمیز")} disabled={!!busy} onChange={(v) => void toggleAuto(v)}/>
        </div>
      </div>

      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-xs">
        <span className="text-slate-500">{i18nT("آی‌پی تمیز فعلی:")}</span>
        {active ? (<span className="badge badge-ok ltr max-w-full overflow-hidden text-ellipsis" dir="ltr" title={active}>{active}</span>) : (<span className="badge badge-mute">{i18nT("هنوز انتخاب نشده")}</span>)}
        {switched && (<span className="badge badge-warn ltr max-w-full overflow-hidden text-ellipsis" dir="ltr" title={state.activeIp}>{i18nT("سوئیچ خودکار روی:")}{" "}{state.activeIp}</span>)}
        {health?.latencyMs != null && (<span className="tabular-nums text-slate-400">{i18nT("میانه‌ی پینگ:")}{" "}<b dir="ltr">{health.latencyMs} ms</b></span>)}
        {health?.checkedAt ? (<span className="text-slate-500">{i18nT("آخرین تست:")}{" "}{new Date(health.checkedAt).toLocaleTimeString(currentUiLang() === "en" ? "en-GB" : "fa-IR")}</span>) : null}
      </div>

      {health?.note && (<p className="mt-2 break-words text-[0.68rem] leading-6 text-slate-500">{runtimeT(health.note)}</p>)}
      {health?.routes && health.routes.length > 0 && (<div className="mt-2 flex flex-wrap gap-1.5">
          {health.routes.map((rt) => (<span key={rt.cdn + rt.proto} className={"badge text-[0.62rem] " + (rt.ok === false ? "badge-bad" : "badge-mute")}>
              {CDN_LABEL[rt.cdn]} · {PROTO_SHORT[rt.proto]} {rt.ok === false ? i18nT("قطع") : rt.latencyMs != null ? `${rt.latencyMs} ms` : "—"}
            </span>))}
        </div>)}
      <p className="mt-2 break-words text-[0.65rem] leading-5 text-slate-500">
        {si?.at ? (<>{i18nT("آخرین سوئیچ:")}{" "}{switchTime}{si.from && si.to ? <>{" · "}<span className="ltr" dir="ltr">{si.from} → {si.to}{si.ms != null ? ` · ${si.ms} ms` : ""}</span></> : null}{si.note ? <>{" · "}{runtimeT(si.note)}</> : null}</>) : i18nT("هنوز سوئیچی انجام نشده")}
      </p>

      {data && data.items.length > 0 && (<details className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">{i18nT("آی‌پی‌های تمیز اسکن‌شده")} ({data.items.length})</summary>
          <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pe-1">
            {data.items.slice(0, 30).map((it) => (<div key={it.cdn + it.ip} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-black/10 px-2.5 py-1.5 text-xs">
                <span className="ltr min-w-0 break-all font-mono text-slate-300" dir="ltr">{it.ip}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-slate-500">
                  <span>{CDN_LABEL[it.cdn]}</span>
                  {(["ws", "httpupgrade", "xhttp"] as Proto[]).map((p) => (<span key={p} className="tabular-nums">{PROTO_SHORT[p]} {it.protocols[p]?.latencyMs != null ? `${it.protocols[p]?.latencyMs}ms` : "—"}</span>))}
                  <button type="button" className="btn btn-ghost btn-sm h-6 px-2 text-[0.62rem]" onClick={() => { changeInput(it.ip); }}>{i18nT("استفاده")}</button>
                </span>
              </div>))}
          </div>
        </details>)}

      {data && settingsDraft && (<details className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">{i18nT("تنظیمات هوشمند سوئیچ خودکار")}</summary>
          <p className="mt-2 text-[0.66rem] leading-5 text-slate-500">{i18nT("این مقادیر برای سوئیچ خودکار همین بریج اعمال می‌شوند. کاندیدها با گرم‌کردن و میانه‌ی ۳ نمونه سنجیده می‌شوند؛ کاندید ناموفق تا مدت تعیین‌شده از انتخاب کنار گذاشته می‌شود.")}</p>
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
            <span className="text-[0.65rem] text-slate-500">{i18nT("عدد بهتر بودن: درصد سریع‌تر بودن از IP فعلی؛ فاصله و لیست سیاه بر حسب دقیقه.")}</span>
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
