"use client";

import { useState } from "react";
import { loginAction, setupAction } from "@/app/actions";
import { Icon, Spinner, useUI } from "@/components/ui";

const FEATURES = [
  { icon: "tunnel", title: "تانل ریورس CDN", text: "WS / HTTPUpgrade / XHTTP · آروان و کلادفلر" },
  { icon: "nodes", title: "مانیتورینگ و بالانسینگ", text: "پایش مستمر · پیشنهاد هوشمند مسیر" },
  { icon: "globe", title: "خروجی سایفون و Tor", text: "اتصال لوکیشن‌ها از طریق سایفون و Tor" },
  { icon: "service", title: "مدیریت یکپارچه", text: "یک ماینر، ایران است؛ هر سرور دیگر بریج" },
  { icon: "shield", title: "امنیت و پایداری", text: "اتصال امن · بازیابی خودکار · سبک و سریع" },
];

/** Secret entry path is kept in a readable cookie by the server gate. */
function panelBase(): string {
  const m = document.cookie.match(/(?:^|;\s*)wn_path=([A-Za-z0-9]{6,64})/);
  return m ? `/${m[1]}` : "";
}

export default function LoginForm({ setup }: { setup: boolean }) {
  const { toast } = useUI();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [p2, setP2] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (setup && p !== p2) return toast("error", "رمز عبور و تکرار آن یکسان نیست.");
    setBusy(true);
    try {
      const r = setup ? await setupAction(u, p) : await loginAction(u, p, needTotp ? code : undefined);
      if (!r.ok) {
        if (!setup && r.needTotp) setNeedTotp(true);
        return toast("error", r.error ?? "ورود ناموفق بود");
      }
      toast("ok", setup ? "حساب مدیر ساخته شد" : "خوش آمدید", 1500);
      window.location.replace(`${panelBase()}/`);
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-orb login-orb-a" />
      <div className="login-orb login-orb-b" />
      <div className="login-grid-bg" />

      <section className="login-card" dir="ltr" aria-label="WinNet Tunnel">
        <div className="login-pane" dir="rtl">
          <div className="login-form-wrap">
            <h1 className="login-heading">ورود به پنل</h1>
            <p className="login-subheading">برای ادامه، حساب مدیر وارد شوید</p>

            <form onSubmit={submit} className="mt-9 space-y-5">
              <label className="block">
                <span className="login-label">نام کاربری</span>
                <div className="login-input-wrap">
                  <Icon name="user" size={17} className="login-input-icon" />
                  <input className="login-input" dir="ltr" placeholder="admin" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} required autoFocus />
                </div>
              </label>

              <label className="block">
                <span className="login-label">رمز عبور</span>
                <div className="login-input-wrap">
                  <Icon name="key" size={17} className="login-input-icon" />
                  <input className="login-input" dir="ltr" type="password" placeholder="••••••••" autoComplete={setup ? "new-password" : "current-password"} value={p} onChange={(e) => setP(e.target.value)} required />
                </div>
              </label>

              {setup && (
                <label className="block">
                  <span className="login-label">تکرار رمز عبور</span>
                  <div className="login-input-wrap">
                    <Icon name="shield" size={17} className="login-input-icon" />
                    <input className="login-input" dir="ltr" type="password" placeholder="••••••••" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} required />
                  </div>
                </label>
              )}

              {!setup && needTotp && (
                <label className="block">
                  <span className="login-label">کد تأیید دو مرحله‌ای</span>
                  <div className="login-input-wrap">
                    <Icon name="shield" size={17} className="login-input-icon" />
                    <input
                      className="login-input"
                      dir="ltr"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      maxLength={6}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      required
                      autoFocus
                    />
                  </div>
                </label>
              )}

              <button type="submit" className="login-button" disabled={busy}>
                {busy ? <Spinner size={18} /> : <span>{setup ? "ساخت حساب و ورود" : "ورود"}</span>}
                {!busy && <Icon name="forward" size={18} />}
              </button>
            </form>

            <div className="login-footnote">WinNet Tunnel Panel</div>
          </div>
        </div>

        <div className="login-showcase" dir="rtl">
          <div className="showcase-glow" />
          <div className="showcase-content">
            <div className="mb-8 flex items-center gap-3.5">
              <div className="brand-mark">W</div>
              <div>
                <div className="brand-name" dir="ltr">WinNet Tunnel</div>
                <div className="brand-caption">پنل مدیریت تانل</div>
              </div>
            </div>

            <h2 className="showcase-title">
              تانل شما، مدیریت‌شده،
              <br />
              <span>پایدار و سریع.</span>
            </h2>
            <p className="showcase-description">
              زیرساخت شبکه‌تان را هوشمندانه مدیریت کنید؛ از تانل و مسیرهای CDN تا مانیتورینگ و اتصال چند لوکیشن.
            </p>

            <div className="mt-7 space-y-2.5">
              {FEATURES.map((f) => (
                <div key={f.icon + f.title} className="feature-row">
                  <div className="feature-icon"><Icon name={f.icon} size={20} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="feature-title">{f.title}</div>
                    <div className="feature-text">{f.text}</div>
                  </div>
                  <Icon name="forward" size={17} className="feature-arrow" />
                </div>
              ))}
            </div>
          </div>
          <div className="showcase-footer">نسخه ۲ · مبتنی بر Xray Core</div>
        </div>
      </section>

      <div className="login-bottom" dir="rtl">
        <span>© WinNet Tunnel</span>
      </div>
    </main>
  );
}
