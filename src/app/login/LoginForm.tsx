"use client";

import { useState, type FormEvent } from "react";
import { loginAction, setupAction } from "@/app/actions";
import { Icon, Logo, Spinner, useUI } from "@/components/ui";
import LangToggle from "@/components/LangToggle";
import type { UiLang } from "@/lib/i18n";

const FEATURE_ICONS = ["tunnel", "dashboard", "globe", "nodes", "shield"];

const COPY = {
  fa: {
    eyebrow: "ساخته‌شده روی Xray Core",
    titleTop: "تانل تو،",
    titleAccent: "زیر کنترل.",
    lead: "از تانل ریورس و مسیرهای CDN تا مانیتورینگ، مسیریابی و خروجی‌ها؛ همه‌چیز در یک پنل تمیز و سریع.",
    flow: "پورتال  ←  CDN  ←  بریج",
    signIn: "ورود به پنل",
    signInSub: "برای ادامه، با حساب مدیر وارد شوید.",
    setupHeading: "ساخت حساب مدیر",
    setupSub: "اولین بار است؟ حساب مدیر پنل را بسازید.",
    username: "نام کاربری",
    password: "رمز عبور",
    confirm: "تکرار رمز عبور",
    totp: "کد تأیید دو مرحله‌ای",
    submit: "ورود به پنل",
    submitSetup: "ساخت حساب و ورود",
    security: "اتصال امن · نشست مدیریت‌شده · پشتیبانی از 2FA",
    mismatch: "رمز عبور و تکرار آن یکسان نیست.",
    welcome: "خوش آمدید",
    created: "حساب مدیر ساخته شد",
    failed: "ورود ناموفق بود",
    conn: "ارتباط با سرور برقرار نشد.",
    footer: "WinNet Tunnel — کنترل تانل معکوس Xray",
    features: [
      { title: "تانل ریورس CDN", text: "WS، HTTPUpgrade و XHTTP روی آروان و کلادفلر" },
      { title: "مانیتورینگ و بالانسینگ", text: "پایش مستمر و سوئیچ هوشمند مسیر" },
      { title: "خروجی سایفون و Tor", text: "اتصال لوکیشن‌ها از طریق سایفون و Tor" },
      { title: "مدیریت یکپارچه", text: "یک پورتال؛ هر سرور دیگر یک بریج" },
      { title: "امنیت و پایداری", text: "2FA، نشست امن و بکاپ قابل بازیابی" },
    ],
  },
  en: {
    eyebrow: "Built on Xray Core",
    titleTop: "Your tunnel,",
    titleAccent: "under control.",
    lead: "From reverse tunnels and CDN paths to monitoring, routing and exits — everything in one fast, focused panel.",
    flow: "Portal  →  CDN  →  Bridge",
    signIn: "Sign in to the panel",
    signInSub: "Continue with your admin account.",
    setupHeading: "Create the admin account",
    setupSub: "First time here? Set up the panel administrator.",
    username: "Username",
    password: "Password",
    confirm: "Confirm password",
    totp: "Two-factor code",
    submit: "Sign in",
    submitSetup: "Create account & sign in",
    security: "Secure transport · Managed sessions · Optional 2FA",
    mismatch: "The passwords do not match.",
    welcome: "Welcome back",
    created: "Admin account created",
    failed: "Sign in failed",
    conn: "Could not reach the server.",
    footer: "WinNet Tunnel — Xray reverse tunnel control",
    features: [
      { title: "CDN reverse tunnel", text: "WebSocket, HTTPUpgrade & XHTTP on Arvan and Cloudflare" },
      { title: "Monitoring & balancing", text: "Continuous probes and smart path switching" },
      { title: "SOCKS & Tor exits", text: "Route locations through SOCKS5 and Tor" },
      { title: "Unified control", text: "One portal; every other server is a bridge" },
      { title: "Security & uptime", text: "2FA, managed sessions and restorable backups" },
    ],
  },
} as const;

/** Secret entry path is kept in a readable cookie by the server gate. */
function panelBase(): string {
  const m = document.cookie.match(/(?:^|;\s*)wn_path=([A-Za-z0-9]{6,64})/);
  return m ? `/${m[1]}` : "";
}

