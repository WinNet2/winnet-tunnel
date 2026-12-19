"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useEffect, useState } from "react";
import { broadcastCleanIpsChanged } from "@/lib/clean-sync";
import { probeBridgeCdnAction, probeBridgeProtoAction, saveBridgeCdnAction, saveBridgeCdnSettingsAction, saveBridgeProtoSettingsAction, saveBridgeProvidersAction, setBridgeCdnActiveAction, setBridgeProtoActiveAction, setBridgeProtoAutoAction, setBridgeProtoEnabledAction, type BridgeMonView, type BridgeProviderView, type BridgesData, type CdnSettings, type ProtoSettings } from "@/app/bridge-actions";
import { Icon, Spinner, Switch, timeAgo, useUI } from "@/components/ui";
import { PROTO_LABEL, PROTOS, type Cdn, type Proto } from "@/lib/types";
const PROTO_SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const CHALLENGE = "\u0686\u0627\u0644\u0634 \u0627\u0645\u0646\u06CC\u062A\u06CC Cloudflare";
const PENDING = ["مشکوک", "در حال سنجش"];
export const CloudflareGuide = () => (<details className="mb-4 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] px-3 py-2 text-xs leading-6 text-slate-300">
    <summary className="cursor-pointer font-semibold text-amber-300/90">{i18nT("\u0631\u0627\u0647\u0646\u0645\u0627\u06CC Cloudflare\u061B \u0642\u0628\u0644 \u0627\u0632 \u0634\u0631\u0648\u0639 \u062D\u062A\u0645\u0627\u064B \u0627\u0646\u062C\u0627\u0645 \u062F\u0647\u06CC\u062F")}</summary>
    <p className="mt-2 text-slate-400">{" " + i18nT("\u0627\u06AF\u0631 Cloudflare \u0686\u0627\u0644\u0634 \u0627\u0645\u0646\u06CC\u062A\u06CC \u0628\u062F\u0647\u062F (\u06A9\u062F 403 \u0648 \u0647\u062F\u0631") + " "}<span dir="ltr">cf-mitigated: challenge</span>{i18nT(")\u060C \u067E\u0627\u06CC\u0634 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0648\u0636\u0639\u06CC\u062A \u0631\u0627 \u062A\u0634\u062E\u06CC\u0635 \u062F\u0647\u062F. \u062F\u0631 \u067E\u0646\u0644 Cloudflare:") + " "}</p>
    <ol className="mt-2.5 list-inside list-decimal space-y-1.5 pe-1 marker:font-semibold marker:text-amber-300/80">
      <li>{i18nT("\u0628\u062E\u0634") + " "}<span dir="ltr">Security → Bots</span>: <span dir="ltr">Bot Fight Mode</span>{" " + i18nT("\u0631\u0627 \u062E\u0627\u0645\u0648\u0634 \u06A9\u0646\u06CC\u062F.")}</li>
      <li>{i18nT("\u0628\u062E\u0634") + " "}<span dir="ltr">Security → Settings</span>: <span dir="ltr">Security Level</span>{" " + i18nT("\u0631\u0627 \u0631\u0648\u06CC \u067E\u0627\u06CC\u06CC\u0646\u200C\u062A\u0631\u06CC\u0646 \u062D\u0627\u0644\u062A \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F.")}</li>
      <li>{i18nT("\u0628\u062E\u0634") + " "}<span dir="ltr">Security → WAF → Custom rules</span>{i18nT(": \u0642\u0627\u0646\u0648\u0646 Skip \u0628\u0631\u0627\u06CC \u062F\u0627\u0645\u0646\u0647\u200C\u06CC \u062A\u0627\u0646\u0644 \u0628\u0633\u0627\u0632\u06CC\u062F.")}</li>
    </ol>
  </details>);
