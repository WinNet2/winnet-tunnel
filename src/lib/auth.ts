import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { admins } from "@/db/schema";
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

export async function createSession(adminId: number, username: string) {
  const exp = Math.floor(Date.now() / 1000) + TTL;
  const payload = Buffer.from(JSON.stringify({ id: adminId, u: username, exp })).toString("base64url");
  const token = `${payload}.${sign(payload, await secret())}`;
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "1",
    path: "/",
    maxAge: TTL,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function currentAdmin(): Promise<{ id: number; username: string } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expect = sign(payload, await secret());
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const j = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { id: number; u: string; exp: number };
    if (j.exp < Date.now() / 1000) return null;
    const r = await db.select().from(admins).where(eq(admins.id, j.id)).limit(1);
    return r[0] ? { id: r[0].id, username: r[0].username } : null;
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

// ── brute-force lock: 5 failed attempts → 5 minutes per IP ──
const fails = new Map<string, { n: number; until: number }>();

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

export function lockRemaining(ip: string): number {
  const f = fails.get(ip);
  return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
}

export function recordFail(ip: string) {
  const f = fails.get(ip) ?? { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) {
    f.until = Date.now() + 5 * 60 * 1000;
    f.n = 0;
  }
  fails.set(ip, f);
}

export const recordSuccess = (ip: string) => void fails.delete(ip);
