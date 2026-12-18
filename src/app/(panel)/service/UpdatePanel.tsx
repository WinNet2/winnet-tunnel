"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { checkUpdatesAction, getUpdatePanelAction, startUpdateAction, type UpdatePanelData } from "@/app/update-actions";
import { Icon, Spinner, timeAgo, useUI } from "@/components/ui";
import type { UpdateJobStep } from "./update-types";

const stepIcon: Record<string, string> = {
  pending: "○",
  running: "◔",
  ok: "✓",
  error: "✕",
};

export default function UpdatePanel() {
  const { toast, confirm } = useUI();
  const [d, setD] = useState<UpdatePanelData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const prevStatus = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getUpdatePanelAction();
      if (r.ok && r.data) {
        setD(r.data);
        setGone(false);
        const st = r.data.job?.status ?? null;
        if ((prevStatus.current === "running" || prevStatus.current === "restarting") && st === "done") {
          toast("ok", r.data.job?.kind === "panel" ? "پنل به‌روزرسانی شد" : "هسته‌ی Xray به‌روزرسانی شد");
        }
        prevStatus.current = st;
      }
    } catch {
      // During a panel restart requests fail for a few seconds; keep polling.
      setGone(true);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const live = !!d && (d.job?.status === "running" || d.job?.status === "restarting");
  useEffect(() => {
    if (!live && !gone) return;
    const t = setInterval(() => void load(), live ? 1500 : 2500);
    return () => clearInterval(t);
  }, [live, gone, load]);

  async function check() {
    setBusy("check");
    try {
      const r = await checkUpdatesAction();
      if (r.ok && r.data) setD(r.data);
      else toast("error", r.error ?? "بررسی آپدیت ناموفق بود.");
    } catch {
      toast("error", "اتصال به سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function run(kind: "panel" | "xray") {
    const ok = await confirm({
      title: kind === "panel" ? "به‌روزرسانی پنل؟" : "به‌روزرسانی هسته‌ی Xray؟",
      body:
        kind === "panel"
          ? "سورس جدید از GitHub دریافت، بیلد و سپس پنل ری‌استارت می‌شود. چند ثانیه اتصال پنل قطع می‌شود."
          : "باینری جدید دانلود، تست و جایگزین می‌شود؛ Xray یک بار ری‌استارت می‌شود تا نسخه‌ی جدید بالا بیاید.",
      okText: "شروع به‌روزرسانی",
    });
    if (!ok) return;
    setBusy(kind);
    try {
      const r = await startUpdateAction(kind);
      if (!r.ok) return toast("error", r.error ?? "شروع به‌روزرسانی ناموفق بود.");
      if (r.data) setD(r.data);
    } catch {
      toast("error", "اتصال به سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  if (!d) return <div className="skeleton h-64" />;
  const { info, job } = d;
  const running = !!job && (job.status === "running" || job.status === "restarting");
  const later = (v: string | null) => (v ? <span className="ltr" dir="ltr">{v}</span> : <span className="text-slate-500">—</span>);

  return (
    <div className="space-y-4">
      <div className="glass p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold">
            <Icon name="refresh" size={18} className="text-cyan-300" /> بررسی نسخه‌ها و به‌روزرسانی
          </div>
          <button className="btn btn-sm" disabled={busy === "check" || running} onClick={check}>
            {busy === "check" ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} بررسی آپدیت
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="glass-flat p-4">
            <div className="mb-2 flex items-center justify-between">
              <b>پنل WinNet Tunnel</b>
              {info.panel.hasUpdate ? <span className="badge badge-ok">نسخه جدید</span> : <span className="badge badge-mute">به‌روز</span>}
            </div>
            <div className="text-sm text-slate-300">نصب‌شده: {later(info.panel.current)}</div>
            <div className="mt-1 text-sm text-slate-300">
              آخرین نسخه: {later(info.panel.latest)}
              {info.panel.url && (
                <a className="mr-2 text-cyan-300 hover:underline" href={info.panel.url} target="_blank" rel="noreferrer">GitHub</a>
              )}
            </div>
            {info.panel.error && <div className="mt-1 text-xs text-amber-300">خطای بررسی: {info.panel.error}</div>}
            <button
              className="btn btn-sm btn-primary mt-3"
              disabled={!!busy || running || !info.live || !info.panel.hasUpdate}
              onClick={() => run("panel")}
            >
              {busy === "panel" ? <Spinner size={14} /> : <Icon name="bolt" size={15} />} به‌روزرسانی پنل
            </button>
          </div>
          <div className="glass-flat p-4">
            <div className="mb-2 flex items-center justify-between">
              <b>هسته‌ی Xray Core</b>
              {info.xray.hasUpdate ? <span className="badge badge-ok">نسخه جدید</span> : <span className="badge badge-mute">به‌روز</span>}
            </div>
            <div className="text-sm text-slate-300">نصب‌شده: {later(info.xray.current || null)}</div>
            <div className="mt-1 text-sm text-slate-300">
              آخرین نسخه: {later(info.xray.latest)}
              {info.xray.url && (
                <a className="mr-2 text-cyan-300 hover:underline" href={info.xray.url} target="_blank" rel="noreferrer">GitHub</a>
              )}
            </div>
            {info.xray.error && <div className="mt-1 text-xs text-amber-300">خطای بررسی: {info.xray.error}</div>}
            <button
              className="btn btn-sm btn-primary mt-3"
              disabled={!!busy || running || !info.live || !info.xray.hasUpdate}
              onClick={() => run("xray")}
            >
              {busy === "xray" ? <Spinner size={14} /> : <Icon name="bolt" size={15} />} به‌روزرسانی Xray
            </button>
          </div>
        </div>
        <div className="mt-3 text-xs text-slate-500">
          {info.checkedAt ? `آخرین بررسی: ${timeAgo(info.checkedAt)}` : "هنوز بررسی نشده است."} · بررسی خودکار هر ۶ ساعت انجام می‌شود و در صورت وجود نسخه‌ی جدید نوتیف داده می‌شود.
          {!info.live && " (حالت پیش‌نمایش: به‌روزرسانی فقط روی سرور واقعی فعال است.)"}
        </div>
      </div>

      {job && (
        <div className="glass p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold">
              {job.kind === "panel" ? "به‌روزرسانی پنل" : "به‌روزرسانی Xray"}:
              <span className="ltr mr-1" dir="ltr"> {job.fromVersion || "?"} → {job.toVersion || "?"}</span>
            </div>
            <span className={`badge ${job.status === "error" ? "badge-ok" : job.status === "done" ? "badge-ok" : "badge-mute"}`}>
              {job.status === "running" ? "در حال اجرا" : job.status === "restarting" ? "در انتظار ری‌استارت" : job.status === "done" ? "تمام شد" : "خطا"}
            </span>
          </div>
          <ol className="space-y-2">
            {job.steps.map((s: UpdateJobStep) => (
              <li key={s.key} className="flex items-start gap-2 text-sm">
                <span className={`inline-grid h-5 w-5 shrink-0 place-items-center rounded-full border text-xs ${s.status === "ok" ? "border-emerald-400/50 text-emerald-300" : s.status === "error" ? "border-rose-400/50 text-rose-300" : s.status === "running" ? "border-cyan-400/60 text-cyan-300" : "border-white/15 text-slate-500"}`}>
                  {s.status === "running" ? <Spinner size={13} /> : stepIcon[s.status]}
                </span>
                <div className="min-w-0 flex-1">
                  <div className={s.status === "pending" ? "text-slate-500" : "text-slate-200"}>{s.title}</div>
                  {s.detail && <div className="mt-0.5 whitespace-pre-line break-words text-xs text-slate-500">{s.detail}</div>}
                </div>
              </li>
            ))}
          </ol>
          {job.error && <div className="mt-3 whitespace-pre-line break-words rounded-lg bg-rose-500/10 p-3 text-xs text-rose-300">{job.error}</div>}
          {job.status === "restarting" && (
            <div className="mt-3 text-sm text-cyan-300">در حال ری‌استارت پنل... صفحه تا چند ثانیه ممکن است در دسترس نباشد.</div>
          )}
          {job.finishedAt && <div className="mt-2 text-xs text-slate-500">پایان: {timeAgo(job.finishedAt)}</div>}
        </div>
      )}
    </div>
  );
}