type Draft = {
    domain: string;
    address: string;
    host: string;
    sni: string;
};
type CdnState = BridgeMonView["cdn"]["states"][number];
const FIELDS: [
    keyof Draft,
    string
][] = [
    ["domain", "دامنه (پشت CDN)"],
    ["host", "Host"],
    ["sni", "SNI"],
];
const toDraft = (x: BridgeProviderView): Draft => ({ domain: x.domain, address: x.address, host: x.host, sni: x.sni });
function CdnItem({ x, state, isCur, auto, ctl, busy, onToggle, onSave, onPick, }: {
    x: BridgeProviderView;
    state?: CdnState;
    isCur: boolean;
    auto: boolean;
    ctl: boolean;
    busy: boolean;
    onToggle: (v: boolean) => void;
    onSave: (d: Draft) => void;
    onPick?: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<Draft>(toDraft(x));
    const status = !x.enabled
        ? i18nT("\u062E\u0627\u0645\u0648\u0634") : !x.ready
        ? i18nT("\u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647") : state?.blocked
        ? i18nT(CHALLENGE)
        : !state || state.ok === null
            ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634") : state.down
            ? i18nT("\u0642\u0637\u0639") : state.ok
            ? i18nT("\u0633\u0627\u0644\u0645") : i18nT("\u0645\u0634\u06A9\u0648\u06A9");
    const tone = status === i18nT("\u0633\u0627\u0644\u0645") ? "badge-ok" : status === i18nT("\u0642\u0637\u0639") ? "badge-bad" : status === i18nT("\u0645\u0634\u06A9\u0648\u06A9") || status === i18nT(CHALLENGE) ? "badge-warn" : "badge-mute";
    const measured = x.enabled && x.ready;
    return (<div className={`min-w-0 max-w-full overflow-hidden rounded-xl border p-3 ${isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]"} ${x.enabled ? "" : "opacity-75"}`}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
        <span className="min-w-0 break-words font-semibold">{x.label}</span>
        <span className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
          {isCur && auto && <span className="badge badge-mute">{i18nT("\u062E\u0648\u062F\u06A9\u0627\u0631")}</span>}
          {isCur && !PENDING.some((x) => i18nT(x) === status) && <span className="badge badge-ok">{i18nT("\u0641\u0639\u0627\u0644")}</span>}
          {!(isCur && status === i18nT("\u0633\u0627\u0644\u0645")) && (<span className={`badge badge-wrap ${tone}`}>
              <span className="dot"/>
              {status}
            </span>)}
        </span>
      </div>
      <div className="ltr mt-1.5 break-all text-xs leading-5 text-slate-500" dir="ltr">
        {x.sni || x.domain || "—"} → {x.address || x.domain || "—"}
      </div>
      {measured && (<div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
          <span>{i18nT("\u062A\u0623\u062E\u06CC\u0631:") + " "}<b>{state?.latencyMs ? `${state.latencyMs} ms` : "—"}</b></span>
          <span>HTTP: <b>{state?.code || "—"}</b></span>
          <span className="text-slate-500">{state ? timeAgo(state.checkedAt) : ""}</span>
        </div>)}

      {ctl && (<div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-xs text-slate-400">{x.enabled ? i18nT("\u0631\u0648\u0634\u0646") : i18nT("\u062E\u0627\u0645\u0648\u0634")}</span>
            <Switch checked={x.enabled} onChange={(v) => onToggle(v)} label={i18nTV("\u0631\u0648\u0634\u0646 \u06CC\u0627 \u062E\u0627\u0645\u0648\u0634 \u27E60\u27E7", x.label)}/>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onPick && x.enabled && x.ready && !isCur && (<button className="btn btn-sm" disabled={busy} onClick={onPick}>{" " + i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u062F\u0633\u062A\u06CC") + " "}</button>)}
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => {
                setDraft(toDraft(x));
                setOpen(!open);
            }}>
              {open ? i18nT("\u0628\u0633\u062A\u0646") : i18nT("\u0648\u06CC\u0631\u0627\u06CC\u0634")}
            </button>
          </div>
        </div>)}

      {ctl && open && (<div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
          {FIELDS.map(([key, label]) => (<label key={key} className="block min-w-0 text-xs text-slate-400">
              {i18nT(label)}
              <input className="field ltr mt-1" dir="ltr" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}/>
            </label>))}
          <div className="flex justify-end sm:col-span-2">
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => {
                onSave(draft);
                setOpen(false);
            }}>
              {busy && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647") + " "}{x.label}
            </button>
          </div>
        </div>)}
    </div>);
}

const CDN_SETTING_FIELDS: { key: keyof CdnSettings; label: string; min: number; max: number }[] = [
  { key: "failRounds", label: "تعداد خطا برای قطعی‌شدن CDN", min: 1, max: 10 },
  { key: "recoverRounds", label: "تعداد موفقیت برای بازگشت CDN", min: 1, max: 10 },
  { key: "cooldownMin", label: "فاصله‌ی سوئیچ‌ها (دقیقه)", min: 0, max: 1440 },
];
const PROTO_SETTING_FIELDS: { key: keyof ProtoSettings; label: string; min: number; max: number }[] = [
  { key: "betterPct", label: "آستانه‌ی بهتر بودن (٪)", min: 1, max: 90 },
  { key: "minGainMs", label: "حداقل اختلاف پینگ (ms)", min: 0, max: 1000 },
  { key: "confirmRounds", label: "تعداد راندهای تأیید", min: 1, max: 10 },
  { key: "cooldownMin", label: "فاصله‌ی سوئیچ‌ها (دقیقه)", min: 0, max: 1440 },
];
/** تنظیمات هوشمند سوئیچ خودکار CDN یا پروتکل؛ مقادیر پیش‌فرض همان ارزیابی فعلی هستند. */
function SmartSettings({ kind, bridgeId, initial, onData, }: {
  kind: "cdn" | "proto";
  bridgeId: string;
  initial: CdnSettings | ProtoSettings;
  onData?: (d: BridgesData) => void;
}) {
  const { notify, toast } = useUI();
  const [draft, setDraft] = useState<CdnSettings | ProtoSettings>(initial);
  const [busy, setBusy] = useState(false);
  const fields = kind === "cdn" ? CDN_SETTING_FIELDS : PROTO_SETTING_FIELDS;
  const initialKey = JSON.stringify(initial);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);
  async function save() {
    setBusy(true);
    try {
      const r = kind === "cdn"
        ? await saveBridgeCdnSettingsAction(bridgeId, draft as CdnSettings)
        : await saveBridgeProtoSettingsAction(bridgeId, draft as ProtoSettings);
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, kind === "cdn" ? i18nT("تنظیمات هوشمند CDN ذخیره شد") : i18nT("تنظیمات هوشمند پروتکل ذخیره شد"));
      if (r.ok && r.data)
        onData?.(r.data);
    }
    catch {
      toast("error", i18nT("ارتباط با سرور برقرار نشد."));
    }
    finally {
      setBusy(false);
    }
  }
  return (<details className="mt-3 min-w-0 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
      <summary className="cursor-pointer list-none text-xs font-semibold text-slate-300">{i18nT("تنظیمات هوشمند سوئیچ خودکار")}</summary>
      <p className="mt-2 text-[0.66rem] leading-5 text-slate-500">
        {kind === "cdn"
        ? i18nT("پیش‌فرض‌ها همان ارزیابی فعلی است: ۳ خطای پیاپی برای قطعی‌شدن، ۳ موفقیت برای بازگشت و ۱۰ دقیقه فاصله بین سوئیچ‌ها.")
        : i18nT("پیش‌فرض‌ها همان ارزیابی فعلی است: ۲۰٪ و ۱۰ms سریع‌تر، ۳ راند تأیید پیاپی و ۱۰ دقیقه فاصله بین سوئیچ‌ها.")}
      </p>
      <div className="mt-3 flex min-w-0 flex-wrap items-end gap-2">
        {fields.map((f) => (<label key={f.key} className="flex min-w-[5rem] max-w-[10rem] flex-1 basis-24 flex-col gap-1">
            <span className="min-w-0 break-words text-[0.66rem] leading-4 text-slate-400">{i18nT(f.label)}</span>
            <input type="number" min={f.min} max={f.max} step={1} className="field ltr h-9 w-full" dir="ltr"
              value={(draft as unknown as Record<string, number>)[f.key]}
              disabled={busy}
              onChange={(e) => setDraft({ ...draft, [f.key]: Number(e.target.value) })}/>
          </label>))}
        <button type="button" className="btn btn-primary btn-sm h-9 shrink-0 self-end" disabled={busy} onClick={() => void save()}>
          {busy ? <Spinner size={14}/> : <Icon name="check" size={14}/>}{" " + i18nT("ذخیره تنظیمات") + " "}
        </button>
      </div>
    </details>);
}

