"use client";

import { useState } from "react";
import {
  probeBridgeCdnAction,
  probeBridgeProtoAction,
  saveBridgeCdnAction,
  saveBridgeProvidersAction,
  setBridgeCdnActiveAction,
  setBridgeProtoActiveAction,
  setBridgeProtoAutoAction,
  setBridgeProtoEnabledAction,
  type BridgeMonView,
  type BridgeProviderView,
  type BridgesData,
} from "@/app/bridge-actions";
import { Icon, Spinner, Switch, timeAgo, useUI } from "@/components/ui";
import { PROTO_LABEL, PROTOS, type Cdn, type Proto } from "@/lib/types";

const PROTO_SHORT: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const CHALLENGE = "چالش امنیتی Cloudflare";
const PENDING = ["مشکوک", "در حال سنجش"];

export const CLOUDFLARE_GUIDE = (
  <details className="mb-4 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] px-3 py-2 text-xs leading-6 text-slate-300">
    <summary className="cursor-pointer font-semibold text-amber-300/90">راهنمای Cloudflare؛ قبل از شروع حتماً انجام دهید</summary>
    <p className="mt-2 text-slate-400">
      اگر Cloudflare چالش امنیتی بدهد (کد 403 و هدر <span dir="ltr">cf-mitigated: challenge</span>)، پایش نمی‌تواند وضعیت را تشخیص دهد. در پنل Cloudflare:
    </p>
    <ol className="mt-2 list-decimal space-y-1 pr-5">
      <li>بخش <span dir="ltr">Security → Bots</span>: <span dir="ltr">Bot Fight Mode</span> را خاموش کنید.</li>
      <li>بخش <span dir="ltr">Security → Settings</span>: <span dir="ltr">Security Level</span> را روی پایین‌ترین حالت بگذارید.</li>
      <li>بخش <span dir="ltr">Security → WAF → Custom rules</span>: قانون Skip برای دامنه‌ی تانل بسازید.</li>
    </ol>
  </details>
);

type Draft = { domain: string; address: string; host: string; sni: string };
type CdnState = BridgeMonView["cdn"]["states"][number];

const FIELDS: [keyof Draft, string][] = [
  ["domain", "دامنه (پشت CDN)"],
  ["host", "Host"],
  ["sni", "SNI"],
];

const toDraft = (x: BridgeProviderView): Draft => ({ domain: x.domain, address: x.address, host: x.host, sni: x.sni });

