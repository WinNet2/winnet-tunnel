import { addEvent, getBridge, getConfig } from "./store";
import { applyConfig, type Msg } from "./apply";
import { getTg } from "./maintenance";
import { sleep } from "./system";
import { telegramSuggestEnabled } from "./notif";
import { bridgeProtos, bridgeProviders, sniOf } from "./xray";
import {
  addPending,
  listPending,
  rejectPending,
  removePendingById,
  setPendingTg,
  type PendingKind,
} from "./alerts";
import {
  answerCallback,
  closeSuggestion,
  deleteSuggestionMessage,
  getUpdates,
  sendConfirmationNotice,
  sendSuggestion,
  type TgUpdate,
} from "./telegram";
import { CDN_LABEL, PROTO_LABEL, type Cdn, type Proto } from "./types";
import { saveBridgeMon } from "./bridgemon";

export interface ResolveResult {
  ok: boolean;
  error?: string;
  msgs?: Msg[];
}

interface Store {
  started: boolean;
  offset: number;
}
const g = globalThis as typeof globalThis & { __winnetTgBot?: Store };
const S: Store = (g.__winnetTgBot ??= { started: false, offset: 0 });

/** ثبت پیشنهاد جدید (target = «bridgeId:مقدار») و ارسال به تلگرام. */
export async function publishSuggestion(p: { kind: PendingKind; target: string; title: string; body: string }) {
  const r = await addPending(p);
  for (const old of r.replaced) {
    if (old.tg) await deleteSuggestionMessage(old.tg).catch(() => {});
  }
  const pending = r.pending;
  if (!pending) return;

  // The Telegram suggestion itself (with buttons) is the notification there;
  // do not send a second text message for the same suggestion.
  await addEvent("info", p.kind, `${p.title}؛ از نوتیفیکیشن‌ها یا تلگرام تأیید یا رد کنید.`, { telegram: false });
  if (await telegramSuggestEnabled(p.kind)) {
    const t = await sendSuggestion({ id: pending.id, title: p.title, body: p.body }).catch(() => null);
    if (t?.ref) await setPendingTg(pending.id, t.ref);
  }
}

/** حذف پیشنهادهای یک نوع برای یک بریج (وقتی دیگر لازم نیستند). */
export async function dropSuggestions(kind: PendingKind, bid: string) {
  const list = await listPending();
  for (const p of list) {
    if (p.kind !== kind || !p.target.startsWith(bid + ":")) continue;
    await removePendingById(p.id);
    if (p.tg) await closeSuggestion(p.tg, `${p.title}\nدیگر لازم نیست.`).catch(() => {});
  }
}

