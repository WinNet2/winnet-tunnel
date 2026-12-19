"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { applyAction, headerStatusAction, logoutAction, serviceControlAction } from "@/app/actions";
import { Icon, Logo, Spinner, useUI } from "./ui";
import LangToggle from "./LangToggle";
import NotificationBell from "./NotificationBell";
import { i18nT, type UiLang } from "@/lib/i18n";
import { formatUptime, type HeaderUptime } from "@/lib/header-status";

type Role = "iran" | "kharej";
type Group = "main" | "network" | "system";
interface NavItem { href: string; icon: string; roles: Role[]; group: Group; fa: string; en: string }

const NAV: NavItem[] = [
  { href: "/", icon: "dashboard", roles: ["iran", "kharej"], group: "main", fa: "داشبورد", en: "Dashboard" },
  { href: "/tunnel", icon: "tunnel", roles: ["iran"], group: "network", fa: "تنظیمات تانل", en: "Tunnel settings" },
  { href: "/nodes", icon: "nodes", roles: ["iran"], group: "network", fa: "لوکیشن‌ها", en: "Locations" },
  { href: "/tunnel", icon: "link", roles: ["kharej"], group: "network", fa: "اتصال بریج", en: "Bridge connection" },
  { href: "/clean-ips", icon: "shield", roles: ["kharej"], group: "network", fa: "اسکنر آی‌پی", en: "Clean-IP scanner" },
  { href: "/exits", icon: "globe", roles: ["kharej"], group: "network", fa: "سایفون و Tor", en: "SOCKS & Tor" },
  { href: "/outbounds", icon: "link", roles: ["kharej"], group: "network", fa: "اوتباندها", en: "Outbounds" },
  { href: "/routing", icon: "forward", roles: ["kharej"], group: "network", fa: "روتینگ", en: "Routing" },
  { href: "/forwards", icon: "forward", roles: ["iran"], group: "network", fa: "فوروارد پورت", en: "Port forwarding" },
  { href: "/service", icon: "service", roles: ["iran", "kharej"], group: "system", fa: "سرویس و لاگ", en: "Service & logs" },
  { href: "/account", icon: "user", roles: ["iran", "kharej"], group: "system", fa: "حساب کاربری", en: "Account" },
];

const COPY = {
  fa: {
    tagline: "کنترل‌پنل تانل معکوس", groups: { main: "نمای کلی", network: "شبکه", system: "سیستم" } as Record<Group, string>,
    portal: "پورتال · ایران", bridge: "بریج · خارج", admin: "مدیر", more: "بیشتر", menu: "منو", close: "بستن",
    allSections: "همه‌ی بخش‌ها", language: "زبان", install: "نصب اپلیکیشن", installHint: "تمام‌صفحه، مثل یک اپ",
    logout: "خروج", appMode: "حالت اپلیکیشن", openMenu: "باز کردن منوی بیشتر",
  },
  en: {
    tagline: "Reverse tunnel control", groups: { main: "Overview", network: "Network", system: "System" } as Record<Group, string>,
    portal: "Portal · Iran", bridge: "Bridge · Foreign", admin: "Admin", more: "More", menu: "Menu", close: "Close",
    allSections: "All sections", language: "Language", install: "Install app", installHint: "Full-screen, app-like",
    logout: "Sign out", appMode: "App mode", openMenu: "Open more menu",
  },
} as const;