/**
 * مانیتور CDN و پروتکل یک بریج.
 * variant="page" (صفحه‌ی تانل‌ها، پورتال): کنترل کامل شامل اولویت، ویرایش، انتخاب دستی CDN، روشن/خاموش پروتکل و ذخیره‌ی تنظیمات CDN.
 * variant="dashboard" (داشبورد): دو مانیتور کنار هم؛ تست، سوئیچ خودکار و انتخاب دستی پروتکل. بدون روشن/خاموش و ویرایش CDN.
 * readOnly=true (بریج): فقط نمایش وضعیت سنجیده‌شده‌ی پورتال.
 */
export default function CdnMonitor({ b, variant = "page", onData, readOnly = false, }: {
    b: BridgeMonView;
    variant?: "page" | "dashboard";
    onData?: (d: BridgesData) => void;
    readOnly?: boolean;
}) {
    const { notify, toast } = useUI();
    const [busy, setBusy] = useState<string | null>(null);
    const [auto, setAuto] = useState(b.cdn.autoSwitch);
    const [prio, setPrio] = useState<Cdn[]>(b.cdn.priority);
    const ctl = !readOnly;
    const full = variant === "page";
    const editCdn = ctl && full;
    async function run(key: string, fn: () => Promise<{
        ok: boolean;
        error?: string;
        data?: BridgesData;
        msgs?: {
            level: string;
            text: string;
        }[];
    }>, okText: string) {
        setBusy(key);
        try {
            const r = await fn();
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, okText);
            if (r.data && onData)
                onData(r.data);
            if (r.ok && r.data)
                broadcastCleanIpsChanged();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    const cdnOff = b.cdn.override;
    const current: Proto | null = b.proto.active && b.proto.enabled.includes(b.proto.active) ? b.proto.active : b.proto.enabled[0] ?? null;
    const move = (i: number, dir: -1 | 1) => {
        const j = i + dir;
        if (j < 0 || j >= prio.length)
            return;
        const n = [...prio];
        [n[i], n[j]] = [n[j], n[i]];
        setPrio(n);
    };
    const label = (c: Cdn) => b.cdn.providers.find((x) => x.cdn === c)?.label ?? c;
    /** آی‌پی تمیز CDN فعال همین بریج؛ هر CDN فقط IP خودش را روی سه پروتکل استفاده می‌کند. */
    const activeCdn = b.cdn.providers.find((x) => x.enabled && !b.cdn.override.includes(x.cdn))?.cdn;
    const cleanIp = activeCdn ? b.cleanIps[activeCdn] || "" : "";
    const cdnCard = (<div className="glass-flat h-full min-w-0 max-w-full p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold"><Icon name="globe" size={17} className="text-cyan-300"/>{" " + i18nT("\u0645\u0627\u0646\u06CC\u062A\u0648\u0631 CDN")}</div>
        {ctl && (<button className="btn btn-sm" disabled={!!busy} onClick={() => run("cprobe", () => probeBridgeCdnAction(b.id), i18nT("\u062A\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F"))}>
            {busy === "cprobe" ? <Spinner size={14}/> : <Icon name="refresh" size={15}/>}{" " + i18nT("\u062A\u0633\u062A \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627") + " "}</button>)}
      </div>
      {full && ctl && <CloudflareGuide />}
      <div className={full ? "grid min-w-0 gap-3 sm:grid-cols-2" : "grid min-w-0 gap-3 sm:grid-cols-2"}>
        {b.cdn.providers.map((x) => {
            const s = b.cdn.states.find((st) => st.cdn === x.cdn);
            const excluded = cdnOff.includes(x.cdn);
            const isCur = x.enabled && x.ready && !excluded && !s?.down;
            return (<CdnItem key={x.cdn} x={x} state={s} isCur={isCur} auto={b.cdn.autoSwitch} ctl={editCdn} busy={!!busy} onToggle={(v) => run("ctog" + x.cdn, () => saveBridgeProvidersAction(b.id, [
                    { cdn: x.cdn, enabled: v, domain: x.domain, address: x.address, host: x.host, sni: x.sni },
                ]), v ? i18nTV("\u27E60\u27E7 \u0631\u0648\u0634\u0646 \u0634\u062F", x.label) : i18nTV("\u27E60\u27E7 \u062E\u0627\u0645\u0648\u0634 \u0634\u062F", x.label))} onSave={(d) => run("cedit" + x.cdn, () => saveBridgeProvidersAction(b.id, [{ cdn: x.cdn, enabled: x.enabled, ...d }]), i18nTV("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u27E60\u27E7 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F", x.label))} onPick={editCdn
                    ? () => {
                        setAuto(false);
                        void run("cpick" + x.cdn, () => setBridgeCdnActiveAction(b.id, x.cdn), i18nTV("\u27E60\u27E7 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062F\u0633\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F", x.label));
                    }
                    : undefined}/>);
        })}
      </div>
      {b.cdn.note && <p className="mt-3 break-words rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs leading-6 text-slate-400">{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC:") + " "}{runtimeT(b.cdn.note)}</p>}

      {ctl && !full && (<div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <span className="text-sm text-slate-300">{i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 CDN")}</span>
          <Switch checked={b.cdn.autoSwitch} label={i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 CDN")} onChange={(v) => run("cauto", () => saveBridgeCdnAction(b.id, v, b.cdn.priority), v ? i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 CDN \u0631\u0648\u0634\u0646 \u0634\u062F") : i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 CDN \u062E\u0627\u0645\u0648\u0634 \u0634\u062F"))}/>
        </div>)}

      {full && ctl && (<>
          <div className="mt-4 grid min-w-0 gap-4 border-t border-white/[0.06] pt-4 md:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-slate-300">{i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 CDN")}</span>
                <Switch checked={auto} onChange={setAuto} label={i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 CDN")}/>
              </div>
              <p className="text-xs leading-6 text-slate-500">{i18nT("\u0628\u0639\u062F \u0627\u0632 \u06F3 \u062E\u0637\u0627\u06CC \u067E\u0634\u062A\u200C\u0633\u0631\u0647\u0645 CDN \u06A9\u0646\u0627\u0631 \u06AF\u0630\u0627\u0634\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0628\u0639\u062F \u0627\u0632 \u06F3 \u0645\u0648\u0641\u0642\u06CC\u062A \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0631\u0645\u06CC\u200C\u06AF\u0631\u062F\u062F.")}</p>
            </div>
            <div className="min-w-0">
              <div className="mb-2 text-sm text-slate-300">{i18nT("\u0627\u0648\u0644\u0648\u06CC\u062A (\u0628\u0627\u0644\u0627 = \u0627\u0635\u0644\u06CC)")}</div>
              <div className="space-y-1.5">
                {prio.map((c, i) => (<div key={c} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm">
                    <span className="min-w-0 break-words">{i + 1}. {label(c)}</span>
                    <span className="flex gap-1">
                      <button className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0}>▲</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === prio.length - 1}>▼</button>
                    </span>
                  </div>))}
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run("csave", () => saveBridgeCdnAction(b.id, auto, prio), i18nT("\u062A\u0646\u0638\u06CC\u0645\u0627\u062A CDN \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"))}>
              {busy === "csave" && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0633\u0648\u0626\u06CC\u0686 CDN") + " "}</button>
          </div>
        </>)}
      {ctl && <SmartSettings kind="cdn" bridgeId={b.id} initial={b.cdn.settings ?? { failRounds: 3, recoverRounds: 3, cooldownMin: 10 }} onData={onData}/>}
    </div>);
    const protoCard = (<div className="glass-flat h-full min-w-0 max-w-full p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold"><Icon name="tunnel" size={17} className="text-cyan-300"/>{" " + i18nT("\u0645\u0627\u0646\u06CC\u062A\u0648\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")}</div>
        {ctl && (<button className="btn btn-sm" disabled={!!busy} onClick={() => run("pprobe", () => probeBridgeProtoAction(b.id), i18nT("\u062A\u0633\u062A \u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627 \u0627\u0646\u062C\u0627\u0645 \u0634\u062F"))}>
            {busy === "pprobe" ? <Spinner size={14}/> : <Icon name="refresh" size={15}/>}{" " + i18nT("\u062A\u0633\u062A \u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627") + " "}</button>)}
      </div>
      {full && (<p className="mb-4 text-xs leading-6 text-slate-500">{" " + i18nT("\u0647\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0631\u0648\u06CC \u0645\u0633\u06CC\u0631 CDN \u0641\u0639\u0627\u0644 \u062A\u0633\u062A \u0645\u06CC\u200C\u0634\u0648\u062F: \u06CC\u06A9 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06AF\u0631\u0645\u200C\u06A9\u0631\u062F\u0646 + \u06F3 \u0646\u0645\u0648\u0646\u0647\u200C\u06CC HTTP/1.1 \u0648 \u0639\u062F\u062F \u0646\u0645\u0627\u06CC\u0634\u200C\u062F\u0627\u062F\u0647\u200C\u0634\u062F\u0647 \u0645\u06CC\u0627\u0646\u0647\u200C\u06CC \u06F3 \u0646\u0645\u0648\u0646\u0647 \u0627\u0633\u062A. \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0633\u0648\u0626\u06CC\u0686 \u062F\u0631 \u0646\u0648\u062A\u06CC\u0641\u06CC\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627 \u0638\u0627\u0647\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u062F\u0631 \u0635\u0648\u0631\u062A \u0631\u0648\u0634\u0646 \u0628\u0648\u062F\u0646 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.") + " "}</p>)}
      {!full && b.proto.enabled.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0647\u06CC\u0686 \u067E\u0631\u0648\u062A\u06A9\u0644\u06CC \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.")}</p>) : (<>
          {full ? (<div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {PROTOS.map((pr) => {
                    const on = !!b.proto.flags[pr];
                    const s = b.proto.states.find((x) => x.proto === pr);
                    const isCur = on && pr === current;
                    const status = !on
                        ? i18nT("\u062E\u0627\u0645\u0648\u0634") : s?.blocked
                        ? i18nT(CHALLENGE)
                        : !s || s.ok === null
                            ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634") : s.ok
                            ? i18nT("\u0633\u0627\u0644\u0645") : i18nT("\u0642\u0637\u0639");
                    const tone = status === i18nT("\u0633\u0627\u0644\u0645") ? "badge-ok" : status === i18nT("\u0642\u0637\u0639") ? "badge-bad" : status === i18nT("\u062E\u0627\u0645\u0648\u0634") ? "badge-mute" : "badge-warn";
                    const frame = isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]";
                    return (<div key={pr} className={`min-w-0 max-w-full overflow-hidden rounded-xl border p-3 ${frame} ${on ? "" : "opacity-75"}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{PROTO_SHORT[pr]}</span>
                      {isCur ? (<span className="flex items-center gap-1.5">
                          {b.proto.autoSwitch && <span className="badge badge-mute">{i18nT("\u062E\u0648\u062F\u06A9\u0627\u0631")}</span>}
                          <span className="badge badge-ok">{i18nT("\u0641\u0639\u0627\u0644")}</span>
                        </span>) : (<span className={`badge badge-wrap ${tone}`}><span className="dot"/>{status}</span>)}
                    </div>
                    <div className="mt-2 text-[0.7rem] text-slate-500">{PROTO_LABEL[pr]}</div>
                    {on && (<div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                        <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
                          <span title={i18nT("\u0645\u06CC\u0627\u0646\u0647\u200C\u06CC \u06F3 \u0646\u0645\u0648\u0646\u0647\u200C\u06CC \u0645\u0648\u0641\u0642 \u067E\u0633 \u0627\u0632 \u06CC\u06A9 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06AF\u0631\u0645\u200C\u06A9\u0631\u062F\u0646")}>{i18nT("\u0645\u06CC\u0627\u0646\u0647:") + " "}<b>{s?.latencyMs != null ? `${s.latencyMs} ms` : "—"}</b></span>
                          <span>HTTP: <b>{s?.code || "—"}</b></span>
                        </div>
                        {ctl && !isCur && s?.ok && (<button className="btn btn-ghost btn-sm shrink-0" disabled={!!busy} onClick={() => run("sw" + pr, () => setBridgeProtoActiveAction(b.id, pr), i18nTV("\u0628\u0647 \u27E60\u27E7 \u0633\u0648\u0626\u06CC\u0686 \u0634\u062F", PROTO_SHORT[pr]))}>{" " + i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u06CC\u0646 \u067E\u0631\u0648\u062A\u06A9\u0644") + " "}</button>)}
                      </div>)}
                    {ctl && (<div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400">{on ? i18nT("\u0631\u0648\u0634\u0646") : i18nT("\u062E\u0627\u0645\u0648\u0634")}</span>
                          <Switch checked={on} label={i18nTV("\u0631\u0648\u0634\u0646 \u06CC\u0627 \u062E\u0627\u0645\u0648\u0634 \u27E60\u27E7", PROTO_SHORT[pr])} onChange={(v) => run("ptog" + pr, () => setBridgeProtoEnabledAction(b.id, pr, v), v ? i18nTV("\u27E60\u27E7 \u0631\u0648\u0634\u0646 \u0634\u062F", PROTO_SHORT[pr]) : i18nTV("\u27E60\u27E7 \u062E\u0627\u0645\u0648\u0634 \u0634\u062F", PROTO_SHORT[pr]))}/>
                        </div>
                        <span className="flex min-w-0 max-w-full shrink justify-start">
                          {cleanIp ? (<span className="badge badge-ok ltr max-w-full overflow-hidden text-ellipsis text-[0.7rem]" dir="ltr" title={i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u067E\u0631\u0648\u062A\u06A9\u0644")}>
                              {cleanIp}
                            </span>) : null}
                        </span>
                      </div>)}
                  </div>);
                })}
            </div>) : (<div className="grid min-w-0 gap-2">
              {b.proto.enabled.map((pr) => {
                    const s = b.proto.states.find((x) => x.proto === pr);
                    const isCur = pr === current;
                    const status = s?.blocked ? i18nT(CHALLENGE) : !s || s.ok === null ? i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0633\u0646\u062C\u0634") : s.ok ? i18nT("\u0633\u0627\u0644\u0645") : i18nT("\u0642\u0637\u0639");
                    const tone = status === i18nT("\u0633\u0627\u0644\u0645") ? "badge-ok" : status === i18nT("\u0642\u0637\u0639") ? "badge-bad" : "badge-warn";
                    const frame = isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]";
                    return (<div key={pr} className={`flex min-w-0 max-w-full flex-wrap items-center justify-between gap-x-3 gap-y-1.5 overflow-hidden rounded-xl border px-3 py-2.5 ${frame}`}>
                    <span className="text-sm font-semibold">{PROTO_SHORT[pr]}</span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                      <span title={i18nT("\u0645\u06CC\u0627\u0646\u0647\u200C\u06CC \u06F3 \u0646\u0645\u0648\u0646\u0647\u200C\u06CC \u0645\u0648\u0641\u0642 \u067E\u0633 \u0627\u0632 \u06CC\u06A9 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06AF\u0631\u0645\u200C\u06A9\u0631\u062F\u0646")}>{i18nT("\u0645\u06CC\u0627\u0646\u0647:") + " "}<b>{s?.latencyMs != null ? `${s.latencyMs} ms` : "—"}</b></span>
                      <span>HTTP: <b>{s?.code || "—"}</b></span>
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {isCur && b.proto.autoSwitch && <span className="badge badge-mute">{i18nT("\u062E\u0648\u062F\u06A9\u0627\u0631")}</span>}
                      {isCur && <span className="badge badge-ok">{i18nT("\u0641\u0639\u0627\u0644")}</span>}
                      {!(isCur && status === i18nT("\u0633\u0627\u0644\u0645")) && <span className={`badge badge-wrap ${tone}`}><span className="dot"/>{status}</span>}
                    </span>
                  </div>);
                })}
            </div>)}
          {b.proto.note && <p className="mt-3 break-words rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs leading-6 text-slate-400">{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u0627\u0631\u0632\u06CC\u0627\u0628\u06CC:") + " "}{runtimeT(b.proto.note)}</p>}
          {ctl && full && (<div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-sm text-slate-300">{i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")}</span>
                <Switch checked={b.proto.autoSwitch} label={i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")} onChange={(v) => run("pauto", () => setBridgeProtoAutoAction(b.id, v), v ? i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0631\u0648\u0634\u0646 \u0634\u062F") : i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u062E\u0627\u0645\u0648\u0634 \u0634\u062F"))}/>
              </div>
              <p className="max-w-md text-xs leading-6 text-slate-500">
                {b.proto.autoSwitch
                    ? i18nT("\u067E\u0646\u0644 \u0648\u0642\u062A\u06CC \u067E\u0631\u0648\u062A\u06A9\u0644 \u0641\u0639\u0644\u06CC \u0642\u0637\u0639 \u0634\u0648\u062F \u06CC\u0627 \u067E\u0631\u0648\u062A\u06A9\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u06F3 \u0631\u0627\u0646\u062F \u067E\u06CC\u0627\u067E\u06CC \u062D\u062F\u0627\u0642\u0644 \u06F2\u06F0\u066A \u0648 \u06F1\u06F0 ms \u0633\u0631\u06CC\u0639\u200C\u062A\u0631 \u0628\u0627\u0634\u062F\u060C \u062E\u0648\u062F\u0634 \u0633\u0648\u0626\u06CC\u0686 \u0645\u06CC\u200C\u06A9\u0646\u062F \u0648 \u0641\u0642\u0637 \u0646\u0648\u062A\u06CC\u0641\u06CC\u06A9\u06CC\u0634\u0646 \u0645\u06CC\u200C\u062F\u0647\u062F.") : i18nT("\u067E\u0646\u0644 \u0628\u0647\u062A\u0631\u06CC\u0646 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0631\u0627 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u06CC\u200C\u062F\u0647\u062F \u0648 \u062A\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0634\u0645\u0627 \u062A\u063A\u06CC\u06CC\u0631\u06CC \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.")}
              </p>
            </div>)}
          {ctl && !full && (<div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
              <span className="text-sm text-slate-300">{i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")}</span>
              <Switch checked={b.proto.autoSwitch} label={i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644")} onChange={(v) => run("pauto", () => setBridgeProtoAutoAction(b.id, v), v ? i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u0631\u0648\u0634\u0646 \u0634\u062F") : i18nT("\u0633\u0648\u0626\u06CC\u0686 \u062E\u0648\u062F\u06A9\u0627\u0631 \u062E\u0627\u0645\u0648\u0634 \u0634\u062F"))}/>
            </div>)}
        </>)}
      {ctl && <SmartSettings kind="proto" bridgeId={b.id} initial={b.proto.settings ?? { betterPct: 20, minGainMs: 10, confirmRounds: 3, cooldownMin: 10 }} onData={onData}/>}
    </div>);
    const revokedNotice = b.portalRevoked ? (<div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-xs leading-6 text-rose-200">
      <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-rose-300"/>
      <div>
        <b>{i18nT("\u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C \u062F\u0631 \u067E\u0648\u0631\u062A\u0627\u0644 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.")}</b>{" " + i18nT("\u067E\u0648\u0631\u062A\u0627\u0644 \u06AF\u0632\u0627\u0631\u0634\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C \u0631\u0627 \u0631\u062F \u0645\u06CC\u200C\u06A9\u0646\u062F (")}{b.portalMessage ?? i18nT("\u0627\u062E\u0637\u0627\u0631")}{i18nT("). \u0627\u062D\u062A\u0645\u0627\u0644\u0627\u064B \u0644\u0648\u06A9\u06CC\u0634\u0646 \u062F\u0631 \u067E\u0648\u0631\u062A\u0627\u0644 \u062D\u0630\u0641 \u0634\u062F\u0647 \u06CC\u0627 UUID \u0622\u0646 \u0686\u0631\u062E\u06CC\u062F\u0647 \u0627\u0633\u062A. Bundle \u062C\u062F\u06CC\u062F \u0631\u0627 \u062F\u0631 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0627\u06CC\u0646 \u0628\u0631\u06CC\u062C \u0631\u0627 \u062D\u0630\u0641 \u06A9\u0646\u06CC\u062F. \u0648\u0636\u0639\u06CC\u062A\u200C\u0647\u0627\u06CC \u0632\u06CC\u0631 \u0645\u0631\u0628\u0648\u0637 \u0628\u0647 \u0622\u062E\u0631\u06CC\u0646 \u06AF\u0632\u0627\u0631\u0634 \u0645\u0648\u0641\u0642 \u0627\u0633\u062A \u0648 \u0628\u0647\u200C\u0631\u0648\u0632 \u0646\u06CC\u0633\u062A.") + " "}</div>
    </div>) : null;
    if (full) {
        return (<div className="min-w-0 space-y-4">
        {revokedNotice}
        {cdnCard}
        {protoCard}
      </div>);
    }
    return (<div className="min-w-0 space-y-4">
      {revokedNotice}
      <div className="grid min-w-0 items-stretch gap-4 lg:grid-cols-2">
        {cdnCard}
        {protoCard}
      </div>
    </div>);
}
