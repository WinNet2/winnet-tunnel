"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteBackupAction,
  getMaintenanceAction,
  getRestoreJobAction,
  runBackupAction,
  runCleanupAction,
  saveBackupAction,
  saveRetentionAction,
  saveNotifAction,
  saveTelegramAction,
  startRestoreAction,
  testTelegramAction,
} from "@/app/maintenance-actions";
import type { RestoreJob } from "@/lib/backup";
import { Field, Icon, Spinner, Switch, fmtBytes, timeAgo, useUI } from "@/components/ui";
import {
  EVERY,
  EVERY_LABEL,
  LEVELS,
  LEVEL_LABEL,
  WEEKDAYS,
  type BackupCfg,
  type Every,
  type Level,
  type MaintData,
  type RetentionCfg,
} from "@/lib/maintenance-types";
import { NOTIF_HINT, NOTIF_KEYS, NOTIF_LABEL, type NotifPrefs } from "@/lib/notif-types";

const input =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none transition focus:border-cyan-400/50";

interface TgForm {
  enabled: boolean;
  token: string;
  chatId: string;
  proxy: string;
  levels: Level[];
}
type Sched = { every: Every; hour: number; weekday: number; keepDays?: number };

function Card({ title, icon, children, footer }: { title: string; icon: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="glass flex flex-col p-5">
      <div className="mb-4 flex items-center gap-2 font-bold">
        <Icon name={icon} size={18} className="text-cyan-300" /> {title}
      </div>
      <div className="grid flex-1 gap-4">{children}</div>
      {footer && <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] pt-4">{footer}</div>}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-slate-300">{label}</span>
      {children}
    </div>
  );
}

