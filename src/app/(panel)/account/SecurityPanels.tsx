"use client";

import { useState } from "react";
import {
  beginTotpSetupAction,
  confirmTotpSetupAction,
  createAdminAction,
  deleteAdminAction,
  disableTotpAction,
  getAccountSecurityAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  type AccountSecurityData,
} from "@/app/account-actions";
import { CopyButton, Field, Icon, Spinner, timeAgo, useUI } from "@/components/ui";

function Card({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <div className="glass p-5">
      <div className="mb-4 flex items-center gap-2 font-bold">
        <Icon name={icon} size={18} className="text-cyan-300" /> {title}
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

export default function SecurityPanels({ initial }: { initial: AccountSecurityData }) {
  const { toast, notify, confirm } = useUI();
  const [d, setD] = useState<AccountSecurityData>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [code, setCode] = useState("");
  const [disablePw, setDisablePw] = useState("");
  const [newUser, setNewUser] = useState("");
  const [newPass, setNewPass] = useState("");

  async function refresh() {
    const r = await getAccountSecurityAction();
    if (r.ok && r.data) setD(r.data);
  }

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    setBusy(key);
    try {
      const r = await fn();
      notify({ ok: r.ok, error: r.error }, okText);
      await refresh();
      return r.ok;
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function begin() {
    setBusy("totp-begin");
    try {
      const r = await beginTotpSetupAction();
      if (!r.ok || !r.data) return toast("error", r.error ?? "شروع فعال‌سازی ناموفق بود.");
      setSetup(r.data);
      setCode("");
    } finally {
      setBusy(null);
    }
  }

  async function confirmTotp() {
    const ok = await run("totp-confirm", () => confirmTotpSetupAction(code), "ورود دو مرحله‌ای فعال شد");
    if (ok) {
      setSetup(null);
      setCode("");
    }
  }

  async function disableTotp() {
    const ok = await run("totp-off", () => disableTotpAction(disablePw), "ورود دو مرحله‌ای غیرفعال شد");
    if (ok) setDisablePw("");
  }

  async function addAdmin() {
    const ok = await run("admin-add", () => createAdminAction(newUser, newPass), "مدیر جدید ساخته شد");
    if (ok) {
      setNewUser("");
      setNewPass("");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="ورود دو مرحله‌ای (TOTP)" icon="shield">
        {d.totpEnabled ? (
          <>
            <div className="text-sm text-slate-300">برای حساب شما فعال است؛ هنگام ورود کد ۶ رقمی اپ Authenticator خواسته می‌شود.</div>
            <Field label="رمز عبور فعلی برای غیرفعال‌سازی">
              <input className="field ltr" dir="ltr" type="password" autoComplete="current-password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
            </Field>
            <button className="btn btn-sm btn-danger" disabled={busy === "totp-off" || !disablePw} onClick={disableTotp}>
              {busy === "totp-off" ? <Spinner size={14} /> : <Icon name="shield" size={15} />} غیرفعال‌سازی
            </button>
          </>
        ) : setup ? (
          <>
            <div className="text-sm leading-7 text-slate-300">
              این کلید را در اپ Authenticator (Google Authenticator، Aegis، …) به‌صورت دستی وارد کنید، سپس کد ۶ رقمی را ثبت کنید.
            </div>
            <div className="glass-flat flex items-center justify-between gap-2 p-3">
              <code className="ltr break-all text-sm text-cyan-200" dir="ltr">{setup.secret}</code>
              <CopyButton text={setup.secret} label="کپی کلید" />
            </div>
            <a className="ltr block break-all text-xs text-cyan-300 hover:underline" dir="ltr" href={setup.url}>
              {setup.url}
            </a>
            <Field label="کد ۶ رقمی تأیید">
              <input
                className="field ltr"
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </Field>
            <div className="flex gap-2">
              <button className="btn btn-sm btn-primary" disabled={busy === "totp-confirm" || code.length !== 6} onClick={confirmTotp}>
                {busy === "totp-confirm" ? <Spinner size={14} /> : <Icon name="check" size={15} />} تأیید و فعال‌سازی
              </button>
              <button className="btn btn-sm" onClick={() => setSetup(null)}>انصراف</button>
            </div>
          </>
        ) : (
          <>
            <div className="text-sm leading-7 text-slate-400">
              با فعال‌سازی، هنگام ورود علاوه بر رمز، یک کد ۶ رقمی از اپ Authenticator هم لازم می‌شود.
            </div>
            <button className="btn btn-sm btn-primary" disabled={busy === "totp-begin"} onClick={begin}>
              {busy === "totp-begin" ? <Spinner size={14} /> : <Icon name="shield" size={15} />} فعال‌سازی ورود دو مرحله‌ای
            </button>
          </>
        )}
      </Card>

      <Card title="نشست‌های فعال" icon="user">
        <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
          {d.sessions.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="ltr font-medium text-slate-200" dir="ltr">{s.ip || "?"}</span>
                  {s.current && <span className="badge badge-ok">همین مرورگر</span>}
                </div>
                <div className="ltr mt-0.5 max-w-[18rem] truncate text-slate-500" dir="ltr" title={s.ua}>{s.ua || "—"}</div>
                <div className="mt-0.5 text-slate-500">آخرین فعالیت: {timeAgo(s.lastSeenAt)}</div>
              </div>
              {!s.current && (
                <button className="btn btn-sm btn-ghost" disabled={busy === "revoke-" + s.id} onClick={() => run("revoke-" + s.id, () => revokeSessionAction(s.id), "نشست بسته شد")}>
                  {busy === "revoke-" + s.id ? <Spinner size={12} /> : <Icon name="x" size={13} />} بستن
                </button>
              )}
            </div>
          ))}
        </div>
        <button
          className="btn btn-sm"
          disabled={busy === "revoke-others" || d.sessions.length <= 1}
          onClick={() => run("revoke-others", async () => { const r = await revokeOtherSessionsAction(); return r; }, "نشست‌های دیگر بسته شد")}
        >
          {busy === "revoke-others" ? <Spinner size={14} /> : <Icon name="logout" size={15} />} خروج از همه‌ی دستگاه‌های دیگر
        </button>
      </Card>

      <div className="lg:col-span-2">
        <Card title="مدیران پنل" icon="user">
          <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
            {d.admins.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="ltr font-medium" dir="ltr">{a.username}</span>
                  {a.self && <span className="badge badge-ok">شما</span>}
                  {a.totpEnabled && <span className="badge badge-mute">2FA</span>}
                </div>
                {!a.self && (
                  <button
                    className="btn btn-sm btn-ghost text-rose-300"
                    disabled={busy === "admin-del-" + a.id}
                    onClick={async () => {
                      if (!(await confirm({ title: `حذف مدیر «${a.username}»؟`, body: "نشست‌های او بسته می‌شود و دیگر نمی‌تواند وارد شود.", okText: "حذف", danger: true }))) return;
                      await run("admin-del-" + a.id, () => deleteAdminAction(a.id), "مدیر حذف شد");
                    }}
                  >
                    <Icon name="trash" size={14} /> حذف
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="نام کاربری مدیر جدید">
              <input className="field ltr" dir="ltr" autoComplete="off" value={newUser} onChange={(e) => setNewUser(e.target.value)} />
            </Field>
            <Field label="رمز عبور" hint="حداقل ۸ کاراکتر">
              <input className="field ltr" dir="ltr" type="password" autoComplete="new-password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
            </Field>
          </div>
          <button className="btn btn-sm btn-primary" disabled={busy === "admin-add" || !newUser || newPass.length < 8} onClick={addAdmin}>
            {busy === "admin-add" ? <Spinner size={14} /> : <Icon name="plus" size={15} />} افزودن مدیر
          </button>
        </Card>
      </div>
    </div>
  );
}
