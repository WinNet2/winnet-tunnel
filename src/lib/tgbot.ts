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
import { answerCallback, closeSuggestion, getUpdates, sendSuggestion, type TgUpdate } from "./telegram";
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
    if (old.tg) await closeSuggestion(old.tg, `${old.title}\nبا پیشنهاد جدید جایگزین شد.`).catch(() => {});
  }
  const pending = r.pending;
  if (!pending) return;

  await addEvent("info", p.kind, `${p.title}؛ از نوتیفیکیشن‌ها یا تلگرام تأیید یا رد کنید.`);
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

  if (p.kind === "proto") {
    const proto = val as Proto;
    if (!bridgeProtos(b.cdn).includes(proto)) {
      await closeWith("این پروتکل دیگر فعال نیست.");
      return { ok: false, error: "این پروتکل دیگر فعال نیست." };
    }
    await saveBridgeMon(b.id, { protoActive: proto, protoSuggest: null });
    await addEvent("info", "proto", `بریج «${b.name}»: پروتکل با تأیید ${by} به ${PROTO_LABEL[proto]} تغییر کرد`);
  } else {
    const cdn = val as Cdn;
    const provs = bridgeProviders(b.cdn).filter((c) => !!sniOf(b.cdn.providers[c]));
    if (!provs.includes(cdn)) {
      await closeWith("این CDN دیگر فعال نیست.");
      return { ok: false, error: "این CDN دیگر فعال نیست." };
    }
    await saveBridgeMon(b.id, { cdnOverride: provs.filter((c) => c !== cdn) });
    await addEvent("info", "cdn", `بریج «${b.name}»: با تأیید ${by} فقط از ${CDN_LABEL[cdn]} استفاده می‌شود`);
  }

  await removePendingById(id);
  const r = await applyConfig();
  if (p.tg) await closeSuggestion(p.tg, `${p.title}\n${r.ok ? "با تأیید انجام شد." : "تأیید شد ولی اعمال ناموفق بود."}`).catch(() => {});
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