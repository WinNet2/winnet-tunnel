"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getBridgeCleanIpAction,
  reprobeBridgeCleanIpsAction,
  saveBridgeCleanIpAction,
  setBridgeCleanAutoAction,
  type BridgeMonView,
  type BridgesData,
  type CleanIpHealth,
  type CleanSwitchInfo,
} from "@/app/bridge-actions";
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

/**
 * انتخاب آی‌پی تمیز روی بریج — برای هر CDN و هر پروتکل یک منوی کشویی + سوییچ خودکار.
 * فقط آی‌پی‌هایی نمایش داده می‌شوند که اسکنر روی همین بریج سالم تشخیص داده است.
 */
export default function CleanIpPicker({ b, onData }: { b: BridgeMonView; onData?: (d: BridgesData) => void }) {
  const { notify, toast } = useUI();
  const [map, setMap] = useState<SelMap>(b.cleanIps ?? {});
  const [auto, setAuto] = useState<AutoMap>({});
  const [items, setItems] = useState<Item[]>([]);
  const [health, setHealth] = useState<CleanIpHealth[]>([]);
  const [switchInfo, setSwitchInfo] = useState<Record<string, CleanSwitchInfo>>({});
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
      }
    } catch {
      /* ignore */
    } finally {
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
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, ip ? `آی‌پی تمیز ${ip} اعمال شد` : "آی‌پی تمیز برداشته شد");
      if (r.data) onData?.(r.data);
      await load();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleAuto(cdn: Cdn, proto: Proto, on: boolean) {
    setBusy("a" + cdn + proto);
    try {
      const r = await setBridgeCleanAutoAction(b.id, cdn, proto, on);
      notify(
        { ok: r.ok, error: r.error, msgs: r.msgs },
        on ? `سوئیچ خودکار ${CDN_LABEL[cdn]} · ${PROTO_SHORT[proto]} روشن شد` : "سوئیچ خودکار خاموش شد",
      );
      if (r.data) onData?.(r.data);
      await load();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function reprobe() {
    setBusy("reprobe");
    try {
      const r = await reprobeBridgeCleanIpsAction(b.id);
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, r.note ?? "لیست به‌روزرسانی شد");
      if (r.data) onData?.(r.data);
      await load();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  const cdns = CDNS.filter((c) => b.cdn.providers.find((x) => x.cdn === c)?.enabled);
  const protos = PROTOS.filter((p) => b.proto.flags[p]);
  const healthOf = (cdn: Cdn, proto: Proto) => health.find((h) => h.cdn === cdn && h.proto === proto);

  return (
    <div className="glass-flat p-4 sm:p-5">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold">
          <Icon name="shield" size={17} className="text-cyan-300" /> مانیتور ای پی تمیز
        </div>
        <button className="btn btn-sm" disabled={!!busy} onClick={() => void reprobe()}>
          {busy === "reprobe" ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} به‌روزرسانی لیست
        </button>
      </div>
      <p className="mb-4 text-xs leading-6 text-slate-500">
        برای هر CDN و هر پروتکل جداگانه انتخاب می‌شود و روی همان مسیر تانل اعمال می‌شود. با روشن‌کردن سوئیچ خودکار، اگر پینگ آی‌پی فعلی به‌شدت بالا برود یا کامل قطع شود، پنل خودش آی‌پی تمیز سالم‌تری انتخاب می‌کند و بدون ری‌استارت Xray اعمال می‌شود.
      </p>

      {cdns.length === 0 || protos.length === 0 ? (
        <p className="text-sm text-slate-500">ابتدا حداقل یک CDN و یک پروتکل فعال داشته باشید.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {cdns.map((c) => (
            <div key={c} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              <div className="mb-2 font-semibold">{CDN_LABEL[c]}</div>
              <div className="space-y-2.5">
                {protos.map((p) => {
                  const opts = items
                    .filter((x) => x.cdn === c && x.proto === p)
                    .sort((a, y) => (a.latencyMs ?? 99999) - (y.latencyMs ?? 99999));
                  const cur = map?.[c]?.[p] ?? "";
                  const hasCur = !!cur && opts.some((x) => x.ip === cur);
                  const autoOn = !!auto?.[c]?.[p];
                  const h = healthOf(c, p);
                  const key = c + p;
                  const si = switchInfo[key];
                  const switchAt = si?.at || h?.lastSwitchAt || 0;
                  const switchTime = switchAt ? new Date(switchAt).toLocaleTimeString("fa-IR") : "—";
                  return (
                    <div key={p} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-200">{PROTO_SHORT[p]}</span>
                          {autoOn && h ? (
                            <span
                              className={`badge text-[0.65rem] ${
                                h.ok === false
                                  ? "badge-bad"
                                  : h.latencyMs != null && h.latencyMs > 800
                                    ? "badge-warn"
                                    : h.ok
                                      ? "badge-ok"
                                      : "badge-mute"
                              }`}
                            >
                              <span className="dot" />
                              {h.ok === false ? (
                                <span>{h.note || "قطع"}</span>
                              ) : h.ok === true ? (
                                <span dir="ltr">{h.latencyMs ?? 0} ms</span>
                              ) : (
                                <span>در انتظار</span>
                              )}
                            </span>
                          ) : null}
                          {(busy === key || busy === "a" + key) && <Spinner size={14} />}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[0.7rem] text-slate-400">سوئیچ خودکار</span>
                          <Switch
                            checked={autoOn}
                            label={`سوئیچ خودکار ${PROTO_SHORT[p]}`}
                            disabled={!!busy || !cur}
                            onChange={(v) => void toggleAuto(c, p, v)}
                          />
                        </div>
                      </div>

                      <select
                        className={`field h-9 w-full text-xs ${cur ? "!border-emerald-400/50 !text-emerald-300" : ""}`}
                        value={cur}
                        disabled={!!busy}
                        onChange={(e) => void pick(c, p, e.target.value)}
                      >
                        <option value="">بدون آی‌پی تمیز (استفاده از آدرس/دامنه)</option>
                        {cur && !hasCur && <option value={cur}>{cur} (خارج از لیست)</option>}
                        {opts.map((x) => (
                          <option key={x.ip} value={x.ip}>
                            {x.ip}
                          </option>
                        ))}
                      </select>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[0.65rem] text-slate-500">
                        <span>{switchAt ? <>آخرین سوئیچ خودکار: {switchTime}</> : "هنوز سوئیچ خودکاری انجام نشده"}</span>
                        {si?.from && si?.to && (
                          <span className="ltr" dir="ltr">{si.from} → {si.to} · {si.ms ?? "—"} ms</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {loaded && items.length === 0 && (
        <p className="mt-3 text-xs text-slate-500">
          هنوز آی‌پی تمیزی اسکن نشده است؛ از صفحه‌ی «آی‌پی تمیز» در منو اسکن کنید.
        </p>
      )}
    </div>
  );
}