function CdnItem({
  x,
  state,
  isCur,
  auto,
  ctl,
  busy,
  onToggle,
  onSave,
  onPick,
}: {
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
    ? "خاموش"
    : !x.ready
      ? "تنظیم نشده"
      : state?.blocked
        ? CHALLENGE
        : !state || state.ok === null
          ? "در حال سنجش"
          : state.down
            ? "قطع"
            : state.ok
              ? "سالم"
              : "مشکوک";
  const tone =
    status === "سالم" ? "badge-ok" : status === "قطع" ? "badge-bad" : status === "مشکوک" || status === CHALLENGE ? "badge-warn" : "badge-mute";
  const measured = x.enabled && x.ready;

  return (
    <div className={`rounded-xl border p-3 ${isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]"} ${x.enabled ? "" : "opacity-75"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{x.label}</span>
        <span className="flex items-center gap-1.5">
          {isCur && auto && <span className="badge badge-mute">خودکار</span>}
          {isCur && !PENDING.includes(status) && <span className="badge badge-ok">فعال</span>}
          {!(isCur && status === "سالم") && (
            <span className={`badge ${tone}`}>
              <span className="dot" />
              {status}
            </span>
          )}
        </span>
      </div>
      <div className="ltr mt-1.5 truncate text-xs text-slate-500" dir="ltr">
        {x.sni || x.domain || "—"} → {x.address || x.domain || "—"}
      </div>
      {measured && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
          <span>تأخیر: <b>{state?.latencyMs ? `${state.latencyMs} ms` : "—"}</b></span>
          <span>HTTP: <b>{state?.code || "—"}</b></span>
          <span className="text-slate-500">{state ? timeAgo(state.checkedAt) : ""}</span>
        </div>
      )}

      {ctl && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">{x.enabled ? "روشن" : "خاموش"}</span>
            <Switch checked={x.enabled} onChange={(v) => onToggle(v)} label={`روشن یا خاموش ${x.label}`} />
          </div>
          <div className="flex items-center gap-2">
            {onPick && x.enabled && x.ready && !isCur && (
              <button className="btn btn-sm" disabled={busy} onClick={onPick}>
                انتخاب دستی
              </button>
            )}
            <button
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => {
                setDraft(toDraft(x));
                setOpen(!open);
              }}
            >
              {open ? "بستن" : "ویرایش"}
            </button>
          </div>
        </div>
      )}

      {ctl && open && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {FIELDS.map(([key, label]) => (
            <label key={key} className="block text-xs text-slate-400">
              {label}
              <input
                className="field ltr mt-1"
                dir="ltr"
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          <div className="flex justify-end sm:col-span-2">
            <button
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => {
                onSave(draft);
                setOpen(false);
              }}
            >
              {busy && <Spinner size={14} />} ذخیره {x.label}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * مانیتور CDN و پروتکل یک بریج.
 * variant="page" (صفحه‌ی تانل‌ها، پورتال): کنترل کامل شامل اولویت، ویرایش، انتخاب دستی CDN، روشن/خاموش پروتکل و ذخیره‌ی تنظیمات CDN.
 * variant="dashboard" (داشبورد): دو مانیتور کنار هم؛ تست، سوئیچ خودکار و انتخاب دستی پروتکل. بدون روشن/خاموش و ویرایش CDN.
 * readOnly=true (بریج): فقط نمایش وضعیت سنجیده‌شده‌ی پورتال.
 */
export default function CdnMonitor({
  b,
  variant = "page",
  onData,
  readOnly = false,
}: {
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

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; data?: BridgesData; msgs?: { level: string; text: string }[] }>, okText: string) {
    setBusy(key);
    try {
      const r = await fn();
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, okText);
      if (r.data && onData) onData(r.data);
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  const cdnOff = b.cdn.override;
  const current: Proto | null = b.proto.active && b.proto.enabled.includes(b.proto.active) ? b.proto.active : b.proto.enabled[0] ?? null;
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= prio.length) return;
    const n = [...prio];
    [n[i], n[j]] = [n[j], n[i]];
    setPrio(n);
  };
  const label = (c: Cdn) => b.cdn.providers.find((x) => x.cdn === c)?.label ?? c;

  /** آی‌پی تمیز انتخاب‌شده‌ی یک پروتکل (اول از CDN فعال، در غیر این صورت اولین CDN دارای مقدار). */
  const cleanIpOf = (pr: Proto): string => {
    if (readOnly || !b.cleanIps) return "";
    const activeCdns = b.cdn.providers
      .map((x) => x.cdn)
      .filter((c) => {
        const p = b.cdn.providers.find((x) => x.cdn === c);
        const s = b.cdn.states.find((x) => x.cdn === c);
        return !!p && p.enabled && p.ready && !cdnOff.includes(c) && !s?.down;
      });
    for (const c of activeCdns) {
      const ip = b.cleanIps[c]?.[pr];
      if (ip) return ip;
    }
    for (const c of Object.keys(b.cleanIps) as Cdn[]) {
      const ip = b.cleanIps[c]?.[pr];
      if (ip) return ip;
    }
    return "";
  };

  const cdnCard = (
    <div className="glass-flat h-full p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold"><Icon name="globe" size={17} className="text-cyan-300" /> مانیتور CDN</div>
        {ctl && (
          <button className="btn btn-sm" disabled={!!busy} onClick={() => run("cprobe", () => probeBridgeCdnAction(b.id), "تست انجام شد")}>
            {busy === "cprobe" ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} تست همین حالا
          </button>
        )}
      </div>
      {full && ctl && CLOUDFLARE_GUIDE}
      <div className={full ? "grid gap-3 md:grid-cols-2" : "grid gap-3 sm:grid-cols-2"}>
        {b.cdn.providers.map((x) => {
          const s = b.cdn.states.find((st) => st.cdn === x.cdn);
          const excluded = cdnOff.includes(x.cdn);
          const isCur = x.enabled && x.ready && !excluded && !s?.down;
          return (
            <CdnItem
              key={x.cdn}
              x={x}
              state={s}
              isCur={isCur}
              auto={b.cdn.autoSwitch}
              ctl={editCdn}
              busy={!!busy}
              onToggle={(v) =>
                run(
                  "ctog" + x.cdn,
                  () =>
                    saveBridgeProvidersAction(b.id, [
                      { cdn: x.cdn, enabled: v, domain: x.domain, address: x.address, host: x.host, sni: x.sni },
                    ]),
                  v ? `${x.label} روشن شد` : `${x.label} خاموش شد`,
                )
              }
              onSave={(d) =>
                run(
                  "cedit" + x.cdn,
                  () => saveBridgeProvidersAction(b.id, [{ cdn: x.cdn, enabled: x.enabled, ...d }]),
                  `تنظیمات ${x.label} ذخیره شد`,
                )
              }
              onPick={
                editCdn
                  ? () => {
                      setAuto(false);
                      void run("cpick" + x.cdn, () => setBridgeCdnActiveAction(b.id, x.cdn), `${x.label} به‌صورت دستی انتخاب شد`);
                    }
                  : undefined
              }
            />
          );
        })}
      </div>
      {b.cdn.note && <p className="mt-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs leading-6 text-slate-400">آخرین ارزیابی: {b.cdn.note}</p>}

      {ctl && !full && (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
          <span className="text-sm text-slate-300">سوئیچ خودکار CDN</span>
          <Switch
            checked={b.cdn.autoSwitch}
            label="سوئیچ خودکار CDN"
            onChange={(v) =>
              run("cauto", () => saveBridgeCdnAction(b.id, v, b.cdn.priority), v ? "سوئیچ خودکار CDN روشن شد" : "سوئیچ خودکار CDN خاموش شد")
            }
          />
        </div>
      )}

      {full && ctl && (
        <>
          <div className="mt-4 grid gap-4 border-t border-white/[0.06] pt-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-300">سوئیچ خودکار CDN</span>
                <Switch checked={auto} onChange={setAuto} label="سوئیچ خودکار CDN" />
              </div>
              <p className="text-xs leading-6 text-slate-500">بعد از ۲ خطای پشت‌سرهم CDN کنار گذاشته می‌شود و بعد از ۳ موفقیت دوباره برمی‌گردد.</p>
            </div>
            <div>
              <div className="mb-2 text-sm text-slate-300">اولویت (بالا = اصلی)</div>
              <div className="space-y-1.5">
                {prio.map((c, i) => (
                  <div key={c} className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-sm">
                    <span>{i + 1}. {label(c)}</span>
                    <span className="flex gap-1">
                      <button className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0}>▲</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === prio.length - 1}>▼</button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run("csave", () => saveBridgeCdnAction(b.id, auto, prio), "تنظیمات CDN ذخیره شد")}>
              {busy === "csave" && <Spinner size={14} />} ذخیره تنظیمات سوئیچ CDN
            </button>
          </div>
        </>
      )}
    </div>
  );

  const protoCard = (
    <div className="glass-flat h-full p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold"><Icon name="tunnel" size={17} className="text-cyan-300" /> مانیتور پروتکل</div>
        {ctl && (
          <button className="btn btn-sm" disabled={!!busy} onClick={() => run("pprobe", () => probeBridgeProtoAction(b.id), "تست پروتکل‌ها انجام شد")}>
            {busy === "pprobe" ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} تست پروتکل‌ها
          </button>
        )}
      </div>
      {full && (
        <p className="mb-4 text-xs leading-6 text-slate-500">
          هر پروتکل روی مسیر CDN فعال تست می‌شود. پیشنهاد سوئیچ در نوتیفیکیشن‌ها ظاهر می‌شود و سوئیچ خودکار در صورت روشن بودن انجام می‌شود.
        </p>
      )}
      {!full && b.proto.enabled.length === 0 ? (
        <p className="text-sm text-slate-500">هیچ پروتکلی فعال نیست.</p>
      ) : (
        <>
          {full ? (
            <div className="grid gap-3 md:grid-cols-3">
              {PROTOS.map((pr) => {
                const on = !!b.proto.flags[pr];
                const s = b.proto.states.find((x) => x.proto === pr);
                const isCur = on && pr === current;
                const cleanIp = cleanIpOf(pr);
                const status = !on
                  ? "خاموش"
                  : s?.blocked
                    ? CHALLENGE
                    : !s || s.ok === null
                      ? "در حال سنجش"
                      : s.ok
                        ? "سالم"
                        : "قطع";
                const tone =
                  status === "سالم" ? "badge-ok" : status === "قطع" ? "badge-bad" : status === "خاموش" ? "badge-mute" : "badge-warn";
                const frame = isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]";
                return (
                  <div key={pr} className={`rounded-xl border p-3 ${frame} ${on ? "" : "opacity-75"}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{PROTO_SHORT[pr]}</span>
                      {isCur ? (
                        <span className="flex items-center gap-1.5">
                          {b.proto.autoSwitch && <span className="badge badge-mute">خودکار</span>}
                          <span className="badge badge-ok">فعال</span>
                        </span>
                      ) : (
                        <span className={`badge ${tone}`}><span className="dot" />{status}</span>
                      )}
                    </div>
                    <div className="mt-2 text-[0.7rem] text-slate-500">{PROTO_LABEL[pr]}</div>
                    {on && (
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs tabular-nums">
                        <div className="flex gap-4">
                          <span>تأخیر: <b>{s?.latencyMs ? `${s.latencyMs} ms` : "—"}</b></span>
                          <span>HTTP: <b>{s?.code || "—"}</b></span>
                        </div>
                        {ctl && !isCur && s?.ok && (
                          <button
                            className="btn btn-ghost btn-sm shrink-0"
                            disabled={!!busy}
                            onClick={() => run("sw" + pr, () => setBridgeProtoActiveAction(b.id, pr), `به ${PROTO_SHORT[pr]} سوئیچ شد`)}
                          >
                            انتخاب این پروتکل
                          </button>
                        )}
                      </div>
                    )}
                    {ctl && (
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-slate-400">{on ? "روشن" : "خاموش"}</span>
                          <Switch
                            checked={on}
                            label={`روشن یا خاموش ${PROTO_SHORT[pr]}`}
                            onChange={(v) =>
                              run(
                                "ptog" + pr,
                                () => setBridgeProtoEnabledAction(b.id, pr, v),
                                v ? `${PROTO_SHORT[pr]} روشن شد` : `${PROTO_SHORT[pr]} خاموش شد`,
                              )
                            }
                          />
                        </div>
                        <span className="flex min-w-[5.5rem] shrink-0 justify-start">
                          {!readOnly && cleanIp ? (
                            <span className="badge badge-ok ltr text-[0.7rem]" dir="ltr" title="آی‌پی تمیز انتخاب‌شده برای این پروتکل">
                              {cleanIp}
                            </span>
                          ) : null}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid gap-2">
              {b.proto.enabled.map((pr) => {
                const s = b.proto.states.find((x) => x.proto === pr);
                const isCur = pr === current;
                const status = s?.blocked ? CHALLENGE : !s || s.ok === null ? "در حال سنجش" : s.ok ? "سالم" : "قطع";
                const tone = status === "سالم" ? "badge-ok" : status === "قطع" ? "badge-bad" : "badge-warn";
                const frame = isCur ? "border-cyan-400/35 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]";
                return (
                  <div key={pr} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2.5 ${frame}`}>
                    <span className="text-sm font-semibold">{PROTO_SHORT[pr]}</span>
                    <span className="flex items-center gap-3 text-xs tabular-nums">
                      <span>تأخیر: <b>{s?.latencyMs ? `${s.latencyMs} ms` : "—"}</b></span>
                      <span>HTTP: <b>{s?.code || "—"}</b></span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {isCur && b.proto.autoSwitch && <span className="badge badge-mute">خودکار</span>}
                      {isCur && <span className="badge badge-ok">فعال</span>}
                      {!(isCur && status === "سالم") && <span className={`badge ${tone}`}><span className="dot" />{status}</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {b.proto.note && <p className="mt-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs leading-6 text-slate-400">آخرین ارزیابی: {b.proto.note}</p>}
          {ctl && full && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-sm text-slate-300">سوئیچ خودکار پروتکل</span>
                <Switch
                  checked={b.proto.autoSwitch}
                  label="سوئیچ خودکار پروتکل"
                  onChange={(v) => run("pauto", () => setBridgeProtoAutoAction(b.id, v), v ? "سوئیچ خودکار روشن شد" : "سوئیچ خودکار خاموش شد")}
                />
              </div>
              <p className="max-w-md text-xs leading-6 text-slate-500">
                {b.proto.autoSwitch
                  ? "پنل وقتی پروتکل فعلی قطع شود یا پروتکل دیگری حداقل ۲۰٪ و ۱۰ ms سریع‌تر باشد، خودش سوئیچ می‌کند و فقط نوتیفیکیشن می‌دهد."
                  : "پنل بهترین پروتکل را پیشنهاد می‌دهد و تا تأیید شما تغییری نمی‌کند."}
              </p>
            </div>
          )}
          {ctl && !full && (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
              <span className="text-sm text-slate-300">سوئیچ خودکار پروتکل</span>
              <Switch
                checked={b.proto.autoSwitch}
                label="سوئیچ خودکار پروتکل"
                onChange={(v) => run("pauto", () => setBridgeProtoAutoAction(b.id, v), v ? "سوئیچ خودکار روشن شد" : "سوئیچ خودکار خاموش شد")}
              />
            </div>
          )}
        </>
      )}
    </div>
  );

  const revokedNotice = b.portalRevoked ? (
    <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2.5 text-xs leading-6 text-rose-200">
      <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-rose-300" />
      <div>
        <b>این بریج در پورتال معتبر نیست.</b> پورتال گزارش‌های این بریج را رد می‌کند ({b.portalMessage ?? "اخطار"}). احتمالاً لوکیشن در پورتال حذف شده یا UUID آن چرخیده است. Bundle جدید را در سرور خارج وارد کنید یا این بریج را حذف کنید. وضعیت‌های زیر مربوط به آخرین گزارش موفق است و به‌روز نیست.
      </div>
    </div>
  ) : null;

  if (full) {
    return (
      <div className="space-y-4">
        {revokedNotice}
        {cdnCard}
        {protoCard}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {revokedNotice}
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        {cdnCard}
        {protoCard}
      </div>
    </div>
  );
}
