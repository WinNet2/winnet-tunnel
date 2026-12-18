export type Level = "info" | "warn" | "error" | "ok";
import type { NotifPrefs } from "./notif-types";
export const LEVELS: Level[] = ["ok", "warn", "error", "info"];
export const LEVEL_LABEL: Record<Level, string> = { ok: "موفق", warn: "هشدار", error: "خطا", info: "اطلاعات" };

export type Every = "hourly" | "daily" | "weekly";
export const EVERY: Every[] = ["hourly", "daily", "weekly"];
export const EVERY_LABEL: Record<Every, string> = { hourly: "ساعتی", daily: "روزانه", weekly: "هفتگی" };

/** index = weekday از Intl (0 = یکشنبه) */
export const WEEKDAYS = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"];

export interface TgSettings {
  enabled: boolean;
  tokenEnc: string;
  chatId: string;
  proxy: string;
  levels: Level[];
}

export interface BackupCfg {
  enabled: boolean;
  every: Every;
  hour: number;
  weekday: number;
  keep: number;
  sendTelegram: boolean;
}

export interface RetentionCfg {
  enabled: boolean;
  every: Every;
  hour: number;
  weekday: number;
  keepDays: number;
}

export interface SchedState {
  backup: number;
  cleanup: number;
}

export interface BackupFile {
  name: string;
  size: number;
  at: number;
}

export interface TgPublic {
  enabled: boolean;
  hasToken: boolean;
  chatId: string;
  proxy: string;
  levels: Level[];
}

export interface TimezoneCfg {
  tz: string;
}

export interface MaintData {
  tg: TgPublic;
  backup: BackupCfg;
  retention: RetentionCfg;
  backups: BackupFile[];
  sched: SchedState;
  timezone: TimezoneCfg;
  notif: NotifPrefs;
}

export const DEF_TG: TgSettings = { enabled: false, tokenEnc: "", chatId: "", proxy: "", levels: ["ok", "warn", "error"] };
export const DEF_BACKUP: BackupCfg = { enabled: false, every: "daily", hour: 3, weekday: 1, keep: 7, sendTelegram: true };
export const DEF_RETENTION: RetentionCfg = { enabled: true, every: "daily", hour: 4, weekday: 1, keepDays: 7 };
export const DEF_TIMEZONE: TimezoneCfg = { tz: "Asia/Tehran" };

/** منطقه‌های پیشنهادی. «سفارشی» یعنی کاربر هر نام IANA را وارد کند. */
export const TZ_PRESETS = [
  { value: "Asia/Tehran", label: "ایران (Asia/Tehran)" },
  { value: "UTC", label: "جهانی (UTC)" },
];

export const clampInt = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

const WEEKDAY_IDX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** ساعت، روز هفته و کلید روز را در منطقه‌ی زمانی داده‌شده برمی‌گرداند. */
export function zoneParts(date: Date, tz: string): { hour: number; weekday: number; dayKey: string } {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  const hour = Number(o.hour) % 24;
  return {
    hour,
    weekday: WEEKDAY_IDX[o.weekday] ?? 0,
    dayKey: `${o.year}-${o.month}-${o.day}`,
  };
}

/** بررسی اینکه آیا نام منطقه‌ی زمانی معتبر است. */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
