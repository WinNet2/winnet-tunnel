"use client";

import { useEffect, useRef, useState } from "react";
import { i18nT } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { Icon, timeAgo, useUI } from "./ui";

/** Global notification centre in the app header: works on every panel page. */
export default function NotificationBell() {
  const { feed, pending, unread, markRead, approvePending, rejectPending, notifPerm, enableBrowserNotif } = useUI();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="notif-wrap" ref={ref}>
      <button
        type="button"
        className="notif-btn"
        aria-label={i18nT("اعلان‌ها")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={i18nT("اعلان‌ها")}
        onClick={() => { if (!open) markRead(); setOpen((v) => !v); }}
      >
        <Icon name="bell" size={18} />
        {unread > 0 && <span className="notif-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <section className="notif-pop" role="dialog" aria-label={i18nT("اعلان‌ها")}>
          <header className="notif-head">
            <div>
              <div className="notif-title">{i18nT("اعلان‌ها")}</div>
              <div className="notif-sub">{i18nT("همه‌ی رویدادها، در همه‌ی صفحه‌ها")}</div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setOpen(false)} aria-label={i18nT("بستن")}>
              <Icon name="x" size={16} />
            </button>
          </header>

          <div className="notif-browser">
            {notifPerm === "unsupported" ? (
              <span>{i18nT("این مرورگر از اعلان وب پشتیبانی نمی‌کند.")}</span>
            ) : notifPerm === "granted" ? (
              <span className="notif-browser-on"><Icon name="check" size={13} /> {i18nT("اعلان مرورگر فعال است")}</span>
            ) : notifPerm === "denied" ? (
              <span>{i18nT("اعلان مرورگر بسته است؛ از تنظیمات مرورگر اجازه دهید.")}</span>
            ) : (
              <>
                <span>{i18nT("اعلان ویندوز و گوشی را فعال کنید")}</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void enableBrowserNotif()}>
                  {i18nT("فعال‌سازی اعلان مرورگر")}
                </button>
              </>
            )}
          </div>

          <div className="notif-scroll">
            {pending.length > 0 && (
              <div className="notif-pending">
                <div className="notif-section-label">{i18nT("پیشنهادهای منتظر تأیید")}</div>
                {pending.map((p) => (
                  <div className="notif-suggest" key={p.id}>
                    <div className="notif-suggest-title">{runtimeT(p.title)}</div>
                    <div className="notif-suggest-body">{runtimeT(p.body)}</div>
                    <div className="notif-suggest-actions">
                      <button type="button" className="btn btn-sm" onClick={() => rejectPending(p.id)}>{i18nT("رد")}</button>
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => approvePending(p.id)}>{i18nT("تأیید و سوئیچ")}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {feed.length === 0 && pending.length === 0 && (
              <div className="notif-empty">
                <Icon name="bell" size={20} />
                <span>{i18nT("هنوز اعلانی ثبت نشده است.")}</span>
              </div>
            )}

            {feed.map((e) => (
              <div className="notif-item" key={e.id}>
                <span className={`notif-dot ${e.level === "error" ? "is-error" : e.level === "warn" ? "is-warn" : e.level === "ok" ? "is-ok" : "is-info"}`} />
                <div className="min-w-0 flex-1">
                  <div className="notif-msg" dir="auto">{runtimeT(e.message)}</div>
                  <div className="notif-meta">
                    <span className="notif-scope">{e.scope}</span>
                    <span>{timeAgo(e.at)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <footer className="notif-foot">
            <span>{i18nT("اعلان‌های جدید همین‌جا و در بالای صفحه نمایش داده می‌شوند.")}</span>
          </footer>
        </section>
      )}
    </div>
  );
}
