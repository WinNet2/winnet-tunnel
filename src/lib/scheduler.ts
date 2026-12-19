import { pool } from "@/db";
import { addEvent, getSetting } from "./store";
import { getBackupCfg, getRetentionCfg, getSched, saveSched } from "./maintenance";
import { runBackup } from "./backup";
import { DEF_TIMEZONE, zoneParts, type Every, type TimezoneCfg } from "./maintenance-types";
import { sh } from "./system";

const g = globalThis as typeof globalThis & { __winnetSched?: { timer?: ReturnType<typeof setInterval>; busy: boolean } };
const S = (g.__winnetSched ??= { busy: false });

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export async function getTimezone(): Promise<TimezoneCfg> {
  return { ...DEF_TIMEZONE, ...(await getSetting<Partial<TimezoneCfg>>("timezone", {})) };
}

/**
 * آیا زمان‌بندی الان باید اجرا شود؟
 * ساعت و روز هفته بر اساس منطقه زمانی انتخاب‌شده محاسبه می‌شوند، نه ساعت سرور.
 * last = زمان آخرین اجرا (ms)
 */
export function isDue(c: { every: Every; hour: number; weekday: number }, last: number, now: Date, tz: string): boolean {
  const p = zoneParts(now, tz);
  if (c.every === "hourly") return now.getTime() - last >= 3_600_000;
  if (p.hour < c.hour) return false;
  if (c.every === "weekly" && p.weekday !== c.weekday) return false;
  if (!last) return true;
  return zoneParts(new Date(last), tz).dayKey !== p.dayKey;
}

export async function runLogCleanup(keepDays: number) {
  const days = String(Math.max(1, Math.min(365, Math.round(keepDays))));
  const ev = await pool.query("delete from wn_events where created_at < now() - ($1::int * interval '1 day')", [days]);
  const pr = await pool.query("delete from wn_probes where created_at < now() - ($1::int * interval '1 day')", [days]);
  const events = ev.rowCount ?? 0;
  const probes = pr.rowCount ?? 0;
  // Also remove temporary files the panel/installer create under /tmp.
  let files = 0;
  if (process.platform === "linux") {
    const f = await sh(`find /tmp -maxdepth 1 -type f -name 'winnet-*.log' -mtime +${days} -print -delete 2>/dev/null | wc -l`);
    files = Number(f.stdout.trim()) || 0;
  }
  await addEvent("info", "cleanup", `پاک‌سازی لاگ: ${events} رویداد، ${probes} پروب و ${files} فایل موقت قدیمی‌تر از ${days} روز حذف شد`);
  return { events, probes };
}

export async function tick() {
  if (S.busy) return;
  S.busy = true;
  try {
    const now = new Date();
    const { tz } = await getTimezone();
    const st = await getSched();

    const bk = await getBackupCfg();
    if (bk.enabled && isDue(bk, st.backup, now, tz)) {
      st.backup = now.getTime();
      await saveSched(st);
      await runBackup({ sendTelegram: bk.sendTelegram, keep: bk.keep, reason: "زمان‌بندی" }).catch((e) =>
        addEvent("error", "backup", "بکاپ ناموفق: " + errMsg(e)),
      );
    }

    const rt = await getRetentionCfg();
    if (rt.enabled && isDue(rt, st.cleanup, now, tz)) {
      st.cleanup = now.getTime();
      await saveSched(st);
      await runLogCleanup(rt.keepDays).catch((e) => addEvent("error", "cleanup", "پاک‌سازی ناموفق: " + errMsg(e)));
    }

    // traffic quota warnings (once per threshold) and periodic update check
    try {
      const { checkQuotas } = await import("./quota");
      await checkQuotas();
    } catch {
      /* next tick */
    }
    try {
      const { expirePending } = await import("./alerts");
      await expirePending();
    } catch {
      /* next tick */
    }
    try {
      const { updateCheckIfDue } = await import("./updater");
      await updateCheckIfDue();
    } catch {
      /* next tick */
    }
    try {
      const { flushTelegramDigest } = await import("./telegram");
      await flushTelegramDigest();
    } catch {
      /* next tick */
    }
  } catch {
    /* next tick */
  } finally {
    S.busy = false;
  }
}

export function startScheduler() {
  if (S.timer) return;
  S.timer = setInterval(() => void tick(), 60_000);
  setTimeout(() => void tick(), 15_000);
}
