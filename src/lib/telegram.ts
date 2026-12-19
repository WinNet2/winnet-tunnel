import { execFile } from "node:child_process";
import { decryptSecret } from "./secrets";
import { getTg } from "./maintenance";
import { getNotif, isTelegramQuiet } from "./notif";
import { NOTIF_LABEL, NOTIF_SAMPLE, notifBypassesQuiet, notifCategory, type NotifTgKey } from "./notif-types";
import { getSetting, setSetting } from "./store";
import type { Level } from "./maintenance-types";

export interface Creds {
  token: string;
  chatId: string;
  proxy: string;
}
export interface TgResult {
  ok: boolean;
  desc: string;
  result?: unknown;
}
export interface TgRef {
  chatId: string;
  messageId: number;
}
export interface TgUpdate {
  update_id: number;
  callback_query?: {
    id: string;
    data?: string;
    from?: { id: number };
    message?: { message_id: number; chat: { id: number | string; type?: string; username?: string } };
  };
}

const ICON: Record<Level, string> = { error: "🔴", warn: "🟠", ok: "🟢", info: "🔵" };

const DIGEST_KEY = "notifDigest";
const DIGEST_MAX = 120;
const DIGEST_MAX_AGE_MS = 48 * 3600_000;

/** اعلان‌های غیرحیاتی نگه‌داشته‌شده در بازه‌ی سکوت؛ پیام‌های تکراری با count جمع می‌شوند. */
export interface TelegramDigestItem {
  category: NotifTgKey;
  level: Level;
  scope: string;
  message: string;
  count: number;
  firstAt: number;
  lastAt: number;
}

export function formatTelegramDigest(items: TelegramDigestItem[]): string {
  const total = items.reduce((n, x) => n + Math.max(1, x.count), 0);
  let out = `🌙 WinNet · خلاصه‌ی اعلان‌های بازه‌ی سکوت (${total} رخداد)\n\n`;
  let omitted = 0;
  for (const item of items) {
    const label = NOTIF_LABEL[item.category] ?? item.category;
    const message = String(item.message ?? "").replace(/\s+/g, " ").trim().slice(0, 260);
    const line = `${ICON[item.level] ?? ICON.info} ${label}${item.count > 1 ? ` ×${item.count}` : ""}\n${message}\n\n`;
    if (out.length + line.length > 3900) {
      omitted++;
      continue;
    }
    out += line;
  }
  if (omitted) out += `… و ${omitted} عنوان دیگر\n`;
  return out.trimEnd().slice(0, 3900);
}

async function queueTelegramDigest(level: Level, scope: string, category: NotifTgKey, message: string): Promise<void> {
  const now = Date.now();
  const raw = await getSetting<TelegramDigestItem[]>(DIGEST_KEY, []);
  const items = (Array.isArray(raw) ? raw : []).filter(
    (x) => x && typeof x.message === "string" && now - Number(x.lastAt || 0) < DIGEST_MAX_AGE_MS,
  );
  const same = items.find((x) => x.category === category && x.scope === scope && x.message === message);
  if (same) {
    same.count = Math.min(999, same.count + 1);
    same.lastAt = now;
  } else {
    items.push({ category, level, scope, message, count: 1, firstAt: now, lastAt: now });
  }
  await setSetting(DIGEST_KEY, items.slice(-DIGEST_MAX));
}

/** ارسال خلاصه‌ی اعلان‌های بازه‌ی سکوت بعد از پایان آن؛ scheduler هر دقیقه صدا می‌زند. */
export async function flushTelegramDigest(): Promise<boolean> {
  const raw = await getSetting<TelegramDigestItem[]>(DIGEST_KEY, []);
  if (!Array.isArray(raw) || raw.length === 0) return false;
  if (await isTelegramQuiet()) return false;
  const s = await getTg();
  if (!s.enabled) return false;
  const prefs = await getNotif();
  const items = raw.filter((x) => prefs.telegram[x.category] === true);
  if (!items.length) {
    await setSetting(DIGEST_KEY, []);
    return false;
  }
  const c = await creds();
  if (!c) return false;
  const r = await tgApi("sendMessage", { text: formatTelegramDigest(items) }, undefined, c);
  if (r.ok) await setSetting(DIGEST_KEY, []);
  return r.ok;
}

function curl(args: string[], timeoutSec: number): Promise<string> {
  return new Promise((resolve) => {
    execFile("curl", ["-sS", "--max-time", String(timeoutSec), ...args], { maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve(String(stdout) + (err ? String(stderr) : ""));
    });
  });
}

