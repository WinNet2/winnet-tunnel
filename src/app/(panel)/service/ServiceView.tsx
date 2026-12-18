"use client";

import { useCallback, useEffect, useState } from "react";
import { applyAction, clearLogsAction, logsAction, serviceControlAction } from "@/app/actions";
import { getMaintenanceAction } from "@/app/maintenance-actions";
import { CopyButton, Icon, PageHeader, Spinner, timeAgo, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import MaintenancePanel from "./MaintenancePanel";
import TimezoneCard from "./TimezoneCard";
import UpdatePanel from "./UpdatePanel";

type Logs = NonNullable<Awaited<ReturnType<typeof logsAction>>["data"]>;
type Tab = "events" | "journal" | "config" | "maint" | "update";

export default function ServiceView() {
  const { notify, confirm, toast } = useUI();
  const [d, setD] = useState<Logs | null>(null);
  const [tz, setTz] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("events");
  const [busy, setBusy] = useState<string | null>(null);
  const [evPage, setEvPage] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await logsAction();
      if (r.ok && r.data) setD(r.data);
    } catch {
      toast("error", "دریافت لاگ ناموفق بود.");
    }
  }, [toast]);

  const loadTz = useCallback(async () => {
    const r = await getMaintenanceAction();
    if (r.ok && r.data) setTz(r.data.timezone.tz);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    void loadTz();
  }, [load, loadTz]);

  async function ctl(act: "start" | "stop" | "restart") {
    if (act === "stop" && !(await confirm({ title: "توقف Xray؟", body: "تمام تانل‌ها تا شروع دوباره قطع می‌شوند.", okText: "توقف", danger: true }))) return;
    setBusy(act);
    try {
      notify(await serviceControlAction(act), act === "stop" ? "متوقف شد" : "Xray اجرا شد");
      await load();
    } finally {
      setBusy(null);
    }
  }

  const tabs: [Tab, string][] = [
    ["events", "رویدادها"],
    ["journal", "لاگ Xray"],
    ["config", "کانفیگ تولیدشده"],
    ["maint", "بکاپ، تلگرام و لاگ"],
    ["update", "بروزرسانی"],
  ];

  const EV_PER = 15;
  const evPages = Math.max(1, Math.ceil((d?.events.length ?? 0) / EV_PER));
  const evCur = Math.min(evPage, evPages - 1);
  const evItems = d ? d.events.slice(evCur * EV_PER, evCur * EV_PER + EV_PER) : [];

  return (
    <div>
      <PageHeader title="سرویس و لاگ" subtitle="کنترل Xray، لاگ‌ها، بکاپ و زمان‌بندی‌ها." />

      <div className="glass mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <div className={`grid h-12 w-12 place-items-center rounded-2xl border border-white/10 ${d?.info.active ? "bg-emerald-400/10 text-emerald-300" : "bg-white/5 text-slate-400"}`}>
            <Icon name="power" size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2 font-bold">
              Xray-core{" "}
              {d &&
                (d.info.active ? (
                  <span className="badge badge-ok"><span className="dot dot-live" />در حال اجرا</span>
                ) : (
                  <span className="badge badge-mute"><span className="dot" />{d.info.live ? "متوقف" : "نصب نیست"}</span>
                ))}
            </div>
            <div className="ltr mt-1 text-xs text-slate-500" dir="ltr">
              {d?.info.version || "—"} {d?.info.uptime ? `· since ${d.info.uptime}` : ""}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm" disabled={!!busy} onClick={() => ctl("restart")}>
            {busy === "restart" ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} اعمال و ری‌استارت
          </button>
          <button className="btn btn-sm btn-danger" disabled={!!busy} onClick={() => ctl("stop")}>
            <Icon name="power" size={15} /> توقف
          </button>
          <button
            className="btn btn-sm"
            disabled={!!busy}
            onClick={async () => {
              setBusy("apply");
              try {
                notify(await applyAction(), "اعمال شد");
                await load();
              } finally {
                setBusy(null);
              }
            }}
          >
            {busy === "apply" ? <Spinner size={14} /> : <Icon name="bolt" size={15} />} اعمال مجدد
          </button>
        </div>
      </div>

      <div className="mb-6">
        {tz !== null && <TimezoneCard initial={tz} onSaved={loadTz} />}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="glass-flat inline-flex flex-wrap p-1 text-sm">
          {tabs.map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-[10px] px-4 py-1.5 transition ${tab === k ? "bg-white/10 font-bold" : "text-slate-400 hover:text-slate-200"}`}
            >
              {l}
            </button>
          ))}
        </div>
        {(tab === "events" || tab === "journal" || tab === "config") && (
          <div className="flex gap-2">
            <button className="btn btn-sm" onClick={load}>
              <Icon name="refresh" size={15} /> تازه‌سازی
            </button>
            {tab === "events" && (
              <button
                className="btn btn-sm btn-danger"
                onClick={async () => {
                  if (!(await confirm({ title: "پاک کردن لاگ‌ها؟", body: "تاریخچه رویدادها و پروب‌ها حذف می‌شود.", okText: "پاک کن", danger: true }))) return;
                  notify(await clearLogsAction(), "پاک شد");
                  await load();
                }}
              >
                <Icon name="trash" size={15} /> پاک‌سازی
              </button>
            )}
          </div>
        )}
      </div>

      {tab === "update" ? (
        <UpdatePanel />
      ) : tab === "maint" ? (
        <MaintenancePanel />
      ) : !d ? (
        <div className="skeleton h-64" />
      ) : tab === "events" ? (
        <>
          <SlidePage k={evCur}>
            <div className="glass divide-y divide-white/[0.06] overflow-hidden">
              {d.events.length === 0 && <div className="p-8 text-center text-sm text-slate-500">رویدادی ثبت نشده است.</div>}
              {evItems.map((e) => (
                <div key={e.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                  <span className={`dot mt-2 shrink-0 ${e.level === "error" ? "text-rose-400" : e.level === "warn" ? "text-amber-400" : e.level === "ok" ? "text-emerald-400" : "text-cyan-300"}`} />
                  <span className="badge badge-mute shrink-0">{e.scope}</span>
                  <span className="flex-1 whitespace-pre-line break-words leading-7 text-slate-300">{e.message}</span>
                  <span className="shrink-0 pt-0.5 text-xs text-slate-500">{timeAgo(e.at)}</span>
                </div>
              ))}
            </div>
          </SlidePage>
          <Pager page={evCur + 1} pages={evPages} onChange={(p) => setEvPage(p - 1)} />
        </>
      ) : tab === "journal" ? (
        <pre className="code max-h-[32rem]">{d.journal || (d.info.live ? "لاگی وجود ندارد." : "Xray روی این ماشین نصب نیست.")}</pre>
      ) : (
        <div>
          <div className="mb-2 flex justify-end">
            <CopyButton text={d.config} label="کپی کانفیگ" />
          </div>
          <pre className="code max-h-[34rem]">{d.config}</pre>
          <p className="mt-2 text-xs text-slate-500">UUIDها برای امنیت مخفی شده‌اند.</p>
        </div>
      )}
    </div>
  );
}
