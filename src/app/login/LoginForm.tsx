"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, type FormEvent } from "react";
import { loginAction, setupAction } from "@/app/actions";
import { Icon, Logo, Spinner, useUI } from "@/components/ui";
import LangToggle from "@/components/LangToggle";
import type { UiLang } from "@/lib/i18n";

const FEATURE_ICONS = ["tunnel", "nodes", "globe", "service", "shield"];

const COPY = {
  fa: {
    heroTop: "تانل شما، مدیریت‌شده،",
    heroAccent: "پایدار و سریع.",
    lead: "زیرساخت شبکه‌تان را هوشمندانه مدیریت کنید؛ از تانل و مسیرهای CDN تا مانیتورینگ و اتصال چند لوکیشن.",
    brandCaption: "پنل مدیریت تانل",
    eyebrow: "ساخته‌شده روی Xray Core",
    signIn: "ورود به پنل",
    signInSub: "برای ادامه، حساب مدیر را وارد کنید",
    setupHeading: "ساخت حساب مدیر",
    setupSub: "اولین بار است؟ حساب مدیر پنل را بسازید.",
    username: "نام کاربری",
    password: "رمز عبور",
    confirm: "تکرار رمز عبور",
    totp: "کد تأیید دو مرحله‌ای",
    submit: "ورود",
    submitSetup: "ساخت حساب و ورود",
    security: "اتصال امن · نشست مدیریت‌شده · پشتیبانی از 2FA",
    mismatch: "رمز عبور و تکرار آن یکسان نیست.",
    welcome: "خوش آمدید",
    created: "حساب مدیر ساخته شد",
    failed: "ورود ناموفق بود",
    conn: "ارتباط با سرور برقرار نشد.",
    footer: "WinNet Tunnel Panel · Xray Core",
    show: "نمایش رمز",
    hide: "پنهان کردن رمز",
    features: [
      { title: "تانل ریورس CDN", text: "WS / HTTPUpgrade / XHTTP · آروان و کلادفلر" },
      { title: "مانیتورینگ و بالانسینگ", text: "پایش مستمر · پیشنهاد هوشمند مسیر" },
      { title: "خروجی سایفون و Tor", text: "اتصال لوکیشن‌ها از طریق سایفون و Tor" },
      { title: "مدیریت یکپارچه", text: "یک پنل ایران؛ هر سرور دیگر بریج" },
      { title: "امنیت و پایداری", text: "اتصال امن · بازیابی خودکار · سبک و سریع" },
    ],
  },
  en: {
    heroTop: "Your tunnel, managed,",
    heroAccent: "stable and fast.",
    lead: "Manage your network infrastructure intelligently — from tunnels and CDN paths to monitoring and multi-location connectivity.",
    brandCaption: "Tunnel management panel",
    eyebrow: "Built on Xray Core",
    signIn: "Sign in to the panel",
    signInSub: "Continue with your admin account",
    setupHeading: "Create the admin account",
    setupSub: "First time here? Set up the panel administrator.",
    username: "Username",
    password: "Password",
    confirm: "Confirm password",
    totp: "Two-factor code",
    submit: "Sign in",
    submitSetup: "Create account & sign in",
    security: "Secure transport · Managed sessions · 2FA ready",
    mismatch: "The passwords do not match.",
    welcome: "Welcome back",
    created: "Admin account created",
    failed: "Sign in failed",
    conn: "Could not reach the server.",
    footer: "WinNet Tunnel Panel · Xray Core",
    show: "Show password",
    hide: "Hide password",
    features: [
      { title: "CDN reverse tunnel", text: "WS / HTTPUpgrade / XHTTP · Arvan & Cloudflare" },
      { title: "Monitoring & balancing", text: "Continuous probes · smart path switching" },
      { title: "SOCKS & Tor exits", text: "Route locations through SOCKS5 and Tor" },
      { title: "Unified control", text: "One Iran panel; every other server is a bridge" },
      { title: "Security & uptime", text: "Secure transport · automatic recovery · lightweight" },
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
      // Let the Server Action response finish committing its cookie and any
      // action RSC payload before the single full navigation to the secret path.
      await new Promise((resolve) => window.setTimeout(resolve, 80));
      window.location.replace(`${panelBase()}/`);
    } catch (e) {
      unstable_rethrow(e);
      toast("error", c.conn);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-orb auth-orb-a" aria-hidden />
      <div className="auth-orb auth-orb-b" aria-hidden />
      <div className="auth-grid" aria-hidden />

      <div className="auth-top">
        <LangToggle lang={lang} />
      </div>

      <section className="auth-card" aria-label="WinNet Tunnel">
        <div className="auth-pane">
          <div className="auth-form-wrap">
            <div className="auth-mobile-brand">
              <Logo size={34} />
              <div>
                <div className="auth-brand-name"><span className="gradient-text">WinNet</span> Tunnel</div>
                <div className="auth-brand-sub">{c.brandCaption}</div>
              </div>
            </div>

            <div className="auth-eyebrow"><span className="auth-eyebrow-dot" />{c.eyebrow}</div>
            <h1 className="auth-heading">{setup ? c.setupHeading : c.signIn}</h1>
            <p className="auth-subheading">{setup ? c.setupSub : c.signInSub}</p>

            <form onSubmit={submit} className="auth-form">
              <label className="auth-field" htmlFor="login-username">
                <span className="auth-label">{c.username}</span>
                <span className="auth-input-wrap">
                  <Icon name="user" size={17} className="auth-input-icon" />
                  <input id="login-username" className="auth-input" dir="ltr" placeholder="admin" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} required autoFocus />
                </span>
              </label>

              <label className="auth-field" htmlFor="login-password">
                <span className="auth-label">{c.password}</span>
                <span className="auth-input-wrap">
                  <Icon name="key" size={17} className="auth-input-icon" />
                  <input id="login-password" className="auth-input auth-input-pw" dir="ltr" type={showPw ? "text" : "password"} placeholder="••••••••" autoComplete={setup ? "new-password" : "current-password"} value={p} onChange={(e) => setP(e.target.value)} required />
                  {!setup && (
                    <button type="button" className="auth-pw-toggle" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? c.hide : c.show} tabIndex={-1}>
                      <Icon name="eye" size={17} />
                    </button>
                  )}
                </span>
              </label>

              {setup && (
                <label className="auth-field" htmlFor="login-confirm">
                  <span className="auth-label">{c.confirm}</span>
                  <span className="auth-input-wrap">
                    <Icon name="shield" size={17} className="auth-input-icon" />
                    <input id="login-confirm" className="auth-input" dir="ltr" type="password" placeholder="••••••••" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} required />
                  </span>
                </label>
              )}

              {!setup && needTotp && (
                <label className="auth-field" htmlFor="login-totp">
                  <span className="auth-label">{c.totp}</span>
                  <span className="auth-input-wrap">
                    <Icon name="shield" size={17} className="auth-input-icon" />
                    <input id="login-totp" className="auth-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" placeholder="123456" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required autoFocus />
                  </span>
                </label>
              )}

              <button type="submit" className="auth-submit" disabled={busy}>
                {busy ? <Spinner size={18} /> : <span>{setup ? c.submitSetup : c.submit}</span>}
                {!busy && <Icon name="forward" size={18} />}
              </button>
            </form>

            <p className="auth-security"><Icon name="shield" size={13} /> {c.security}</p>
            <div className="auth-footnote">{c.footer}</div>
          </div>
        </div>

        <aside className="auth-showcase" aria-label={c.brandCaption}>
          <div className="auth-showcase-glow" aria-hidden />
          <div className="auth-showcase-content">
            <div className="auth-showcase-brand">
              <Logo size={44} />
              <div>
                <div className="auth-showcase-name">WinNet Tunnel</div>
                <div className="auth-showcase-caption">{c.brandCaption}</div>
              </div>
            </div>

            <h2 className="auth-showcase-title">
              {c.heroTop}
              <br />
              <span>{c.heroAccent}</span>
            </h2>
            <p className="auth-showcase-lead">{c.lead}</p>

            <div className="auth-features">
              {c.features.map((f, i) => (
                <div key={f.title} className="auth-feature">
                  <span className="auth-feature-icon"><Icon name={FEATURE_ICONS[i]} size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="auth-feature-title">{f.title}</span>
                    <span className="auth-feature-text">{f.text}</span>
                  </span>
                  <Icon name="forward" size={15} className="auth-feature-arrow" />
                </div>
              ))}
            </div>
          </div>
          <div className="auth-showcase-foot">{c.footer}</div>
        </aside>
      </section>

      <footer className="auth-page-foot">© WinNet Tunnel</footer>
    </main>
  );
}