export async function creds(): Promise<Creds | null> {
  const s = await getTg();
  const token = decryptSecret(s.tokenEnc);
  if (!token || !s.chatId) return null;
  return { token, chatId: s.chatId, proxy: s.proxy };
}

async function tgApi(
  method: string,
  fields: Record<string, string>,
  file: { name: string; path: string } | undefined,
  c: Creds,
  timeoutSec?: number,
): Promise<TgResult> {
  const args = ["-X", "POST"];
  if (c.proxy) args.push("--proxy", c.proxy);
  for (const [k, v] of Object.entries({ chat_id: c.chatId, ...fields })) args.push("--form-string", `${k}=${v}`);
  if (file) args.push("-F", `${file.name}=@${file.path}`);
  args.push(`https://api.telegram.org/bot${c.token}/${method}`);

  const out = await curl(args, timeoutSec ?? (file ? 180 : 30));
  let ok = false;
  let desc = "پاسخ نامعتبر از تلگرام";
  let result: unknown;
  try {
    const j = JSON.parse(out) as { ok?: boolean; description?: string; result?: unknown };
    ok = !!j.ok;
    result = j.result;
    desc = j.description ?? (ok ? "ok" : desc);
  } catch {
    desc = out.slice(0, 160) || desc;
  }
  // اطمینان از اینکه توکن در متن خطا لو نمی‌رود
  return { ok, desc: desc.split(c.token).join("***"), result };
}

/** ارسال رویداد پنل به تلگرام بر اساس دسته‌ی اعلان. رویدادهای اطلاعاتی هرگز به تلگرام نمی‌روند. */
export async function forwardToTelegram(level: Level, scope: string, message: string) {
  const s = await getTg();
  if (!s.enabled) return;
  const category = notifCategory(level, scope, message);
  if (category === "info") return;
  if (!(await getNotif()).telegram[category]) return;
  const c = await creds();
  if (!c) return;
  if (!notifBypassesQuiet(category, level) && (await isTelegramQuiet())) {
    await queueTelegramDigest(level, scope, category as NotifTgKey, message);
    return;
  }
  await tgApi("sendMessage", { text: `${ICON[level]} WinNet · ${scope}\n${message}`.slice(0, 3900) }, undefined, c).catch(() => {});
}

export async function sendTest(): Promise<TgResult> {
  const c = await creds();
  if (!c) return { ok: false, desc: "توکن یا Chat ID ذخیره نشده است." };
  return tgApi("sendMessage", { text: "✅ اتصال بات WinNet Tunnel برقرار است." }, undefined, c);
}

/** تست واقعی یک دسته‌ی تلگرام؛ فقط وقتی خود دسته و تلگرام در تنظیمات ذخیره‌شده فعال باشند. */
export async function sendCategoryTest(category: NotifTgKey): Promise<TgResult> {
  const s = await getTg();
  if (!s.enabled) return { ok: false, desc: "تلگرام فعال نیست؛ ابتدا آن را فعال و ذخیره کنید." };
  if (!(await getNotif()).telegram[category]) {
    return { ok: false, desc: "ارسال تلگرام این دسته خاموش است؛ ابتدا کلید تلگرام را روشن و ذخیره کنید." };
  }
  const c = await creds();
  if (!c) return { ok: false, desc: "توکن یا Chat ID ذخیره نشده است." };
  return tgApi("sendMessage", { text: `🧪 WinNet · ${NOTIF_LABEL[category]}\n${NOTIF_SAMPLE[category]}` }, undefined, c);
}

/** بررسی مستقیم از تلگرام: فقط چت خصوصی ادمین مجاز است (نه گروه/کانال). chat.id را برمی‌گرداند. */
export async function resolvePrivateAdminChat(input: string, opts?: { tokenEnc?: string; proxy?: string }): Promise<TgResult & { chatId?: string }> {
  const s = await getTg();
  const token = decryptSecret(opts?.tokenEnc ?? s.tokenEnc);
  if (!token) return { ok: false, desc: "برای بررسی آیدی، ابتدا توکن ربات را وارد کنید." };
  const r = await tgApi("getChat", {}, undefined, { token, chatId: input, proxy: opts?.proxy ?? s.proxy });
  if (!r.ok) return { ok: false, desc: r.desc };
  const chat = r.result as { id?: unknown; type?: unknown; username?: unknown } | undefined;
  if (!chat || chat.type !== "private") return { ok: false, desc: "فقط چت خصوصی ادمین مجاز است؛ گروه و کانال قبول نمی‌شود." };
  const id = String(chat.id ?? "");
  if (!/^[1-9]\d{2,19}$/.test(id)) return { ok: false, desc: "شناسه‌ی این چت خصوصی معتبر نیست." };
  if (input.startsWith("@")) {
    const want = input.slice(1).toLowerCase();
    if (String(chat.username ?? "").toLowerCase() !== want) return { ok: false, desc: "نام کاربری با چت خصوصی برگشتی از تلگرام مطابقت ندارد." };
  }
  return { ok: true, desc: "ok", chatId: id };
}

