import { createHmac, randomBytes, scryptSync, timingSafeEqual, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, desc, eq, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import { admins, sessions } from "@/db/schema";
import { ensureSchema, getSetting, setSetting } from "./store";

const COOKIE = "wn_session";
const TTL = 60 * 60 * 24 * 7;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  const h = scryptSync(pw, salt, 64).toString("hex");
  return `scrypt$${salt}$${h}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, salt, h] = stored.split("$");
  if (alg !== "scrypt" || !salt || !h) return false;
  const a = Buffer.from(h, "hex");
  const b = scryptSync(pw, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function secret(): Promise<string> {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  let s = await getSetting<string>("session_secret", "");
  if (!s) {
    s = randomBytes(32).toString("hex");
    await setSetting("session_secret", s);
  }
  return s;
}

const sign = (data: string, key: string) => createHmac("sha256", key).update(data).digest("base64url");

export async function hasAdmin(): Promise<boolean> {
  await ensureSchema();
  const r = await db.select({ id: admins.id }).from(admins).limit(1);
  return r.length > 0;
}

export interface AdminSession {
  id: number;
  username: string;
  /** Current session row id (validated against wn_sessions). */
  sid: string;
}

export interface SessionInfo {
  id: string;
  ip: string;
  ua: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export async function createSession(adminId: number, username: string) {
  const exp = Math.floor(Date.now() / 1000) + TTL;
  const sid = randomUUID();
  const h = await headers();
  const ip = (await clientIp()).slice(0, 64);
  const ua = (h.get("user-agent") ?? "").slice(0, 300);
  await ensureSchema();
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({ id: sid, adminId, ip, userAgent: ua, expiresAt: new Date(exp * 1000) });
  const payload = Buffer.from(JSON.stringify({ id: adminId, u: username, exp, sid })).toString("base64url");
  const token = `${payload}.${sign(payload, await secret())}`;
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "1",
    path: "/",
    maxAge: TTL,
  });
  return sid;
}

async function sessionIdFromCookie(): Promise<string | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [payload] = token.split(".");
  if (!payload) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sid?: unknown };
    return typeof j.sid === "string" && j.sid ? j.sid : null;
  } catch {
    return null;
  }
}

export async function destroySession() {
  const sid = await sessionIdFromCookie();
  if (sid) await db.delete(sessions).where(eq(sessions.id, sid)).catch(() => {});
  (await cookies()).delete(COOKIE);
}

export async function currentAdmin(): Promise<AdminSession | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expect = sign(payload, await secret());
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { id: number; u: string; exp: number; sid?: string };
    if (j.exp < Date.now() / 1000) return null;
    if (typeof j.sid !== "string" || !j.sid) return null;
    const sr = await db.select().from(sessions).where(eq(sessions.id, j.sid)).limit(1);
    const s = sr[0];
    if (!s || s.adminId !== j.id) return null;
    if (s.expiresAt.getTime() <= Date.now()) {
      await db.delete(sessions).where(eq(sessions.id, s.id)).catch(() => {});
      return null;
    }
    const r = await db.select().from(admins).where(eq(admins.id, j.id)).limit(1);
    if (!r[0]) {
      await db.delete(sessions).where(eq(sessions.id, s.id)).catch(() => {});
      return null;
    }
    if (Date.now() - s.lastSeenAt.getTime() > 60_000) {
      await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, s.id)).catch(() => {});
    }
    return { id: r[0].id, username: r[0].username, sid: s.id };
  } catch {
    return null;
  }
}

export async function requireAdmin() {
  const a = await currentAdmin();
  if (!a) redirect("/login");
  return a;
}

/** For server actions: throw instead of redirect so the client gets a clean error. */
export async function assertAdmin() {
  const a = await currentAdmin();
  if (!a) throw new Error("نشست شما منقضی شده؛ دوباره وارد شوید.");
  return a;
}

// ── sessions ──
export async function listSessions(adminId: number, currentSid?: string | null): Promise<SessionInfo[]> {
  await ensureSchema();
  const rows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.adminId, adminId))
    .orderBy(desc(sessions.lastSeenAt));
  const now = Date.now();
  return rows
    .filter((s) => s.expiresAt.getTime() > now)
    .map((s) => ({
      id: s.id,
      ip: s.ip,
      ua: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      current: !!currentSid && s.id === currentSid,
    }));
}

export async function revokeSession(adminId: number, sid: string): Promise<boolean> {
  const r = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sid), eq(sessions.adminId, adminId)))
    .returning({ id: sessions.id });
  return r.length > 0;
}

export async function revokeOtherSessions(adminId: number, keepSid: string): Promise<number> {
  const r = await db
    .delete(sessions)
    .where(and(eq(sessions.adminId, adminId), ne(sessions.id, keepSid)))
    .returning({ id: sessions.id });
  return r.length;
}

export async function revokeAllSessions(adminId: number): Promise<number> {
  const r = await db.delete(sessions).where(eq(sessions.adminId, adminId)).returning({ id: sessions.id });
  return r.length;
}

// ── brute-force lock: 5 failed attempts → 5 minutes per IP ──
const fails = new Map<string, { n: number; until: number }>();

export async function clientIp(): Promise<string> {
  const h = await headers();
  const raw = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
  return raw.replace(/^::ffff:/, "").slice(0, 64) || "local";
}

export function lockRemaining(ip: string): number {
  const f = fails.get(ip);
  return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
}

export function recordFail(ip: string) {
  const now = Date.now();
  if (fails.size > 4000) {
    for (const [k, v] of fails) {
      if (v.until !== 0 && v.until <= now) fails.delete(k);
      if (fails.size <= 2000) break;
    }
    if (fails.size > 4000) {
      for (const k of fails.keys()) {
        fails.delete(k);
        if (fails.size <= 2000) break;
      }
    }
  }
  const f = fails.get(ip) ?? { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) {
    f.until = now + 5 * 60 * 1000;
    f.n = 0;
  }
  fails.set(ip, f);
}

export const recordSuccess = (ip: string) => void fails.delete(ip);
