"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { approveAlertAction, getAlertsAction, rejectAlertAction, type AlertsData, type AlertEv } from "@/app/alert-actions";
import type { Pending } from "@/lib/alerts";
/* ───────── Icons ───────── */
const P: Record<string, ReactNode> = {
    dashboard: <><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></>,
    nodes: <><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01"/></>,
    tunnel: <><path d="M4 20v-7a8 8 0 0 1 16 0v7"/><path d="M8 20v-7a4 4 0 0 1 8 0v7"/><path d="M2 20h20"/></>,
    forward: <><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></>,
    service: <><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></>,
    copy: <><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    trash: <><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></>,
    check: <path d="m5 12 5 5L20 7"/>,
    alert: <><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
    x: <path d="M6 6l12 12M18 6 6 18"/>,
    refresh: <><path d="M20 11a8 8 0 0 0-14-4L4 9"/><path d="M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2"/><path d="M20 20v-5h-5"/></>,
    globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>,
    bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>,
    shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/>,
    key: <><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/></>,
    menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
    power: <><path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/></>,
    dice: <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/></>,
    link: <><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></>,
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
    edit: <><path d="M4 20h4L19 9l-4-4L4 16v4Z"/></>,
    download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></>,
    more: <><circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></>,
    qr: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v3M17 20h4M20 20v1"/></>,
};
export function Icon({ name, size = 18, className = "" }: {
    name: string;
    size?: number;
    className?: string;
}) {
    return (<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {P[name] ?? null}
    </svg>);
}
export function Logo({ size = 40 }: {
    size?: number;
}) {
    return (<svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="4" y1="4" x2="44" y2="44">
          <stop stopColor="#22d3ee"/>
          <stop offset="1" stopColor="#7c6cff"/>
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="14" fill="url(#lg)" opacity="0.16"/>
      <rect x="2.5" y="2.5" width="43" height="43" rx="13.5" stroke="url(#lg)" strokeOpacity="0.6"/>
      <path d="M12 31V21a12 12 0 0 1 24 0v10" stroke="url(#lg)" strokeWidth="3" strokeLinecap="round"/>
      <path d="M19 31V21a5 5 0 0 1 10 0v10" stroke="url(#lg)" strokeWidth="3" strokeLinecap="round"/>
      <circle cx="24" cy="36" r="2.4" fill="#22d3ee"/>
    </svg>);
}
/* ───────── Types & context ───────── */
type Kind = "ok" | "error" | "warn" | "info";
interface ToastItem {
    id: number;
    kind: Kind;
    text: string;
    ms: number;
    leaving: boolean;
}
interface ConfirmOpts {
    title: string;
    body?: ReactNode;
    okText?: string;
    danger?: boolean;
}
interface ActionResult {
    ok: boolean;
    error?: string;
    msgs?: {
        level: string;
        text: string;
    }[];
}
interface Ctx {
    toast: (kind: Kind, text: string, ms?: number) => void;
    confirm: (o: ConfirmOpts) => Promise<boolean>;
    notify: (r: ActionResult, okText?: string) => void;
    /** Global notification feed shown by the header bell. */
    feed: AlertEv[];
    pending: Pending[];
    unread: number;
    markRead: () => void;
    approvePending: (id: string) => void;
    rejectPending: (id: string) => void;
    /** Browser (Windows/Android/iOS) system notification permission and request. */
    notifPerm: NotificationPermission | "unsupported";
    enableBrowserNotif: () => Promise<void>;
}
const UICtx = createContext<Ctx | null>(null);
export const useUI = () => {
    const c = useContext(UICtx);
    if (!c)
        throw new Error("UIProvider missing");
    return c;
};
const KIND_ICON: Record<Kind, string> = { ok: "check", error: "alert", warn: "alert", info: "info" };
const DEFAULT_MS: Record<Kind, number> = { ok: 3800, info: 4500, warn: 6500, error: 8000 };
const SUGGEST_MS = 120000;
const EXIT_MS = 200;
const POLL_MS = 8000;
/** بعد از هر عملیات کاربر، رویدادها تا این مدت بی‌صدا رد می‌شوند (در localStorage ذخیره می‌شود). */
const SILENT_MS = 15000;
const SEEN_LS = "wnt:alerts:seen";
const QUIET_LS = "wnt:alerts:quiet";
const BELL_SEEN_LS = "wnt:notif:seen";
/** Show a system notification (Windows/Android/iOS) for background events. */
async function showBrowserNotification(title: string, body: string, tag: string): Promise<void> {
    if (typeof window === "undefined" || typeof Notification === "undefined" || Notification.permission !== "granted")
        return;
    const opts: NotificationOptions = {
        body,
        tag,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: "/" },
    };
    try {
        if ("serviceWorker" in navigator) {
            const reg = await Promise.race<ServiceWorkerRegistration | null>([
                navigator.serviceWorker.ready,
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
            ]);
            if (reg) {
                await reg.showNotification(title, opts);
                return;
            }
        }
        const n = new Notification(title, opts);
        n.onclick = () => {
            window.focus();
            n.close();
        };
    }
    catch {
        /* browser may reject notifications when permission is missing */
    }
}
function readNum(k: string): number | null {
    try {
        const v = Number(localStorage.getItem(k) || "");
        return Number.isFinite(v) && v > 0 ? v : null;
    }
    catch {
        return null;
    }
}
function readBellSeen(): number | null {
    try {
        const raw = localStorage.getItem(BELL_SEEN_LS);
        if (raw === null) return null;
        const v = Number(raw);
        return Number.isFinite(v) && v >= 0 ? v : null;
    }
    catch {
        return null;
    }
}
const readSeen = () => readNum(SEEN_LS);
const readQuiet = () => readNum(QUIET_LS) ?? 0;
function writeSeen(id: number) {
    try {
        if (id > 0)
            localStorage.setItem(SEEN_LS, String(id));
    }
    catch {
        /* ignore */
    }
}
function writeQuiet(until: number) {
    try {
        localStorage.setItem(QUIET_LS, String(until));
    }
    catch {
        /* ignore */
    }
}
function kindOf(level: string): Kind {
    return level === "error" ? "error" : level === "warn" ? "warn" : level === "ok" ? "ok" : "info";
}
/* ───────── Provider: toast + confirm + polling رویدادها و پیشنهادها ───────── */
export function UIProvider({ children }: {
    children: ReactNode;
}) {
    const pathname = usePathname();
    const onLogin = pathname?.startsWith("/login");
    const [toasts, setToasts] = useState<ToastItem[]>([]);
    const [pending, setPending] = useState<Pending[]>([]);
    const [feed, setFeed] = useState<AlertEv[]>([]);
    const [unread, setUnread] = useState(0);
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("default");
    const notifPermRef = useRef<NotificationPermission | "unsupported">("default");
    const [acting, setActing] = useState<string | null>(null);
    const [dlg, setDlg] = useState<(ConfirmOpts & {
        resolve: (v: boolean) => void;
    }) | null>(null);
    const seq = useRef(0);
    const lastId = useRef<number | null>(null);
    const busy = useRef(false);
    const lastNotifyAt = useRef(0);
    const drainRef = useRef<((n?: number) => void) | null>(null);
    useEffect(() => {
        const p = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setNotifPerm(p);
        notifPermRef.current = p;
    }, []);
    const enableBrowserNotif = useCallback(async () => {
        if (typeof Notification === "undefined")
            return;
        try {
            const p = await Notification.requestPermission();
            setNotifPerm(p);
            notifPermRef.current = p;
            if (p === "granted")
                void showBrowserNotification("WinNet Tunnel", i18nT("اعلان مرورگر فعال شد."), "winnet-enabled");
        }
        catch {
            /* permission request rejected */
        }
    }, []);
    const dismiss = useCallback((id: number) => {
        setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
        setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), EXIT_MS);
    }, []);
    /** نوتیفیکیشن جدید، همه‌ی نوتیفیکیشن‌های عادی قبلی را سریع پنهان می‌کند و جایشان را می‌گیرد. */
    const toast = useCallback((kind: Kind, text: string, ms?: number) => {
        const id = ++seq.current;
        setToasts((t) => [
            ...t.map((x) => (x.leaving ? x : { ...x, leaving: true })),
            { id, kind, text, ms: ms ?? DEFAULT_MS[kind], leaving: false },
        ]);
        setTimeout(() => setToasts((t) => t.filter((x) => !x.leaving)), EXIT_MS);
    }, []);
    const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDlg({ ...o, resolve })), []);
    /** Keep the bell's read pointer in localStorage; it is shared by all pages/tabs. */
    const rememberFeed = useCallback((recent: AlertEv[], pendingCount: number) => {
        setFeed(recent);
        let seen = readBellSeen();
        if (seen === null) {
            seen = recent[0]?.id ?? 0;
            try { localStorage.setItem(BELL_SEEN_LS, String(seen)); } catch { /* ignore */ }
        }
        setUnread(recent.filter((e) => e.id > seen!).length + pendingCount);
    }, []);
    const markRead = useCallback(() => {
        const top = feed.reduce((m, e) => Math.max(m, e.id), 0);
        try { localStorage.setItem(BELL_SEEN_LS, String(top)); } catch { /* ignore */ }
        setUnread(pending.length);
    }, [feed, pending.length]);
    /** رویدادهای تازه را بی‌صدا از صف برمی‌داریم و نشانگر «دیده‌شده» را جلو می‌بریم. */
    const drain = useCallback((attempt = 0) => {
        if (busy.current) {
            if (attempt < 6)
                setTimeout(() => drainRef.current?.(attempt + 1), 400);
            return;
        }
        busy.current = true;
        void (async () => {
            try {
                const cur = Math.max(lastId.current ?? 0, readSeen() ?? 0);
                const res = await getAlertsAction(cur);
                if (res.ok && res.data) {
                    setPending(res.data.pending);
                    rememberFeed(res.data.recent, res.data.pending.length);
                    const next = Math.max(cur, res.data.maxId);
                    lastId.current = next;
                    writeSeen(next);
                }
            }
            catch {
                /* ignore */
            }
            finally {
                busy.current = false;
            }
        })();
    }, [rememberFeed]);
    useEffect(() => {
        drainRef.current = drain;
    }, [drain]);
    const notify = useCallback((r: ActionResult, okText = i18nT("\u0627\u0646\u062C\u0627\u0645 \u0634\u062F")) => {
        lastNotifyAt.current = Date.now();
        writeQuiet(Date.now() + SILENT_MS);
        const ok = runtimeT(okText);
        const msgs = r.msgs ?? [];
        const errs = msgs.filter((m) => m.level === "error");
        const warns = msgs.filter((m) => m.level === "warn");
        const preview = msgs.some((m) => m.text.includes(i18nT("\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634")));
        if (!r.ok || errs.length) {
            const text = r.error || errs.map((m) => m.text).join("\n") || i18nT("\u062E\u0637\u0627 \u062F\u0631 \u0627\u0646\u062C\u0627\u0645 \u0639\u0645\u0644\u06CC\u0627\u062A");
            toast("error", runtimeT(text));
        }
        else if (warns.length) {
            toast("warn", `${ok}\n${warns.map((m) => runtimeT(m.text)).join("\n")}`);
        }
        else if (preview) {
            toast("info", i18nTV("\u27E60\u27E7\nXray \u0631\u0648\u06CC \u0627\u06CC\u0646 \u0645\u0627\u0634\u06CC\u0646 \u0646\u0635\u0628 \u0646\u06CC\u0633\u062A\u061B \u0641\u0642\u0637 \u06A9\u0627\u0646\u0641\u06CC\u06AF \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.", ok));
        }
        else {
            toast("ok", ok);
        }
        // فوراً + با چند تأخیر، رویدادهای همین عملیات را بی‌صدا مصرف کن.
        drain(0);
        setTimeout(() => drain(0), 1200);
        setTimeout(() => drain(0), 3500);
    }, [toast, drain]);
    const poll = useCallback(async () => {
        if (busy.current || document.hidden)
            return;
        busy.current = true;
        try {
            const stored = lastId.current ?? readSeen();
            const r = await getAlertsAction(stored ?? 0);
            if (!r.ok || !r.data)
                return;
            const d: AlertsData = r.data;
            setPending(d.pending);
            rememberFeed(d.recent, d.pending.length);
            if (lastId.current === null && stored === null) {
                // اولین بار در این مرورگر: رویدادهای قدیمی نمایش داده نمی‌شوند.
                lastId.current = d.maxId;
                writeSeen(d.maxId);
                return;
            }
            const cur = Math.max(lastId.current ?? 0, stored ?? 0);
            const fresh = d.events.filter((e) => e.id > cur);
            const silent = Date.now() - lastNotifyAt.current < SILENT_MS || Date.now() < readQuiet();
            if (fresh.length > 0 && !silent) {
                if (fresh.length === 1) {
                    const e = fresh[0];
                    toast(kindOf(e.level), `${e.scope ? `[${e.scope}] ` : ""}${runtimeT(e.message)}`);
                }
                else {
                    const maxKind: Kind = fresh.some((e) => e.level === "error")
                        ? "error"
                        : fresh.some((e) => e.level === "warn")
                            ? "warn"
                            : fresh.some((e) => e.level === "ok")
                                ? "ok"
                                : "info";
                    toast(maxKind, i18nTV("\u27E60\u27E7 \u0631\u0648\u06CC\u062F\u0627\u062F \u062C\u062F\u06CC\u062F", fresh.length));
                }
                if (notifPermRef.current === "granted") {
                    for (const e of fresh.slice(0, 3)) {
                        void showBrowserNotification(
                            `WinNet Tunnel${e.scope ? ` · ${e.scope}` : ""}`,
                            runtimeT(e.message),
                            `winnet-${e.id}`,
                        );
                    }
                }
            }
            const next = Math.max(cur, d.maxId);
            lastId.current = next;
            writeSeen(next);
        }
        catch {
            /* ignore */
        }
        finally {
            busy.current = false;
        }
    }, [toast, rememberFeed]);
    useEffect(() => {
        if (onLogin)
            return;
        void poll();
        const t = setInterval(poll, POLL_MS);
        const vis = () => !document.hidden && void poll();
        document.addEventListener("visibilitychange", vis);
        return () => {
            clearInterval(t);
            document.removeEventListener("visibilitychange", vis);
        };
    }, [onLogin, poll]);
    async function approve(id: string) {
        setActing(id);
        try {
            const r = await approveAlertAction(id);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nT("\u062A\u063A\u06CC\u06CC\u0631 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F"));
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setActing(null);
            void poll();
        }
    }
    async function reject(id: string) {
        setActing(id);
        try {
            await rejectAlertAction(id);
            toast("info", i18nT("\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0631\u062F \u0634\u062F."));
        }
        finally {
            setActing(null);
            void poll();
        }
    }
    function hide(id: string) {
        setHidden((s) => new Set(s).add(id));
    }
    const visible = pending.filter((p) => !hidden.has(p.id) && !onLogin);
    function close(v: boolean) {
        dlg?.resolve(v);
        setDlg(null);
    }
    return (<UICtx.Provider value={{ toast, confirm, notify, feed, pending, unread, markRead, approvePending: (id) => void approve(id), rejectPending: (id) => void reject(id), notifPerm, enableBrowserNotif }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {visible.map((p) => (<SuggestCard key={p.id} p={p} busy={acting === p.id} onApprove={() => approve(p.id)} onReject={() => reject(p.id)} onHide={() => hide(p.id)}/>))}
        {toasts.map((t) => (<ToastCard key={t.id} t={t} onClose={() => dismiss(t.id)}/>))}
      </div>
      {dlg && (<div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <div className="glass modal p-6">
            <h3 className="text-lg font-bold">{dlg.title}</h3>
            {dlg.body && (<div className="mt-2 text-sm leading-7 text-slate-400" style={{ whiteSpace: "pre-line" }}>
                {dlg.body}
              </div>)}
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn" onClick={() => close(false)}>{i18nT("\u0627\u0646\u0635\u0631\u0627\u0641")}</button>
              <button className={`btn ${dlg.danger ? "btn-danger" : "btn-primary"}`} onClick={() => close(true)} autoFocus>
                {dlg.okText ?? i18nT("\u062A\u0623\u06CC\u06CC\u062F")}
              </button>
            </div>
          </div>
        </div>)}
    </UICtx.Provider>);
}
/* ───────── Toast (تایمر با CSS؛ بدون رندر مجدد) ───────── */
function ToastCard({ t, onClose }: {
    t: ToastItem;
    onClose: () => void;
}) {
    return (<div role="status" data-leaving={t.leaving} className={`toast toast-${t.kind}`} onClick={onClose}>
      <div className="toast-body">
        <span className="toast-icon">
          <Icon name={KIND_ICON[t.kind]} size={16}/>
        </span>
        <div className="toast-text" style={{ whiteSpace: "pre-line" }}>{t.text}</div>
        <span className="toast-x" aria-label={i18nT("\u0628\u0633\u062A\u0646")}>
          <Icon name="x" size={14}/>
        </span>
      </div>
      <div className="toast-bar" style={{ animationDuration: `${t.ms}ms` }} onAnimationEnd={onClose}/>
    </div>);
}
/* ───────── Suggestion (پیشنهاد سوئیچ) ───────── */
function SuggestCard({ p, busy, onApprove, onReject, onHide }: {
    p: Pending;
    busy: boolean;
    onApprove: () => void;
    onReject: () => void;
    onHide: () => void;
}) {
    return (<div role="alertdialog" className="toast toast-warn">
      <div className="toast-body">
        <span className="toast-icon">
          <Icon name="bolt" size={16}/>
        </span>
        <div className="min-w-0 flex-1">
          <div className="pt-0.5 text-[0.88rem] font-bold text-slate-100">{runtimeT(p.title)}</div>
          <div className="mt-1 text-[0.82rem] leading-7 text-slate-300">{runtimeT(p.body)}</div>
          <div className="mt-3 flex justify-end gap-2">
            <button className="btn btn-sm" disabled={busy} onClick={onReject}>{i18nT("\u0631\u062F")}</button>
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={onApprove}>{i18nT("\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0633\u0648\u0626\u06CC\u0686")}</button>
          </div>
        </div>
        <button className="toast-x" onClick={onHide} aria-label={i18nT("\u0628\u0633\u062A\u0646")}>
          <Icon name="x" size={14}/>
        </button>
      </div>
      <div className="toast-bar" style={{ animationDuration: `${SUGGEST_MS}ms`, animationPlayState: busy ? "paused" : undefined }} onAnimationEnd={onHide}/>
    </div>);
}
/* ───────── Small shared pieces ───────── */
export function Switch({ checked, onChange, disabled, label }: {
    checked: boolean;
    onChange: (v: boolean) => void;
    disabled?: boolean;
    label?: string;
}) {
    return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="switch" onClick={() => onChange(!checked)}/>;
}
export function Spinner({ size = 16 }: {
    size?: number;
}) {
    return (<svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3"/>
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/>
    </svg>);
}
export function Modal({ open, onClose, title, children, wide }: {
    open: boolean;
    onClose: () => void;
    title: string;
    children: ReactNode;
    wide?: boolean;
}) {
    useEffect(() => {
        if (!open)
            return;
        const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", h);
        return () => window.removeEventListener("keydown", h);
    }, [open, onClose]);
    if (!open)
        return null;
    return (<div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass modal p-6" style={wide ? { width: "min(100%, 680px)" } : undefined}>
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-bold">{title}</h3>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label={i18nT("\u0628\u0633\u062A\u0646")}><Icon name="x"/></button>
        </div>
        {children}
      </div>
    </div>);
}
export function CopyButton({ text, label = i18nT("\u06A9\u067E\u06CC"), small = true }: {
    text: string;
    label?: string;
    small?: boolean;
}) {
    const { toast } = useUI();
    async function copy() {
        try {
            await navigator.clipboard.writeText(text);
        }
        catch {
            const t = document.createElement("textarea");
            t.value = text;
            document.body.appendChild(t);
            t.select();
            document.execCommand("copy");
            t.remove();
        }
        toast("ok", i18nT("\u06A9\u067E\u06CC \u0634\u062F"), 1600);
    }
    return (<button type="button" onClick={copy} className={`btn ${small ? "btn-sm" : ""}`}>
      <Icon name="copy" size={15}/> {label}
    </button>);
}
export function Field({ label, hint, children }: {
    label: string;
    hint?: ReactNode;
    children: ReactNode;
}) {
    return (<label className="block">
      <span className="mb-1.5 block text-[0.8rem] font-medium text-slate-300">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs leading-6 text-slate-500">{hint}</span>}
    </label>);
}
export function PageHeader({ title, subtitle, actions }: {
    title: string;
    subtitle?: string;
    actions?: ReactNode;
}) {
    return (<div className="page-head">
      <div className="min-w-0">
        <div className="page-head-kicker">WinNet Tunnel</div>
        <h1 className="page-head-title">{title}</h1>
        {subtitle && <p className="page-head-sub">{subtitle}</p>}
      </div>
      {actions && <div className="page-head-actions">{actions}</div>}
    </div>);
}
export function Empty({ icon, title, body, action }: {
    icon: string;
    title: string;
    body?: string;
    action?: ReactNode;
}) {
    return (<div className="glass flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl border border-white/10 bg-white/5 text-cyan-300">
        <Icon name={icon} size={26}/>
      </div>
      <h3 className="font-bold">{title}</h3>
      {body && <p className="mt-1.5 max-w-sm text-sm leading-7 text-slate-400">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>);
}
export function fmtBytes(n: number): string {
    if (!n)
        return "0 B";
    const u = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
export function timeAgo(iso: string | number): string {
    const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 10)
        return i18nT("\u0647\u0645\u200C\u0627\u06A9\u0646\u0648\u0646");
    if (s < 60)
        return i18nTV("\u27E60\u27E7 \u062B\u0627\u0646\u06CC\u0647 \u067E\u06CC\u0634", s);
    if (s < 3600)
        return i18nTV("\u27E60\u27E7 \u062F\u0642\u06CC\u0642\u0647 \u067E\u06CC\u0634", Math.floor(s / 60));
    if (s < 86400)
        return i18nTV("\u27E60\u27E7 \u0633\u0627\u0639\u062A \u067E\u06CC\u0634", Math.floor(s / 3600));
    return i18nTV("\u27E60\u27E7 \u0631\u0648\u0632 \u067E\u06CC\u0634", Math.floor(s / 86400));
}