export async function sendBackupFile(file: string, caption: string): Promise<TgResult> {
  const c = await creds();
  if (!c) return { ok: false, desc: "تنظیم نشده" };
  return tgApi("sendDocument", { caption: caption.slice(0, 1000) }, { name: "document", path: file }, c);
}

// ───────────── پیشنهادهای سوئیچ با دکمه‌ی تأیید و رد ─────────────

/** ارسال پیشنهاد به تلگرام با دکمه‌های تأیید و رد. شناسه‌ی پیام برای بستن بعدی برگردانده می‌شود. */
export async function sendSuggestion(p: { id: string; title: string; body: string }): Promise<TgResult & { ref?: TgRef }> {
  const s = await getTg();
  if (!s.enabled) return { ok: false, desc: "تلگرام غیرفعال است." };
  const c = await creds();
  if (!c) return { ok: false, desc: "توکن یا Chat ID ذخیره نشده است." };

  const markup = {
    inline_keyboard: [
      [
        { text: "تأیید", callback_data: `ap:${p.id}` },
        { text: "رد", callback_data: `rj:${p.id}` },
      ],
    ],
  };
  const r = await tgApi(
    "sendMessage",
    {
      text: `${ICON.info} WinNet · ${p.title}\n${p.body}`.slice(0, 3900),
      reply_markup: JSON.stringify(markup),
    },
    undefined,
    c,
  );
  const mid = (r.result as { message_id?: number } | undefined)?.message_id;
  if (!r.ok || typeof mid !== "number") return r;
  return { ...r, ref: { chatId: c.chatId, messageId: mid } };
}

/** متن پیام پیشنهاد را عوض می‌کند و دکمه‌ها را برمی‌دارد (بعد از تأیید، رد یا جایگزین‌شدن). */
export async function closeSuggestion(ref: TgRef, text: string): Promise<TgResult> {
  const c = await creds();
  if (!c) return { ok: false, desc: "تنظیم نشده" };
  return tgApi(
    "editMessageText",
    {
      chat_id: ref.chatId,
      message_id: String(ref.messageId),
      text: text.slice(0, 3900),
      reply_markup: JSON.stringify({ inline_keyboard: [] }),
    },
    undefined,
    c,
  );
}

/** Remove an expired suggestion message from Telegram completely. */
export async function deleteSuggestionMessage(ref: TgRef): Promise<TgResult> {
  const c = await creds();
  if (!c) return { ok: false, desc: "تنظیم نشده" };
  return tgApi("deleteMessage", { chat_id: ref.chatId, message_id: String(ref.messageId) }, undefined, c);
}


/** پاسخ به کلیک روی دکمه (برای اینکه علامت لودینگ روی دکمه نماند). */
export async function answerCallback(id: string, text: string): Promise<TgResult> {
  const c = await creds();
  if (!c) return { ok: false, desc: "تنظیم نشده" };
  return tgApi("answerCallbackQuery", { callback_query_id: id, text: text.slice(0, 190) }, undefined, c);
}

/** دریافت کلیک‌ها با long polling. فقط callback_query خواسته می‌شود. */
export async function getUpdates(offset: number, waitSec = 20): Promise<{ ok: boolean; desc: string; updates: TgUpdate[]; chatId: string }> {
  const c = await creds();
  if (!c) return { ok: false, desc: "تنظیم نشده", updates: [], chatId: "" };
  const r = await tgApi(
    "getUpdates",
    { offset: String(offset), timeout: String(waitSec), allowed_updates: JSON.stringify(["callback_query"]) },
    undefined,
    c,
    waitSec + 10,
  );
  const updates = r.ok && Array.isArray(r.result) ? (r.result as TgUpdate[]) : [];
  return { ok: r.ok, desc: r.desc, updates, chatId: c.chatId };
}