/** تأیید یا رد پیشنهاد؛ مشترک بین پنل و تلگرام. */
export async function resolveSuggestion(id: string, action: "approve" | "reject", source: "panel" | "telegram"): Promise<ResolveResult> {
  const p = (await listPending()).find((x) => x.id === id);
  if (!p) return { ok: false, error: "این پیشنهاد دیگر معتبر نیست." };
  const by = source === "telegram" ? "تلگرام" : "پنل";

  if (action === "reject") {
    await rejectPending(id);
    await addEvent("info", "system", `پیشنهاد «${p.title}» از ${by} رد شد (تا ۶ ساعت دوباره نمایش داده نمی‌شود)`);
    if (p.tg) await closeSuggestion(p.tg, `${p.title}\nرد شد.`).catch(() => {});
    return { ok: true };
  }

  const [bid, val] = p.target.split(":");
  const b = bid ? await getBridge(bid) : null;
  const closeWith = async (text: string) => {
    await removePendingById(id);
    if (p.tg) await closeSuggestion(p.tg, `${p.title}\n${text}`).catch(() => {});
  };
  if (!b) {
    await closeWith("این بریج دیگر وجود ندارد.");
    return { ok: false, error: "این بریج دیگر وجود ندارد." };
  }

  let outcome = "";
  if (p.kind === "proto") {
    const proto = val as Proto;
    if (!bridgeProtos(b.cdn).includes(proto)) {
      await closeWith("این پروتکل دیگر فعال نیست.");
      return { ok: false, error: "این پروتکل دیگر فعال نیست." };
    }
    await saveBridgeMon(b.id, { protoActive: proto, protoSuggest: null });
    outcome = `بریج «${b.name}»: پروتکل با تأیید ${by} به ${PROTO_LABEL[proto]} تغییر کرد — ${p.body}`;
  } else {
    const cdn = val as Cdn;
    const provs = bridgeProviders(b.cdn).filter((c) => !!sniOf(b.cdn.providers[c]));
    if (!provs.includes(cdn)) {
      await closeWith("این CDN دیگر فعال نیست.");
      return { ok: false, error: "این CDN دیگر فعال نیست." };
    }
    await saveBridgeMon(b.id, { cdnOverride: provs.filter((c) => c !== cdn) });
    outcome = `بریج «${b.name}»: با تأیید ${by} فقط از ${CDN_LABEL[cdn]} استفاده می‌شود — ${p.body}`;
  }

  await removePendingById(id);
  // The suggestion message disappears after approval (both panel and bot).
  if (p.tg) await deleteSuggestionMessage(p.tg).catch(() => {});
  const r = await applyConfig();
  const result = r.ok ? outcome : `${outcome} (تأیید شد ولی اعمال ناموفق بود.)`;
  await addEvent(r.ok ? "info" : "warn", p.kind, result, { telegram: false });
  // One confirmation message remains; the previous confirmation is removed
  // before sending the new one. Panel approvals also report here so the admin
  // chat never keeps a stale suggestion with buttons.
  if (p.tg || source === "telegram") {
    await sendConfirmationNotice(`${r.ok ? "✅" : "⚠️"} WinNet · ${result}`).catch(() => {});
  }
  return { ok: r.ok, error: r.ok ? undefined : "اعمال ناموفق", msgs: r.msgs };
}

// ───────────── دریافت کلیک دکمه‌های تلگرام ─────────────

async function handle(u: TgUpdate, chatId: string) {
  const cb = u.callback_query;
  if (!cb) return;

  const m = /^(ap|rj):([a-f0-9]{8})$/.exec(cb.data ?? "");
  const chat = cb.message?.chat;
  const wanted = chatId.trim();
  // فقط چت خصوصی ادمین: نه گروه، نه کانال، نه یک کاربر دیگر.
  const privateAdmin =
    !!chat &&
    chat.type === "private" &&
    cb.from !== undefined &&
    String(cb.from.id) === String(chat.id) &&
    (wanted.startsWith("@")
      ? String(chat.username ?? "").toLowerCase() === wanted.slice(1).toLowerCase()
      : String(chat.id) === wanted);
  if (!m || !privateAdmin) {
    await answerCallback(cb.id, "درخواست نامعتبر است.");
    return;
  }

  const r = await resolveSuggestion(m[2], m[1] === "ap" ? "approve" : "reject", "telegram");
  const text = !r.ok ? r.error || "انجام نشد." : m[1] === "ap" ? "تأیید شد." : "رد شد.";
  await answerCallback(cb.id, text);
}

async function loop() {
  for (;;) {
    try {
      const withTg = (await listPending()).some((x) => x.tg);
      const s = await getTg();
      if (!s.enabled || !withTg) {
        await sleep(5000);
        continue;
      }
      const r = await getUpdates(S.offset, 20);
      if (!r.ok) {
        await sleep(15000);
        continue;
      }
      for (const u of r.updates) {
        S.offset = u.update_id + 1;
        await handle(u, r.chatId).catch(() => {});
      }
    } catch {
      await sleep(10000);
    }
  }
}

/** فقط وقتی پیشنهادی با دکمه در تلگرام منتظر است، long polling انجام می‌شود. */
export function startTgBot() {
  if (S.started) return;
  S.started = true;
  setTimeout(() => void loop(), 6000);
}

export { getConfig };
