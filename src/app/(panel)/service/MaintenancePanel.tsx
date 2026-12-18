"use client";

import { useCallback, useEffect, useState } from "react";
import {
  deleteBackupAction,
  getMaintenanceAction,
  restoreBackupAction,
  runBackupAction,
  runCleanupAction,
  saveBackupAction,
  saveRetentionAction,
  saveTelegramAction,
  testTelegramAction,
} from "@/app/maintenance-actions";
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
  const [busy, setBusy] = useState<string | null>(null);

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

  if (!d || !tg || !bk || !rt) return <div className="skeleton h-64" />;

  const toggleLevel = (l: Level) =>
    setTg({ ...tg, levels: tg.levels.includes(l) ? tg.levels.filter((x) => x !== l) : [...tg.levels, l] });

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
        <div className="text-xs text-slate-500">
          آخرین بکاپ خودکار: {d.sched.backup ? timeAgo(d.sched.backup) : "هنوز اجرا نشده"}
        </div>
        <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
          {d.backups.length === 0 && <div className="p-3 text-center text-xs text-slate-500">نسخه‌ای وجود ندارد.</div>}
          {d.backups.map((b) => (
            <div key={b.name} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
              <span className="ltr min-w-0 truncate" dir="ltr">{b.name}</span>
              <span className="shrink-0 text-slate-500">{fmtBytes(b.size)} · {timeAgo(b.at)}</span>
              <button
                className="btn btn-sm btn-ghost shrink-0"
                disabled={!!busy}
                title="بازگردانی از این بکاپ"
                onClick={async () => {
                  const ok = await confirm({
                    title: "بازگردانی دیتابیس از این بکاپ؟",
                    body: `همه‌ی داده‌های فعلی با محتوای ${b.name} جایگزین می‌شوند. قبل از بازگردانی یک بکاپ ایمنی ساخته می‌شود. ممکن است لازم باشد دوباره وارد شوید.`,
                    okText: "بازگردانی",
                    danger: true,
                  });
                  if (!ok) return;
                  setBusy("restore");
                  try {
                    const r = await restoreBackupAction(b.name);
                    notify({ ok: r.ok, error: r.error }, "بازگردانی انجام شد");
                    if (r.ok) setTimeout(() => window.location.reload(), 800);
                  } catch {
                    toast("error", "خطای غیرمنتظره");
                  } finally {
                    setBusy(null);
                  }
                }}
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
