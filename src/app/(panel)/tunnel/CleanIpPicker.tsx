"use client";
import { currentUiLang, i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { clearBridgeCleanBlacklistAction, getBridgeCleanIpAction, reprobeBridgeCleanIpsAction, saveBridgeCleanIpAction, saveBridgeCleanSettingsAction, setBridgeCleanAutoAction, setBridgeCleanLockAction, type BridgeMonView, type BridgesData, type CleanIpHealth, type CleanSwitchInfo, type CleanLockMap, type CleanSettings, } from "@/app/bridge-actions";
import { Icon, Spinner, Switch, useUI } from "@/components/ui";
import { CDNS, CDN_LABEL, PROTOS, type Cdn, type Proto } from "@/lib/types";
const PROTO_SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
interface Item {
    ip: string;
    cdn: Cdn;
    proto: Proto;
    latencyMs: number | null;
}
type SelMap = Partial<Record<Cdn, Partial<Record<Proto, string>>>>;
type AutoMap = Partial<Record<Cdn, Partial<Record<Proto, boolean>>>>;
const NUM_FIELDS: { key: keyof CleanSettings; label: string; min: number; max: number }[] = [
    { key: "betterPct", label: "آستانه‌ی بهتر بودن (٪)", min: 1, max: 90 },
    { key: "minGainMs", label: "حداقل اختلاف پینگ (ms)", min: 0, max: 1000 },
    { key: "confirmRounds", label: "تعداد راندهای تأیید", min: 1, max: 10 },
    { key: "cooldownMin", label: "فاصله‌ی سوئیچ‌ها (دقیقه)", min: 0, max: 1440 },
    { key: "maxCandidates", label: "تعداد کاندیدهای بررسی", min: 1, max: 10 },
    { key: "blacklistMin", label: "مدت کنارگذاری IP ناموفق (دقیقه)", min: 0, max: 1440 },
];
/**
 * انتخاب آی‌پی تمیز روی بریج — برای هر CDN و هر پروتکل یک منوی کشویی + سوییچ خودکار.
 * فقط آی‌پی‌هایی نمایش داده می‌شوند که اسکنر روی همین بریج سالم تشخیص داده است.
 */
export default function CleanIpPicker({ b, onData }: {
    b: BridgeMonView;
    onData?: (d: BridgesData) => void;
}) {
    const { notify, toast } = useUI();
    const [map, setMap] = useState<SelMap>(b.cleanIps ?? {});
    const [auto, setAuto] = useState<AutoMap>({});
    const [items, setItems] = useState<Item[]>([]);
    const [health, setHealth] = useState<CleanIpHealth[]>([]);
    const [switchInfo, setSwitchInfo] = useState<Record<string, CleanSwitchInfo>>({});
    const [settings, setSettings] = useState<CleanSettings | null>(null);
    const [settingsDraft, setSettingsDraft] = useState<CleanSettings | null>(null);
    const [locks, setLocks] = useState<CleanLockMap>({});
    const [blacklisted, setBlacklisted] = useState(0);
    const dirty = useRef(false);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const load = useCallback(async () => {
        try {
            const r = await getBridgeCleanIpAction(b.id);
            if (r.ok && r.data) {
                setMap(r.data.map);
                setAuto(r.data.auto ?? {});
                setItems(r.data.items);
                setHealth(r.data.health ?? []);
                setSwitchInfo(r.data.switchInfo ?? {});
                setSettings(r.data.settings);
                if (!dirty.current) setSettingsDraft(r.data.settings);
                setLocks(r.data.locks ?? {});
                setBlacklisted(r.data.blacklisted ?? 0);
            }
        }
        catch {
            /* ignore */
        }
        finally {
            setLoaded(true);
        }
    }, [b.id]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const t = setInterval(load, 15000);
        return () => clearInterval(t);
    }, [load]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMap(b.cleanIps ?? {});
    }, [b.cleanIps]);
    async function pick(cdn: Cdn, proto: Proto, ip: string) {
        setBusy(cdn + proto);
        try {
            const r = await saveBridgeCleanIpAction(b.id, cdn, proto, ip || null);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, ip ? i18nTV("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u27E60\u27E7 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F", ip) : i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u0628\u0631\u062F\u0627\u0634\u062A\u0647 \u0634\u062F"));
            if (r.data)
                onData?.(r.data);
            await load();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function toggleAuto(cdn: Cdn, proto: Proto, on: boolean) {
        setBusy("a" + cdn + proto);
        try {
            const r = await setBridgeCleanAutoAction(b.id, cdn, proto, on);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, on ? i18nTV("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u27E60\u27E7 \u00B7 \u27E61\u27E7 \u0631\u0648\u0634\u0646 \u0634\u062F", CDN_LABEL[cdn], PROTO_SHORT[proto]) : i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u062E\u0627\u0645\u0648\u0634 \u0634\u062F"));
            if (r.data)
                onData?.(r.data);
            await load();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function reprobe() {
        setBusy("reprobe");
        try {
            const r = await reprobeBridgeCleanIpsAction(b.id);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, r.note ?? i18nT("\u0644\u06CC\u0633\u062A \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0634\u062F"));
            if (r.data)
                onData?.(r.data);
            await load();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function toggleLock(cdn: Cdn, proto: Proto, on: boolean) {
        setBusy("l" + cdn + proto);
        try {
            const r = await setBridgeCleanLockAction(b.id, cdn, proto, on);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, on ? i18nT("قفل دستی روشن شد.") : i18nT("قفل دستی خاموش شد."));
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
                dirty.current = false;
                if (r.data) {
                    setSettings(r.data.settings);
                    setSettingsDraft(r.data.settings);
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
            await load();
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setBusy(null);
        }
    }
    const cdns = CDNS.filter((c) => b.cdn.providers.find((x) => x.cdn === c)?.enabled);
    const protos = PROTOS.filter((p) => b.proto.flags[p]);
    const healthOf = (cdn: Cdn, proto: Proto) => health.find((h) => h.cdn === cdn && h.proto === proto);
    return (<div className="glass-flat p-4 sm:p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold">
          <Icon name="shield" size={17} className="text-cyan-300"/>{" " + i18nT("\u0645\u0627\u0646\u06CC\u062A\u0648\u0631 \u0627\u06CC \u067E\u06CC \u062A\u0645\u06CC\u0632") + " "}</div>
        <button className="btn btn-sm" disabled={!!busy} onClick={() => void reprobe()}>
          {busy === "reprobe" ? <Spinner size={14}/> : <Icon name="refresh" size={14}/>}{" " + i18nT("\u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0644\u06CC\u0633\u062A") + " "}</button>
      </div>
      <p className="mb-4 text-xs leading-6 text-slate-500">{" " + i18nT("برای هر CDN و هر پروتکل جداگانه انتخاب می‌شود و روی همان مسیر تانل اعمال می‌شود. سوئیچ خودکار مثل پروتکل است: کاندید سالم با ۱ درخواست گرم‌کردن و میانه‌ی ۳ نمونه سنجیده می‌شود؛ آی‌پی فعلی باید قطع شود (۱ راند) یا کاندید باید ۳ راند پیاپی حداقل ۲۰٪ و ۱۰ms سریع‌تر باشد. بعد از سوئیچ تا ۱۰ دقیقه دوباره سوئیچ نمی‌شود مگر قطع کامل.") + " "}</p>
      <p className="mb-3 text-[0.67rem] leading-5 text-slate-500">{i18nT("همه‌ی این مقادیر پیش‌فرض‌اند و از بخش «تنظیمات هوشمند» قابل تغییرند؛ قفل دستی هر مسیر هم از کنار آن روشن می‌شود.")}</p>

      {settings && settingsDraft && (<details className="mb-4 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">{i18nT("تنظیمات هوشمند سوئیچ خودکار")}</summary>
          <p className="mt-2 text-[0.66rem] leading-5 text-slate-500">{i18nT("این مقادیر برای همه‌ی مسیرهای این بریج اعمال می‌شوند. کاندیدها با گرم‌کردن و میانه‌ی ۳ نمونه سنجیده می‌شوند؛ کاندید ناموفق تا مدت تعیین‌شده از انتخاب کنار گذاشته می‌شود.")}</p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {NUM_FIELDS.map((f) => (<label key={f.key} className="block">
                <span className="mb-1 block text-[0.68rem] text-slate-400">{i18nT(f.label)}</span>
                <input type="number" min={f.min} max={f.max} step={1} className="field ltr h-9 w-full" dir="ltr" value={settingsDraft[f.key]} onChange={(e) => {
            dirty.current = true;
            setSettingsDraft({ ...settingsDraft, [f.key]: Number(e.target.value) });
        }}/>
              </label>))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.65rem] text-slate-500">{i18nT("عدد بهتر بودن: درصد سریع‌تر بودن از IP فعلی؛ فاصله و لیست سیاه بر حسب دقیقه.")}</span>
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void saveSettings()}>
              {busy === "settings" ? <Spinner size={14}/> : <Icon name="check" size={14}/>}{" " + i18nT("ذخیره تنظیمات") + " "}</button>
          </div>
          {blacklisted > 0 && (<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.05] px-3 py-2 text-[0.68rem] text-amber-200">
              <span>{i18nTV("⟦0⟧ آی‌پی ناموفق موقتاً در لیست سیاه است", blacklisted)}</span>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void clearBlacklist()}>
                {busy === "blacklist" ? <Spinner size={12}/> : null}{" " + i18nT("پاک کردن لیست سیاه") + " "}</button>
            </div>)}
        </details>)}

      {cdns.length === 0 || protos.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0627\u0628\u062A\u062F\u0627 \u062D\u062F\u0627\u0642\u0644 \u06CC\u06A9 CDN \u0648 \u06CC\u06A9 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0641\u0639\u0627\u0644 \u062F\u0627\u0634\u062A\u0647 \u0628\u0627\u0634\u06CC\u062F.")}</p>) : (<div className="grid gap-3 md:grid-cols-2">
          {cdns.map((c) => (<div key={c} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="mb-2 font-semibold">{CDN_LABEL[c]}</div>
              <div className="space-y-2.5">
                {protos.map((p) => {
                    const opts = items
                        .filter((x) => x.cdn === c && x.proto === p)
                        .sort((a, y) => (a.latencyMs ?? 99999) - (y.latencyMs ?? 99999));
                    const cur = map?.[c]?.[p] ?? "";
                    const hasCur = !!cur && opts.some((x) => x.ip === cur);
                    const autoOn = !!auto?.[c]?.[p];
                    const lockOn = !!locks?.[c]?.[p];
                    const h = healthOf(c, p);
                    const key = c + p;
                    const si = switchInfo[key];
                    const switchAt = si?.at || h?.lastSwitchAt || 0;
                    const switchTime = switchAt ? new Date(switchAt).toLocaleTimeString(currentUiLang() === "en" ? "en-GB" : "fa-IR") : "—";
                    const switchLabel = si?.source === "manual" ? i18nT("آخرین تغییر دستی:") : i18nT("آخرین سوئیچ خودکار:");
                    return (<div key={p} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-200">{PROTO_SHORT[p]}</span>
                          {autoOn && h ? (<span className={`badge text-[0.65rem] ${h.ok === false ? "badge-bad" : h.ok ? "badge-ok" : "badge-mute"}`}>
                              <span className="dot"/>
                              {h.ok === false ? (<span>{runtimeT(h.note || i18nT("قطع"))}</span>) : h.ok === true ? (<span>{i18nT("سالم")}</span>) : (<span>{i18nT("در انتظار")}</span>)}
                            </span>) : null}
                          {lockOn && <span className="badge badge-warn text-[0.65rem]">{i18nT("قفل دستی")}</span>}
                          {(busy === key || busy === "a" + key || busy === "l" + key) && <Spinner size={14}/>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[0.7rem] text-slate-400">{i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631")}</span>
                            <Switch checked={autoOn} label={i18nTV("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u27E60\u27E7", PROTO_SHORT[p])} disabled={!!busy || !cur} onChange={(v) => void toggleAuto(c, p, v)}/>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[0.7rem] text-slate-400">{i18nT("\u0642\u0641\u0644 \u062F\u0633\u062A\u06CC")}</span>
                            <Switch checked={lockOn} label={i18nTV("\u0642\u0641\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u062F\u0633\u062A\u06CC \u27E60\u27E7", PROTO_SHORT[p])} disabled={!!busy || !cur} onChange={(v) => void toggleLock(c, p, v)}/>
                          </div>
                        </div>
                      </div>

                      <select className={`field h-9 w-full text-xs ${cur ? "!border-emerald-400/50 !text-emerald-300" : ""}`} value={cur} disabled={!!busy} onChange={(e) => void pick(c, p, e.target.value)}>
                        <option value="">{i18nT("\u0628\u062F\u0648\u0646 \u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 (\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0622\u062F\u0631\u0633/\u062F\u0627\u0645\u0646\u0647)")}</option>
                        {cur && !hasCur && <option value={cur}>{cur}{" " + i18nT("(\u062E\u0627\u0631\u062C \u0627\u0632 \u0644\u06CC\u0633\u062A)")}</option>}
                        {opts.map((x) => (<option key={x.ip} value={x.ip}>
                            {x.ip}
                          </option>))}
                      </select>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[0.65rem] text-slate-500">
                        <span>{switchAt ? <>{switchLabel + " "}{switchTime}</> : i18nT("هنوز سوئیچ خودکاری انجام نشده")}</span>
                        {si?.from && si?.to && (<span className="ltr" dir="ltr">{si.from} → {si.to}{si.ms != null ? ` · ${si.ms} ms` : ""}</span>)}
                      </div>
                      {h?.note && h.ok !== false && (<p className="mt-1 text-[0.63rem] leading-5 text-slate-500">{runtimeT(h.note)}</p>)}
                      {si?.note && (<p className="mt-1 text-[0.63rem] leading-5 text-slate-500">{runtimeT(si.note)}</p>)}
                      {lockOn && (<p className="mt-1 text-[0.63rem] leading-5 text-amber-300/80">{i18nT("قفل دستی فعال است؛ سوئیچ خودکار این مسیر را تغییر نمی‌دهد.")}</p>)}
                    </div>);
                })}
              </div>
            </div>))}
        </div>)}

      {loaded && items.length === 0 && (<p className="mt-3 text-xs text-slate-500">{" " + i18nT("\u0647\u0646\u0648\u0632 \u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632\u06CC \u0627\u0633\u06A9\u0646 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A\u061B \u0627\u0632 \u0635\u0641\u062D\u0647\u200C\u06CC \u00AB\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632\u00BB \u062F\u0631 \u0645\u0646\u0648 \u0627\u0633\u06A9\u0646 \u06A9\u0646\u06CC\u062F.") + " "}</p>)}
    </div>);
}
