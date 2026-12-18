"use server";

import { assertAdmin } from "@/lib/auth";
import { encryptSecret } from "@/lib/secrets";
import { deleteBackup, listBackups, restoreBackupFile, runBackup } from "@/lib/backup";
import { getBackupCfg, getRetentionCfg, getSched, getTg, saveBackupCfg, saveRetentionCfg, saveTg } from "@/lib/maintenance";
import { sendTest } from "@/lib/telegram";
import { getTimezone, runLogCleanup } from "@/lib/scheduler";
import { addEvent, setSetting } from "@/lib/store";
import {
  EVERY,
  LEVELS,
  clampInt,
  isValidTimeZone,
  type BackupCfg,
  type Every,
  type Level,
  type MaintData,
  type RetentionCfg,
  type TimezoneCfg,
} from "@/lib/maintenance-types";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T };
const fail = (error: string): Res<never> => ({ ok: false, error });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export async function getMaintenanceAction(): Promise<Res<MaintData>> {
  await assertAdmin();
  const [tg, backup, retention, sched, timezone] = await Promise.all([
    getTg(),
    getBackupCfg(),
    getRetentionCfg(),
    getSched(),
    getTimezone(),
  ]);
  return {
    ok: true,
    data: {
      tg: { enabled: tg.enabled, hasToken: !!tg.tokenEnc, chatId: tg.chatId, proxy: tg.proxy, levels: tg.levels },
      backup,
      retention,
      backups: listBackups(),
      sched,
      timezone,
    },
  };
}

export async function saveTimezoneAction(tz: string): Promise<Res> {
  await assertAdmin();
  const v = String(tz ?? "").trim();
  if (!v || !isValidTimeZone(v)) return fail("منطقه‌ی زمانی نامعتبر است. مثال: Asia/Tehran یا UTC یا Europe/Berlin");
  const cfg: TimezoneCfg = { tz: v };
  await setSetting("timezone", cfg);
  await addEvent("info", "system", `منطقه‌ی زمانی زمان‌بندی روی «${v}» تنظیم شد`);
  return { ok: true };
}

export async function saveTelegramAction(input: {
  enabled: boolean;
  token: string;
  chatId: string;
  proxy: string;
  levels: Level[];
}): Promise<Res> {
  await assertAdmin();
  const cur = await getTg();

  let tokenEnc = cur.tokenEnc;
  const token = String(input.token ?? "").trim();
  if (token) {
    if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(token)) return fail("فرمت توکن ربات معتبر نیست.");
    tokenEnc = encryptSecret(token);
  }

  const chatId = String(input.chatId ?? "").trim();
  if (chatId && !/^(-?\d{3,20}|@[A-Za-z0-9_]{4,})$/.test(chatId)) return fail("Chat ID معتبر نیست.");

  const proxy = String(input.proxy ?? "").trim();
  if (proxy && !/^(socks5h?|socks4a?|https?):\/\/[^\s]+$/i.test(proxy))
    return fail("فرمت پروکسی معتبر نیست. مثال: socks5://127.0.0.1:1080");

  const levels = LEVELS.filter((l) => (input.levels ?? []).includes(l));
  if (input.enabled && (!tokenEnc || !chatId)) return fail("برای فعال‌سازی بات، توکن و Chat ID لازم است.");

  await saveTg({ enabled: !!input.enabled, tokenEnc, chatId, proxy, levels });
  await addEvent("info", "telegram", input.enabled ? "بات تلگرام فعال شد" : "بات تلگرام غیرفعال شد");
  return { ok: true };
}

export async function testTelegramAction(): Promise<Res> {
  await assertAdmin();
  const r = await sendTest();
  return r.ok ? { ok: true } : fail("ارسال ناموفق: " + r.desc);
}

export async function saveBackupAction(input: BackupCfg): Promise<Res> {
  await assertAdmin();
  const cfg: BackupCfg = {
    enabled: !!input.enabled,
    every: (EVERY as string[]).includes(input.every) ? (input.every as Every) : "daily",
    hour: clampInt(input.hour, 0, 23, 3),
    weekday: clampInt(input.weekday, 0, 6, 1),
    keep: clampInt(input.keep, 1, 60, 7),
    sendTelegram: !!input.sendTelegram,
  };
  await saveBackupCfg(cfg);
  await addEvent("info", "backup", cfg.enabled ? `بکاپ ${cfg.every} فعال شد` : "بکاپ خودکار غیرفعال شد");
  return { ok: true };
}

export async function runBackupAction(): Promise<Res> {
  await assertAdmin();
  const cfg = await getBackupCfg();
  try {
    await runBackup({ sendTelegram: cfg.sendTelegram, keep: cfg.keep, reason: "دستی" });
    return { ok: true };
  } catch (e) {
    await addEvent("error", "backup", "بکاپ ناموفق: " + errMsg(e));
    return fail("بکاپ ناموفق: " + errMsg(e));
  }
}

export async function deleteBackupAction(name: string): Promise<Res> {
  await assertAdmin();
  try {
    deleteBackup(String(name));
    return { ok: true };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** Restore the database from one of the stored backups (a safety backup is taken first). */
export async function restoreBackupAction(name: string): Promise<Res> {
  await assertAdmin();
  if (!/^winnet-db-[0-9T-]+\.sql\.gz$/.test(String(name))) return fail("نام فایل بکاپ نامعتبر است.");
  try {
    const r = await restoreBackupFile(String(name));
    await addEvent("warn", "backup", `دیتابیس از بکاپ «${name}» بازگردانی شد (بکاپ ایمنی: ${r.safety})`);
    try {
      const { applyConfig } = await import("@/lib/apply");
      await applyConfig();
    } catch {
      /* config apply failure is reported by logs / next apply */
    }
    return { ok: true };
  } catch (e) {
    await addEvent("error", "backup", "بازگردانی بکاپ ناموفق: " + errMsg(e));
    return fail("بازگردانی ناموفق: " + errMsg(e));
  }
}

export async function saveRetentionAction(input: RetentionCfg): Promise<Res> {
  await assertAdmin();
  const cfg: RetentionCfg = {
    enabled: !!input.enabled,
    every: (EVERY as string[]).includes(input.every) ? (input.every as Every) : "daily",
    hour: clampInt(input.hour, 0, 23, 4),
    weekday: clampInt(input.weekday, 0, 6, 1),
    keepDays: clampInt(input.keepDays, 1, 365, 7),
  };
  await saveRetentionCfg(cfg);
  await addEvent("info", "cleanup", cfg.enabled ? `پاک‌سازی لاگ ${cfg.every} فعال شد؛ نگه‌داری ${cfg.keepDays} روز` : "پاک‌سازی خودکار لاگ غیرفعال شد");
  return { ok: true };
}

export async function runCleanupAction(): Promise<Res> {
  await assertAdmin();
  const cfg = await getRetentionCfg();
  try {
    await runLogCleanup(cfg.keepDays);
    return { ok: true };
  } catch (e) {
    return fail("پاک‌سازی ناموفق: " + errMsg(e));
  }
}
