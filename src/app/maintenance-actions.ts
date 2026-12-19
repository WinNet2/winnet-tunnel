"use server";

import { assertAdmin } from "@/lib/auth";
import { encryptSecret } from "@/lib/secrets";
import { deleteBackup, getRestoreJob, isBackupFileName, listBackups, runBackup, startRestoreJob, type RestoreJob } from "@/lib/backup";
import { getBackupCfg, getRetentionCfg, getSched, getTg, saveBackupCfg, saveRetentionCfg, saveTg } from "@/lib/maintenance";
import { resolvePrivateAdminChat, sendCategoryTest, sendTest } from "@/lib/telegram";
import { getNotif, getNotifPolicy, saveNotif, saveNotifPolicy } from "@/lib/notif";
import { NOTIF_TG_KEYS, type NotifPolicy, type NotifPrefs, type NotifTgKey } from "@/lib/notif-types";
import { getTimezone, runLogCleanup } from "@/lib/scheduler";
import { addEvent, setSetting } from "@/lib/store";
import {
  EVERY,
  clampInt,
  isValidTimeZone,
  type BackupCfg,
  type Every,
  type MaintData,
  type RetentionCfg,
  type TimezoneCfg,
} from "@/lib/maintenance-types";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T };
const fail = (error: string): Res<never> => ({ ok: false, error });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export async function getMaintenanceAction(): Promise<Res<MaintData>> {
  await assertAdmin();
  const [tg, backup, retention, sched, timezone, notif, notifPolicy] = await Promise.all([
    getTg(),
    getBackupCfg(),
    getRetentionCfg(),
    getSched(),
    getTimezone(),
    getNotif(),
    getNotifPolicy(),
  ]);
  return {
    ok: true,
    data: {
      tg: { enabled: tg.enabled, hasToken: !!tg.tokenEnc, chatId: tg.chatId, proxy: tg.proxy },
      backup,
      retention,
      backups: listBackups(),
      sched,
      timezone,
      notif,
      notifPolicy,
    },
  };
}

export async function saveNotifAction(input: NotifPrefs): Promise<Res> {
  await assertAdmin();
  await saveNotif(input);
  await addEvent("info", "system", "تنظیمات نوع اعلان‌ها ذخیره شد");
  return { ok: true };
}

export async function saveNotifPolicyAction(input: NotifPolicy): Promise<Res> {
  await assertAdmin();
  await saveNotifPolicy(input);
  await addEvent("info", "system", "تنظیمات سکوت شبانه تلگرام ذخیره شد");
  return { ok: true };
}

export async function testNotifCategoryAction(category: NotifTgKey): Promise<Res> {
  await assertAdmin();
  if (!(NOTIF_TG_KEYS as readonly string[]).includes(category)) return fail("دسته‌ی اعلان معتبر نیست.");
  const r = await sendCategoryTest(category);
  return r.ok ? { ok: true } : fail(r.desc || "ارسال پیام آزمایشی ناموفق بود.");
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
}): Promise<Res> {
  await assertAdmin();
  const cur = await getTg();

  let tokenEnc = cur.tokenEnc;
  const token = String(input.token ?? "").trim();
  if (token) {
    if (!/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(token)) return fail("فرمت توکن ربات معتبر نیست.");
    tokenEnc = encryptSecret(token);
  }

  const proxy = String(input.proxy ?? "").trim();
  if (proxy && !/^(socks5h?|socks4a?|https?):\/\/[^\s]+$/i.test(proxy))
    return fail("فرمت پروکسی معتبر نیست. مثال: socks5://127.0.0.1:1080");

  let chatId = String(input.chatId ?? "").trim();
  if (chatId) {
    const numeric = /^[1-9]\d{2,19}$/.test(chatId);
    const username = /^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(chatId);
    if (!numeric && !username)
      return fail("فقط آیدی عددی ادمین (مثل 123456789) یا نام کاربری با @ (مثل @myuser) مجاز است؛ گروه، کانال و آیدی منفی قبول نمی‌شود.");
    if (!tokenEnc) return fail("برای بررسی آیدی ادمین، ابتدا توکن ربات را وارد کنید.");
    // از خود تلگرام getChat می‌گیریم تا مطمئن شویم چت خصوصی همان ادمین است، نه گروه/کانال.
    const verified = await resolvePrivateAdminChat(chatId, { tokenEnc, proxy });
    if (!verified.ok) return fail("تأیید آیدی ادمین ناموفق بود: " + verified.desc);
    chatId = verified.chatId ?? chatId;
  }
  if (input.enabled && (!tokenEnc || !chatId)) return fail("برای فعال‌سازی بات، توکن و آیدی عددی ادمین لازم است.");

  await saveTg({ enabled: !!input.enabled, tokenEnc, chatId, proxy });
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

/** Start a background restore job (progress is read via getRestoreJobAction). */
export async function startRestoreAction(name: string, source: "server" | "upload" = "server"): Promise<Res> {
  const me = await assertAdmin();
  if (!isBackupFileName(String(name))) return fail("نام فایل بکاپ نامعتبر است.");
  const r = await startRestoreJob(String(name), { id: me.id, username: me.username, sid: me.sid }, source);
  return { ok: r.ok, error: r.error };
}

export async function getRestoreJobAction(): Promise<Res<RestoreJob | null>> {
  await assertAdmin();
  return { ok: true, data: getRestoreJob() };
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
