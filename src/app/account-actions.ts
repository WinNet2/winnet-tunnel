"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { admins } from "@/db/schema";
import {
  assertAdmin,
  hashPassword,
  listSessions,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSession,
  verifyPassword,
  type SessionInfo,
} from "@/lib/auth";
import { addEvent, ensureSchema } from "@/lib/store";
import { newTotpSecret, otpauthUrl, verifyTotp } from "@/lib/totp";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T };
const fail = (error: string): Res<never> => ({ ok: false, error });

export interface AdminItem {
  id: number;
  username: string;
  totpEnabled: boolean;
  createdAt: string;
  self: boolean;
}

export interface AccountSecurityData {
  admins: AdminItem[];
  sessions: SessionInfo[];
  totpEnabled: boolean;
  selfId: number;
}

export async function getAccountSecurityAction(): Promise<Res<AccountSecurityData>> {
  const me = await assertAdmin();
  await ensureSchema();
  const rows = await db.select().from(admins).orderBy(admins.id);
  const sessions = await listSessions(me.id, me.sid);
  const self = rows.find((r) => r.id === me.id);
  return {
    ok: true,
    data: {
      admins: rows.map((r) => ({
        id: r.id,
        username: r.username,
        totpEnabled: !!r.totpEnabled,
        createdAt: r.createdAt.toISOString(),
        self: r.id === me.id,
      })),
      sessions,
      totpEnabled: !!self?.totpEnabled,
      selfId: me.id,
    },
  };
}

// ───────────── Two-factor authentication (TOTP) ─────────────

export async function beginTotpSetupAction(): Promise<Res<{ secret: string; url: string }>> {
  const me = await assertAdmin();
  const rows = await db.select().from(admins).where(eq(admins.id, me.id)).limit(1);
  if (!rows[0]) return fail("مدیر پیدا نشد.");
  if (rows[0].totpEnabled) return fail("ورود دو مرحله‌ای از قبل فعال است.");
  const secret = newTotpSecret();
  await db.update(admins).set({ totpSecret: secret }).where(eq(admins.id, me.id));
  return { ok: true, data: { secret, url: otpauthUrl(secret, me.username) } };
}

export async function confirmTotpSetupAction(code: string): Promise<Res> {
  const me = await assertAdmin();
  const rows = await db.select().from(admins).where(eq(admins.id, me.id)).limit(1);
  if (!rows[0]) return fail("مدیر پیدا نشد.");
  if (rows[0].totpEnabled) return fail("ورود دو مرحله‌ای از قبل فعال است.");
  if (!rows[0].totpSecret) return fail("ابتدا فرایند فعال‌سازی را شروع کنید.");
  if (!verifyTotp(rows[0].totpSecret, String(code ?? ""))) return fail("کد تأیید نامعتبر است. ساعت سرور را بررسی کنید.");
  await db.update(admins).set({ totpEnabled: true }).where(eq(admins.id, me.id));
  await addEvent("info", "auth", `ورود دو مرحله‌ای برای مدیر «${me.username}» فعال شد`);
  return { ok: true };
}

export async function disableTotpAction(password: string): Promise<Res> {
  const me = await assertAdmin();
  const rows = await db.select().from(admins).where(eq(admins.id, me.id)).limit(1);
  if (!rows[0] || !verifyPassword(String(password ?? ""), rows[0].passwordHash)) return fail("رمز عبور اشتباه است.");
  await db.update(admins).set({ totpEnabled: false, totpSecret: "" }).where(eq(admins.id, me.id));
  await addEvent("warn", "auth", `ورود دو مرحله‌ای برای مدیر «${me.username}» غیرفعال شد`);
  return { ok: true };
}

// ───────────── Sessions ─────────────

export async function revokeSessionAction(sid: string): Promise<Res> {
  const me = await assertAdmin();
  if (sid === me.sid) return fail("برای خروج از نشست فعلی از دکمه‌ی خروج استفاده کنید.");
  const ok = await revokeSession(me.id, String(sid));
  if (!ok) return fail("نشست پیدا نشد.");
  await addEvent("info", "auth", "یک نشست (دستگاه) دیگر بسته شد");
  return { ok: true };
}

export async function revokeOtherSessionsAction(): Promise<Res<{ revoked: number }>> {
  const me = await assertAdmin();
  const n = await revokeOtherSessions(me.id, me.sid);
  await addEvent("info", "auth", `${n} نشست دیگر بسته شد`);
  return { ok: true, data: { revoked: n } };
}

// ───────────── Admins ─────────────

export async function createAdminAction(username: string, password: string): Promise<Res> {
  await assertAdmin();
  await ensureSchema();
  const u = String(username ?? "").trim();
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(u)) return fail("نام کاربری باید ۳ تا ۳۲ حرف انگلیسی/عدد باشد.");
  if (String(password ?? "").length < 8) return fail("رمز عبور حداقل ۸ کاراکتر باشد.");
  const exists = await db.select({ id: admins.id }).from(admins).where(eq(admins.username, u)).limit(1);
  if (exists.length) return fail("این نام کاربری قبلاً وجود دارد.");
  await db.insert(admins).values({ username: u, passwordHash: hashPassword(String(password)) });
  await addEvent("info", "auth", `مدیر جدید «${u}» ساخته شد`);
  return { ok: true };
}

export async function deleteAdminAction(id: number): Promise<Res> {
  const me = await assertAdmin();
  const target = await db.select().from(admins).where(eq(admins.id, Number(id))).limit(1);
  if (!target[0]) return fail("مدیر پیدا نشد.");
  if (target[0].id === me.id) return fail("نمی‌توانید حساب خودتان را حذف کنید.");
  const all = await db.select({ id: admins.id }).from(admins);
  if (all.length <= 1) return fail("حداقل یک مدیر باید باقی بماند.");
  await revokeAllSessions(target[0].id);
  await db.delete(admins).where(eq(admins.id, target[0].id));
  await addEvent("warn", "auth", `مدیر «${target[0].username}» حذف شد`);
  return { ok: true };
}