export default function LoginForm({ setup, lang }: { setup: boolean; lang: UiLang }) {
  const { toast } = useUI();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [p2, setP2] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const c = COPY[lang];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (setup && p !== p2) return toast("error", c.mismatch);
    setBusy(true);
    try {
      const r = setup ? await setupAction(u, p) : await loginAction(u, p, needTotp ? code : undefined);
      if (!r.ok) {
        if (!setup && r.needTotp) setNeedTotp(true);
        return toast("error", r.error ?? c.failed);
      }
      toast("ok", setup ? c.created : c.welcome, 1500);
      window.location.replace(`${panelBase()}/`);
    } catch {
      toast("error", c.conn);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lgn-page">
      <div className="lgn-grid" aria-hidden />
      <div className="lgn-glow lgn-glow-a" aria-hidden />
      <div className="lgn-glow lgn-glow-b" aria-hidden />

      <header className="lgn-top">
        <div className="lgn-brand">
          <Logo size={36} />
          <div>
            <div className="lgn-brand-name"><span className="gradient-text">WinNet</span> Tunnel</div>
            <div className="lgn-brand-sub">Xray reverse tunnel control</div>
          </div>
        </div>
        <LangToggle lang={lang} />
      </header>

      <main className="lgn-main">
        <section className="lgn-hero">
          <div className="lgn-eyebrow"><span className="dot dot-live text-cyan-300" />{c.eyebrow}</div>
          <h1 className="lgn-title">
            {c.titleTop}
            <br />
            <span className="lgn-gradient">{c.titleAccent}</span>
          </h1>
          <p className="lgn-lead">{c.lead}</p>
          <div className="lgn-flow" dir="ltr">{c.flow}</div>
          <div className="lgn-features">
            {c.features.map((f, i) => (
              <div className="lgn-feature" key={f.title}>
                <span className="lgn-feature-icon"><Icon name={FEATURE_ICONS[i]} size={18} /></span>
                <span className="min-w-0">
                  <span className="lgn-feature-title">{f.title}</span>
                  <span className="lgn-feature-text">{f.text}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="lgn-form-wrap" aria-label={setup ? c.setupHeading : c.signIn}>
          <div className="lgn-card">
            <div className="lgn-card-head">
              <span className="lgn-card-icon"><Icon name={setup ? "key" : "shield"} size={19} /></span>
              <div>
                <h2 className="lgn-card-title">{setup ? c.setupHeading : c.signIn}</h2>
                <p className="lgn-card-sub">{setup ? c.setupSub : c.signInSub}</p>
              </div>
            </div>

            <form onSubmit={submit} className="lgn-form">
              <label className="lgn-field" htmlFor="lgn-username">
                <span className="lgn-label">{c.username}</span>
                <span className="lgn-input-wrap">
                  <Icon name="user" size={17} className="lgn-input-icon" />
                  <input id="lgn-username" className="lgn-input" dir="ltr" placeholder="admin" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} required autoFocus />
                </span>
              </label>

              <label className="lgn-field" htmlFor="lgn-password">
                <span className="lgn-label">{c.password}</span>
                <span className="lgn-input-wrap">
                  <Icon name="key" size={17} className="lgn-input-icon" />
                  <input id="lgn-password" className="lgn-input lgn-input-pw" dir="ltr" type={showPw ? "text" : "password"} placeholder="••••••••" autoComplete={setup ? "new-password" : "current-password"} value={p} onChange={(e) => setP(e.target.value)} required />
                  {!setup && (
                    <button type="button" className="lgn-pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={lang === "fa" ? (showPw ? "پنهان کردن رمز" : "نمایش رمز") : (showPw ? "Hide password" : "Show password")} tabIndex={-1}>
                      <Icon name="eye" size={17} />
                    </button>
                  )}
                </span>
              </label>

              {setup && (
                <label className="lgn-field" htmlFor="lgn-confirm">
                  <span className="lgn-label">{c.confirm}</span>
                  <span className="lgn-input-wrap">
                    <Icon name="shield" size={17} className="lgn-input-icon" />
                    <input id="lgn-confirm" className="lgn-input" dir="ltr" type="password" placeholder="••••••••" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} required />
                  </span>
                </label>
              )}

              {!setup && needTotp && (
                <label className="lgn-field" htmlFor="lgn-totp">
                  <span className="lgn-label">{c.totp}</span>
                  <span className="lgn-input-wrap">
                    <Icon name="shield" size={17} className="lgn-input-icon" />
                    <input id="lgn-totp" className="lgn-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required autoFocus />
                  </span>
                </label>
              )}

              <button type="submit" className="lgn-submit" disabled={busy}>
                {busy ? <Spinner size={18} /> : <span>{setup ? c.submitSetup : c.submit}</span>}
                {!busy && <Icon name="forward" size={18} />}
              </button>
            </form>

            <p className="lgn-security"><Icon name="shield" size={13} /> {c.security}</p>
          </div>
        </section>
      </main>

      <footer className="lgn-foot">{c.footer}</footer>
    </div>
  );
}