function ScheduleFields({ v, set, keepDays }: { v: Sched; set: (p: Partial<Sched>) => void; keepDays?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="تناوب">
        <select className={input} value={v.every} onChange={(e) => set({ every: e.target.value as Every })}>
          {EVERY.map((e) => (
            <option key={e} value={e}>{EVERY_LABEL[e]}</option>
          ))}
        </select>
      </Field>
      {v.every !== "hourly" && (
        <Field label="ساعت اجرا (به منطقه‌ی زمانی بالا)">
          <select className={input} value={v.hour} onChange={(e) => set({ hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, i) => (
              <option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>
            ))}
          </select>
        </Field>
      )}
      {v.every === "weekly" && (
        <Field label="روز هفته">
          <select className={input} value={v.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
            {WEEKDAYS.map((w, i) => (
              <option key={i} value={i}>{w}</option>
            ))}
          </select>
        </Field>
      )}
      {keepDays && (
        <Field label="نگه‌داری لاگ (روز اخیر)">
          <select className={input} value={v.keepDays ?? 7} onChange={(e) => set({ keepDays: Number(e.target.value) })}>
            {[1, 3, 7, 14, 30, 60, 90].map((n) => (
              <option key={n} value={n}>{n} روز</option>
            ))}
          </select>
        </Field>
      )}
    </div>
  );
}

export default function MaintenancePanel() {
  const { notify, toast, confirm } = useUI();
  const [d, setD] = useState<MaintData | null>(null);
  const [tg, setTg] = useState<TgForm | null>(null);
  const [bk, setBk] = useState<BackupCfg | null>(null);
  const [rt, setRt] = useState<RetentionCfg | null>(null);
  const [notif, setNotif] = useState<NotifPrefs | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoreJob, setRestoreJob] = useState<RestoreJob | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    const r = await getMaintenanceAction();
    if (!r.ok || !r.data) {
      toast("error", r.error || "دریافت تنظیمات ناموفق بود.");
      return;
    }
    setD(r.data);
    setTg({ enabled: r.data.tg.enabled, token: "", chatId: r.data.tg.chatId, proxy: r.data.tg.proxy, levels: r.data.tg.levels });
    setBk(r.data.backup);
    setRt(r.data.retention);
    setNotif(r.data.notif);
    const rj = await getRestoreJobAction();
    if (rj.ok && rj.data !== undefined) setRestoreJob(rj.data);
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    setBusy(key);
    try {
      const r = await fn();
      notify({ ok: r.ok, error: r.error }, okText);
      await load();
    } catch {
      toast("error", "خطای غیرمنتظره");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (restoreJob?.status !== "running") return;
    let stop = false;
    const tick = async () => {
      const r = await getRestoreJobAction();
      if (stop || !r.ok) return;
      setRestoreJob(r.data ?? null);
      if (r.data?.status === "done") {
        toast("ok", "بازگردانی انجام شد");
        setTimeout(() => window.location.reload(), 900);
      } else if (r.data?.status === "error") {
        toast("error", r.data.error ?? "بازگردانی ناموفق بود");
      }
    };
    const t = setInterval(() => void tick(), 1000);
    return () => { stop = true; clearInterval(t); };
  }, [restoreJob?.status, toast]);

  async function beginRestore(name: string, source: "server" | "upload" = "server") {
    setBusy("restore");
    try {
      const r = await startRestoreAction(name, source);
      if (!r.ok) { toast("error", r.error ?? "شروع بازگردانی ناموفق بود"); return; }
      const j = await getRestoreJobAction();
      if (j.ok) setRestoreJob(j.data ?? null);
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function restoreFromServer(name: string) {
    const ok = await confirm({
      title: "بازگردانی دیتابیس از این بکاپ؟",
      body: `همه‌ی داده‌های فعلی با محتوای ${name} جایگزین می‌شوند. قبل از بازگردانی یک بکاپ ایمنی ساخته می‌شود. ممکن است لازم باشد دوباره وارد شوید.`,
      okText: "بازگردانی",
      danger: true,
    });
    if (ok) await beginRestore(name, "server");
  }

  async function uploadFile(file: File) {
    if (!/\.(sql\.gz|gz)$/i.test(file.name)) return toast("error", "فایل باید .sql.gz باشد.");
    if (file.size > 200 * 1024 * 1024) return toast("error", "حجم فایل بیشتر از ۲۰۰ مگابایت است.");
    const ok = await confirm({
      title: "بارگذاری و بازگردانی این بکاپ؟",
      body: `فایل «${file.name}» بارگذاری می‌شود و سپس دیتابیس از آن بازگردانی می‌شود. قبل از بازگردانی بکاپ ایمنی ساخته می‌شود.`,
      okText: "بارگذاری و بازگردانی",
      danger: true,
    });
    if (!ok) return;
    setUploadPct(0);
    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/backup-upload");
      xhr.upload.onprogress = (e2) => {
        if (e2.lengthComputable) setUploadPct(Math.min(100, Math.round((e2.loaded / e2.total) * 100)));
      };
      xhr.onload = async () => {
        try {
          const j = JSON.parse(xhr.responseText) as { ok: boolean; name?: string; error?: string };
          if (j.ok && j.name) {
            setUploadPct(100);
            await beginRestore(j.name, "upload");
          } else {
            toast("error", j.error ?? "بارگذاری ناموفق بود");
          }
        } catch {
          toast("error", "پاسخ سرور نامعتبر بود.");
        }
        setUploadPct(null);
        resolve();
      };
      xhr.onerror = () => {
        toast("error", "بارگذاری فایل ناموفق بود.");
        setUploadPct(null);
        resolve();
      };
      const fd = new FormData();
      fd.append("file", file);
      xhr.send(fd);
    });
  }

  if (!d || !tg || !bk || !rt || !notif) return <div className="skeleton h-64" />;

  const toggleLevel = (l: Level) =>
    setTg({ ...tg, levels: tg.levels.includes(l) ? tg.levels.filter((x) => x !== l) : [...tg.levels, l] });

  const restoreRunning = restoreJob?.status === "running";
  const stepDone = restoreJob ? restoreJob.steps.filter((s) => s.status === "ok").length : 0;
  const stepRunning = !!restoreJob?.steps.some((s) => s.status === "running");
  const restorePct = !restoreJob ? 0 : restoreJob.status === "done" ? 100 : Math.round(((stepDone + (stepRunning ? 0.35 : 0)) / Math.max(1, restoreJob.steps.length)) * 100);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card
        title="بات تلگرام"
        icon="bolt"
        footer={
          <>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("test", testTelegramAction, "پیام آزمایشی ارسال شد")}>
              {busy === "test" ? <Spinner size={14} /> : <Icon name="check" size={15} />} ارسال تست
            </button>
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("tg", () => saveTelegramAction(tg), "تلگرام ذخیره شد")}>
              {busy === "tg" && <Spinner size={14} />} ذخیره
            </button>
          </>
        }
      >
        <Row label="ارسال نوتیفیکیشن‌ها به تلگرام">
          <Switch checked={tg.enabled} onChange={(v) => setTg({ ...tg, enabled: v })} label="فعال‌سازی تلگرام" />
        </Row>
        <Field label="توکن ربات" hint={d.tg.hasToken ? "توکن ذخیره شده است و نمایش داده نمی‌شود. برای تغییر، مقدار جدید وارد کنید." : "توکن را از BotFather بگیرید."}>
          <input
            className={`${input} ltr`}
            dir="ltr"
            type="password"
            autoComplete="off"
            placeholder={d.tg.hasToken ? "•••••••• (ذخیره شده)" : "123456:ABC..."}
            value={tg.token}
            onChange={(e) => setTg({ ...tg, token: e.target.value })}
          />
        </Field>
        <Field label="Chat ID" hint="شناسه‌ی چت یا کانال مقصد؛ مثلاً -1001234567890 یا @channel">
          <input className={`${input} ltr`} dir="ltr" value={tg.chatId} onChange={(e) => setTg({ ...tg, chatId: e.target.value })} />
        </Field>
        <Field label="پروکسی (اختیاری)" hint="اگر سرور به تلگرام دسترسی مستقیم ندارد. مثال: socks5://127.0.0.1:1080 یا http://127.0.0.1:8080">
          <input className={`${input} ltr`} dir="ltr" placeholder="socks5://127.0.0.1:1080" value={tg.proxy} onChange={(e) => setTg({ ...tg, proxy: e.target.value })} />
        </Field>
        <div>
          <div className="mb-2 text-sm text-slate-300">این سطح‌ها به تلگرام ارسال شوند</div>
          <div className="flex flex-wrap gap-2">
            {LEVELS.map((l) => {
              const on = tg.levels.includes(l);
              return (
                <button key={l} type="button" onClick={() => toggleLevel(l)} className={`badge ${on ? "badge-ok" : "badge-mute"}`}>
                  {LEVEL_LABEL[l]}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <Card
        title="نوع اعلان‌ها (پنل و تلگرام)"
        icon="shield"
        footer={
          <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("notif", () => saveNotifAction(notif), "اعلان‌ها ذخیره شد")}>
            {busy === "notif" && <Spinner size={14} />} ذخیره اعلان‌ها
          </button>
        }
      >
        <p className="text-xs leading-6 text-slate-500">برای هر نوع اعلان مشخص کنید در پنل (Toast/پیشنهاد) نمایش داده شود یا به تلگرام برسد.</p>
        <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.06]">
          {NOTIF_KEYS.map((k) => (
            <div key={k} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-sm text-slate-200">{NOTIF_LABEL[k]}</div>
                <div className="text-xs text-slate-500">{NOTIF_HINT[k]}</div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setNotif({ ...notif, panel: { ...notif.panel, [k]: !notif.panel[k] } })} className={`badge ${notif.panel[k] ? "badge-ok" : "badge-mute"}`}>
                  پنل
                </button>
                <button type="button" onClick={() => setNotif({ ...notif, telegram: { ...notif.telegram, [k]: !notif.telegram[k] } })} className={`badge ${notif.telegram[k] ? "badge-ok" : "badge-mute"}`}>
                  تلگرام
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title="بکاپ دیتابیس"
        icon="nodes"
        footer={
          <>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("bkrun", runBackupAction, "بکاپ ساخته شد")}>
              {busy === "bkrun" ? <Spinner size={14} /> : <Icon name="bolt" size={15} />} بکاپ همین حالا
            </button>
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("bk", () => saveBackupAction(bk), "بکاپ ذخیره شد")}>
              {busy === "bk" && <Spinner size={14} />} ذخیره
            </button>
          </>
        }
      >
        <Row label="بکاپ خودکار">
          <Switch checked={bk.enabled} onChange={(v) => setBk({ ...bk, enabled: v })} label="بکاپ خودکار" />
        </Row>
        <ScheduleFields v={bk} set={(p) => setBk({ ...bk, ...p })} />
        <Row label="ارسال فایل به تلگرام">
          <Switch checked={bk.sendTelegram} onChange={(v) => setBk({ ...bk, sendTelegram: v })} label="ارسال به تلگرام" />
        </Row>
        <Field label="تعداد نسخه نگه‌داری‌شده روی سرور" hint="نسخه‌های قدیمی‌تر خودکار حذف می‌شوند.">
          <input className={input} type="number" min={1} max={60} value={bk.keep} onChange={(e) => setBk({ ...bk, keep: Number(e.target.value) })} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" disabled={!!busy || restoreRunning || uploadPct !== null} onClick={() => fileRef.current?.click()}>
            <Icon name="plus" size={14} /> بارگذاری فایل بکاپ (از تلگرام)
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".gz,application/gzip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.currentTarget.value = "";
              if (f) void uploadFile(f);
            }}
          />
          <span className="text-xs text-slate-500">فایل .sql.gz را از تلگرام ذخیره و اینجا بارگذاری کنید.</span>
        </div>
        {uploadPct !== null && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-slate-400"><span>بارگذاری فایل...</span><span>{uploadPct}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-cyan-400 transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
          </div>
        )}
        {restoreJob && (
          <div className="glass-flat p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate font-semibold">بازگردانی: {restoreJob.name}</span>
              <span className="tabular-nums text-slate-400">{restorePct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div className={`h-full transition-all ${restoreJob.status === "error" ? "bg-rose-400" : "bg-emerald-400"}`} style={{ width: `${restorePct}%` }} />
            </div>
            <ul className="mt-2 space-y-1 text-xs">
              {restoreJob.steps.map((s) => (
                <li key={s.key} className={s.status === "pending" ? "text-slate-500" : s.status === "error" ? "text-rose-300" : "text-slate-300"}>
                  {s.status === "ok" ? "✓" : s.status === "error" ? "✕" : s.status === "running" ? "…" : "○"} {s.title}
                  {s.detail ? ` — ${s.detail}` : ""}
                </li>
              ))}
            </ul>
            {restoreJob.status === "error" && <div className="mt-2 break-words text-xs text-rose-300">{restoreJob.error}</div>}
            {restoreJob.status === "done" && <div className="mt-2 text-xs text-emerald-300">بازگردانی با موفقیت انجام شد.</div>}
          </div>
        )}
        <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
          {d.backups.length === 0 && <div className="p-3 text-center text-xs text-slate-500">نسخه‌ای وجود ندارد.</div>}
          {d.backups.map((b) => (
            <div key={b.name} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
              <span className="ltr min-w-0 truncate" dir="ltr">{b.name}</span>
              <span className="shrink-0 text-slate-500">{fmtBytes(b.size)} · {timeAgo(b.at)}</span>
              <button
                className="btn btn-sm btn-ghost shrink-0"
                disabled={!!busy || restoreRunning}
                title="بازگردانی از این بکاپ"
                onClick={() => void restoreFromServer(b.name)}
              >
                {busy === "restore" ? <Spinner size={13} /> : <Icon name="refresh" size={14} />} بازگردانی
              </button>
              <button
                className="btn btn-sm btn-ghost shrink-0"
                onClick={async () => {
                  if (!(await confirm({ title: "حذف این بکاپ؟", body: b.name, okText: "حذف", danger: true }))) return;
                  run("del", () => deleteBackupAction(b.name), "حذف شد");
                }}
              >
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title="زمان‌بندی حذف لاگ"
        icon="trash"
        footer={
          <>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("clean", runCleanupAction, "پاک‌سازی انجام شد")}>
              {busy === "clean" ? <Spinner size={14} /> : <Icon name="trash" size={15} />} پاک‌سازی همین حالا
            </button>
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("rt", () => saveRetentionAction(rt), "زمان‌بندی ذخیره شد")}>
              {busy === "rt" && <Spinner size={14} />} ذخیره
            </button>
          </>
        }
      >
        <Row label="پاک‌سازی خودکار لاگ">
          <Switch checked={rt.enabled} onChange={(v) => setRt({ ...rt, enabled: v })} label="پاک‌سازی خودکار" />
        </Row>
        <ScheduleFields v={rt} set={(p) => setRt({ ...rt, ...p })} keepDays />
        <div className="text-xs leading-6 text-slate-500">
          رویدادها و پروب‌های قدیمی‌تر از مدت انتخابی حذف می‌شوند. آخرین اجرا: {d.sched.cleanup ? timeAgo(d.sched.cleanup) : "هنوز اجرا نشده"}
        </div>
      </Card>
    </div>
  );
}