/** Uptime readable for a professional live header: 12d 04h 07m / 04h 07m / 07m 12s. */
function formatUptimeLong(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  const total = Math.max(0, Math.floor(sec));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${p(h)}h ${p(m)}m`;
  if (h > 0) return `${p(h)}h ${p(m)}m`;
  if (m > 0) return `${p(m)}m ${p(s)}s`;
  return `${s}s`;
}

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export default function Shell({ role, username, serverName, lang, uptime: initialUptime, children }: {
  role: Role;
  username: string;
  serverName: string;
  lang: UiLang;
  uptime?: HeaderUptime;
  children: ReactNode;
}) {
  const path = usePathname() ?? "/";
  const router = useRouter();
  const { notify, toast } = useUI();
  const [open, setOpen] = useState(false);
  const [installEvt, setInstallEvt] = useState<InstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [xraySec, setXraySec] = useState<number | null>(initialUptime?.xraySec ?? null);
  const [osSec, setOsSec] = useState<number | null>(initialUptime?.osSec ?? null);
  const [headBusy, setHeadBusy] = useState<"reapply" | "restart" | null>(null);
  const c = COPY[lang];

  const items = useMemo(() => NAV.filter((i) => i.roles.includes(role)), [role]);
  const primary = useMemo(() => {
    const hrefs = role === "iran" ? ["/", "/tunnel", "/nodes", "/service"] : ["/", "/tunnel", "/clean-ips", "/outbounds"];
    return items.filter((i) => hrefs.includes(i.href));
  }, [items, role]);
  const active = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(h + "/"));
  const current = [...items].sort((a, b) => b.href.length - a.href.length).find((i) => active(i.href));
  const title = current ? current[lang] : "WinNet Tunnel";
  const groups: Group[] = ["main", "network", "system"];

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [path]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setXraySec(initialUptime?.xraySec ?? null);
    setOsSec(initialUptime?.osSec ?? null);
  }, [initialUptime?.xraySec, initialUptime?.osSec]);

  useEffect(() => {
    const tick = setInterval(() => {
      setXraySec((v) => (v === null ? null : v + 1));
      setOsSec((v) => (v === null ? null : v + 1));
    }, 1000);
    const poll = setInterval(() => {
      void headerStatusAction().then((r) => {
        if (r.ok && r.data) {
          setXraySec(r.data.xraySec);
          setOsSec(r.data.osSec);
        }
      }).catch(() => undefined);
    }, 30000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, []);

  async function headerServiceAction(kind: "reapply" | "restart") {
    if (headBusy) return;
    setHeadBusy(kind);
    try {
      const r = kind === "reapply" ? await applyAction() : await serviceControlAction("restart");
      notify(r);
      const st = await headerStatusAction().catch(() => null);
      if (st?.ok && st.data) {
        setXraySec(st.data.xraySec);
        setOsSec(st.data.osSec);
      }
      router.refresh();
    }
    catch {
      toast("error", i18nT("ارتباط با سرور برقرار نشد."));
    }
    finally {
      setHeadBusy(null);
    }
  }

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvt(e as InstallPromptEvent); };
    const onInstalled = () => { setInstallEvt(null); setStandalone(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const isStandalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStandalone(isStandalone);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);

  async function logout() {
    await logoutAction();
    router.replace("/login");
    router.refresh();
  }

  async function install() {
    if (!installEvt) return;
    await installEvt.prompt();
    try { await installEvt.userChoice; } catch { /* dismissed */ }
    setInstallEvt(null);
    setOpen(false);
  }

  const roleLabel = role === "iran" ? c.portal : c.bridge;

  const brand = (
    <Link href="/" className="app-brand" aria-label="WinNet Tunnel">
      <Logo size={38} />
      <span className="min-w-0">
        <span className="app-brand-name block"><span className="gradient-text">WinNet</span> Tunnel</span>
        <span className="app-brand-sub block">{serverName || c.tagline}</span>
      </span>
    </Link>
  );

  const nav = (
    <nav className="app-nav" aria-label={lang === "fa" ? "بخش‌های پنل" : "Panel sections"}>
      {groups.map((g) => {
        const gi = items.filter((i) => i.group === g);
        if (!gi.length) return null;
        return (
          <div key={g} className="app-nav-group">
            <div className="app-nav-label">{c.groups[g]}</div>
            {gi.map((i) => (
              <Link key={i.href + i.en} href={i.href} className="app-nav-link" data-active={active(i.href)} onClick={() => setOpen(false)}>
                <Icon name={i.icon} size={18} />
                <span>{i[lang]}</span>
              </Link>
            ))}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="app-shell" data-lang={lang}>
      <aside className="app-sidebar">
        {brand}
        <div className="app-role-chip"><span className={`dot ${role === "iran" ? "text-cyan-300" : "text-violet-300"}`} />{roleLabel}</div>
        {nav}
        <div className="app-sidebar-foot">
          {installEvt && !standalone && (
            <button type="button" className="btn btn-sm app-install-btn" onClick={() => void install()}>
              <Icon name="download" size={15} /> {c.install}
            </button>
          )}
          <div className="app-lang-row"><span>{c.language}</span><LangToggle lang={lang} /></div>
          <div className="app-user">
            <div className="app-avatar">{username.slice(0, 1).toUpperCase()}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium" dir="ltr">{username}</div>
              <div className="text-[0.7rem] text-slate-500">{c.admin}</div>
            </div>
            <button type="button" onClick={() => void logout()} className="btn btn-ghost btn-sm btn-icon text-slate-400 hover:text-rose-300" aria-label={c.logout} title={c.logout}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>

      <header className="app-topbar">
        <div className="app-topbar-inner">
          <div className="app-mobile-head">{brand}</div>
          <div className="app-desktop-title">
            <span className="app-desktop-kicker">WinNet Tunnel</span>
            <span className="app-desktop-page">{title}</span>
          </div>
          <div className="app-topbar-actions">
            <span className="core-uptime" dir="ltr" aria-label="Core uptime" title={`Core uptime — Xray: ${formatUptimeLong(xraySec)} · OS: ${formatUptimeLong(osSec)}`}>
              <span className="core-uptime-badge">
                <span className="core-uptime-pulse" aria-hidden="true"/>
                <span className="core-uptime-kicker">CORE</span>
              </span>
              <span className="core-uptime-item">
                <span className="core-uptime-label">Xray</span>
                <span className="core-uptime-value">
                  <span className="core-uptime-long">{formatUptimeLong(xraySec)}</span>
                  <span className="core-uptime-short">{formatUptime(xraySec)}</span>
                </span>
              </span>
              <span className="core-uptime-divider" aria-hidden="true"/>
              <span className="core-uptime-item">
                <span className="core-uptime-label">OS</span>
                <span className="core-uptime-value">
                  <span className="core-uptime-long">{formatUptimeLong(osSec)}</span>
                  <span className="core-uptime-short">{formatUptime(osSec)}</span>
                </span>
              </span>
            </span>
            <button type="button" className="app-head-btn" disabled={!!headBusy} onClick={() => void headerServiceAction("reapply")}
              aria-label={i18nT("اعمال مجدد")} title={i18nT("اعمال مجدد")}>
              {headBusy === "reapply" ? <Spinner size={13}/> : <Icon name="bolt" size={15}/>}
              <span className="app-head-btn-label">{i18nT("اعمال مجدد")}</span>
            </button>
            <button type="button" className="app-head-btn" disabled={!!headBusy} onClick={() => void headerServiceAction("restart")}
              aria-label={i18nT("اعمال و ری‌استارت")} title={i18nT("اعمال و ری‌استارت")}>
              {headBusy === "restart" ? <Spinner size={13}/> : <Icon name="refresh" size={15}/>}
              <span className="app-head-btn-label">{i18nT("اعمال و ری‌استارت")}</span>
            </button>
            <NotificationBell />
            <span className="app-role-chip app-role-top"><span className={`dot ${role === "iran" ? "text-cyan-300" : "text-violet-300"}`} />{roleLabel}</span>
            <LangToggle lang={lang} className="app-lang-top" />
          </div>
        </div>
      </header>

      <div className="app-main">
        <main className="app-content">{children}</main>
      </div>

      <nav className="mobile-tabs" aria-label={lang === "fa" ? "ناوبری موبایل" : "Mobile navigation"}>
        {primary.map((i) => (
          <Link key={i.href} href={i.href} className="mobile-tab" data-active={active(i.href)}>
            <Icon name={i.icon} size={20} />
            <span>{i[lang]}</span>
          </Link>
        ))}
        <button type="button" className="mobile-tab mobile-tab-more" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label={c.openMenu}>
          <Icon name="more" size={20} />
          <span>{c.more}</span>
        </button>
      </nav>

      {open && (
        <div className="mobile-sheet-layer" role="presentation" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <section className="mobile-sheet" role="dialog" aria-modal="true" aria-label={c.allSections}>
            <div className="mobile-sheet-handle" aria-hidden />
            <div className="mobile-sheet-head">
              <div className="flex items-center gap-3">
                <div className="app-avatar">{username.slice(0, 1).toUpperCase()}</div>
                <div>
                  <div className="font-semibold" dir="ltr">{username}</div>
                  <div className="text-xs text-slate-500">{roleLabel}</div>
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setOpen(false)} aria-label={c.close}><Icon name="x" size={18} /></button>
            </div>
            <div className="mobile-sheet-scroll">
              {nav}
              <div className="mobile-sheet-actions">
                {installEvt && !standalone && (
                  <button type="button" className="btn btn-sm app-install-btn" onClick={() => void install()}><Icon name="download" size={15} /> {c.install}</button>
                )}
                <div className="app-lang-row"><span>{c.language}</span><LangToggle lang={lang} /></div>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => void logout()}><Icon name="logout" size={15} /> {c.logout}</button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
