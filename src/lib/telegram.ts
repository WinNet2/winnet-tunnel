import { execFile } from "node:child_process";
import { decryptSecret } from "./secrets";
import { getTg } from "./maintenance";
import { getNotif } from "./notif";
import type { Level } from "./maintenance-types";
import { getSetting, setSetting } from "./store";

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

/** ارسال نوتیفیکیشن پنل به تلگرام. فقط تنظیمات نوتیف (notif) تعیین می‌کند چه سطحی برود. هیچ‌وقت خطا پرتاب نمی‌کند تا حلقه‌ی لاگ ایجاد نشود. */
export async function forwardToTelegram(level: Level, scope: string, message: string) {
  const s = await getTg();
  if (!s.enabled) return;
  if (!(await getNotif()).telegram[level]) return;
  const c = await creds();
  if (!c) return;
  await tgApi("sendMessage", { text: `${ICON[level]} WinNet · ${scope}\n${message}`.slice(0, 3900) }, undefined, c).catch(() => {});
}

export async function sendTest(): Promise<TgResult> {
  const c = await creds();
  if (!c) return { ok: false, desc: "توکن یا Chat ID ذخیره نشده است." };
  return tgApi("sendMessage", { text: "✅ اتصال بات WinNet Tunnel برقرار است." }, undefined, c);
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

const LAST_CONFIRM_KEY = "tgLastConfirm";

/**
 * Send a one-message confirmation and remove the previous confirmation first,
 * so only the latest approval result stays in the admin chat. The suggestion
 * message itself is deleted separately by the approval flow.
 */
export async function sendConfirmationNotice(text: string): Promise<TgResult> {
  const s = await getTg();
  if (!s.enabled) return { ok: false, desc: "تلگرام غیرفعال است." };
  const c = await creds();
  if (!c) return { ok: false, desc: "توکن یا Chat ID ذخیره نشده است." };
  const prev = await getSetting<TgRef | null>(LAST_CONFIRM_KEY, null).catch(() => null);
  if (prev) await deleteSuggestionMessage(prev).catch(() => {});
  const r = await tgApi("sendMessage", { text: text.slice(0, 3900) }, undefined, c);
  const mid = (r.result as { message_id?: number } | undefined)?.message_id;
  if (r.ok && typeof mid === "number") {
    await setSetting(LAST_CONFIRM_KEY, { chatId: c.chatId, messageId: mid } satisfies TgRef).catch(() => {});
  }
  return r;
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
