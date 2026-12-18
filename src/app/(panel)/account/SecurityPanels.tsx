"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { beginTotpSetupAction, confirmTotpSetupAction, createAdminAction, deleteAdminAction, disableTotpAction, getAccountSecurityAction, revokeOtherSessionsAction, revokeSessionAction, type AccountSecurityData, } from "@/app/account-actions";
import { CopyButton, Field, Icon, Modal, Spinner, timeAgo, useUI } from "@/components/ui";
import { encodeQr, qrSvgPath } from "@/lib/qr";
function Card({ title, icon, children }: {
    title: string;
    icon: string;
    children: React.ReactNode;
}) {
    return (<div className="glass p-5">
      <div className="mb-4 flex items-center gap-2 font-bold">
        <Icon name={icon} size={18} className="text-cyan-300"/> {title}
      </div>
      <div className="space-y-4">{children}</div>
    </div>);
}
export default function SecurityPanels({ initial }: {
    initial: AccountSecurityData;
}) {
    const { toast, notify, confirm } = useUI();
    const [d, setD] = useState<AccountSecurityData>(initial);
    const [busy, setBusy] = useState<string | null>(null);
    const [setup, setSetup] = useState<{
        secret: string;
        url: string;
    } | null>(null);
    const [code, setCode] = useState("");
    const [qrOpen, setQrOpen] = useState(false);
    const [disablePw, setDisablePw] = useState("");
    const [newUser, setNewUser] = useState("");
    const [newPass, setNewPass] = useState("");
    async function refresh() {
        const r = await getAccountSecurityAction();
        if (r.ok && r.data)
            setD(r.data);
    }
    async function run(key: string, fn: () => Promise<{
        ok: boolean;
        error?: string;
    }>, okText: string) {
        setBusy(key);
        try {
            const r = await fn();
            notify({ ok: r.ok, error: r.error }, okText);
            await refresh();
            return r.ok;
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
            return false;
        }
        finally {
            setBusy(null);
        }
    }
    async function begin() {
        setBusy("totp-begin");
        try {
            const r = await beginTotpSetupAction();
            if (!r.ok || !r.data)
                return toast("error", r.error ?? i18nT("\u0634\u0631\u0648\u0639 \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
            setSetup(r.data);
            setCode("");
        }
        finally {
            setBusy(null);
        }
    }
    async function confirmTotp() {
        const ok = await run("totp-confirm", () => confirmTotpSetupAction(code), i18nT("\u0648\u0631\u0648\u062F \u062F\u0648 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u0641\u0639\u0627\u0644 \u0634\u062F"));
        if (ok) {
            setSetup(null);
            setQrOpen(false);
            setCode("");
        }
    }
    async function disableTotp() {
        const ok = await run("totp-off", () => disableTotpAction(disablePw), i18nT("\u0648\u0631\u0648\u062F \u062F\u0648 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F"));
        if (ok)
            setDisablePw("");
    }
    async function addAdmin() {
        const ok = await run("admin-add", () => createAdminAction(newUser, newPass), i18nT("\u0645\u062F\u06CC\u0631 \u062C\u062F\u06CC\u062F \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"));
        if (ok) {
            setNewUser("");
            setNewPass("");
        }
    }
    return (<div className="grid gap-4 lg:grid-cols-2">
      <Card title={i18nT("\u0648\u0631\u0648\u062F \u062F\u0648 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC (TOTP)")} icon="shield">
        {d.totpEnabled ? (<>
            <div className="text-sm text-slate-300">{i18nT("\u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A\u061B \u0647\u0646\u06AF\u0627\u0645 \u0648\u0631\u0648\u062F \u06A9\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0627\u067E Authenticator \u062E\u0648\u0627\u0633\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.")}</div>
            <Field label={i18nT("\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u0641\u0639\u0644\u06CC \u0628\u0631\u0627\u06CC \u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC")}>
              <input className="field ltr" dir="ltr" type="password" autoComplete="current-password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)}/>
            </Field>
            <button className="btn btn-sm btn-danger" disabled={busy === "totp-off" || !disablePw} onClick={disableTotp}>
              {busy === "totp-off" ? <Spinner size={14}/> : <Icon name="shield" size={15}/>}{" " + i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
          </>) : setup ? (<>
            <div className="text-sm leading-7 text-slate-300">{" " + i18nT("\u0627\u06CC\u0646 \u06A9\u0644\u06CC\u062F \u0631\u0627 \u062F\u0631 \u0627\u067E Authenticator (Google Authenticator\u060C Aegis\u060C \u2026) \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062F\u0633\u062A\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F\u060C \u0633\u067E\u0633 \u06A9\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0631\u0627 \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F.") + " "}</div>
            <div className="glass-flat flex flex-wrap items-center justify-between gap-2 p-3">
              <code className="ltr min-w-0 flex-1 break-all text-sm text-cyan-200" dir="ltr">{setup.secret}</code>
              <div className="flex shrink-0 items-center gap-2">
                <CopyButton text={setup.secret} label={i18nT("\u06A9\u067E\u06CC \u06A9\u0644\u06CC\u062F")}/>
                <button type="button" className="btn btn-sm" onClick={() => setQrOpen(true)}>
                  <Icon name="qr" size={15}/>{" " + i18nT("\u0646\u0645\u0627\u06CC\u0634 \u0628\u0627\u0631\u06A9\u062F") + " "}</button>
              </div>
            </div>
            <a className="ltr block break-all text-xs text-cyan-300 hover:underline" dir="ltr" href={setup.url}>
              {setup.url}
            </a>
            <Field label={i18nT("\u06A9\u062F \u06F6 \u0631\u0642\u0645\u06CC \u062A\u0623\u06CC\u06CC\u062F")}>
              <input className="field ltr" dir="ltr" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}/>
            </Field>
            <div className="flex gap-2">
              <button className="btn btn-sm btn-primary" disabled={busy === "totp-confirm" || code.length !== 6} onClick={confirmTotp}>
                {busy === "totp-confirm" ? <Spinner size={14}/> : <Icon name="check" size={15}/>}{" " + i18nT("\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
              <button className="btn btn-sm" onClick={() => { setSetup(null); setQrOpen(false); }}>{i18nT("\u0627\u0646\u0635\u0631\u0627\u0641")}</button>
            </div>
          </>) : (<>
            <div className="text-sm leading-7 text-slate-400">{" " + i18nT("\u0628\u0627 \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC\u060C \u0647\u0646\u06AF\u0627\u0645 \u0648\u0631\u0648\u062F \u0639\u0644\u0627\u0648\u0647 \u0628\u0631 \u0631\u0645\u0632\u060C \u06CC\u06A9 \u06A9\u062F \u06F6 \u0631\u0642\u0645\u06CC \u0627\u0632 \u0627\u067E Authenticator \u0647\u0645 \u0644\u0627\u0632\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.") + " "}</div>
            <button className="btn btn-sm btn-primary" disabled={busy === "totp-begin"} onClick={begin}>
              {busy === "totp-begin" ? <Spinner size={14}/> : <Icon name="shield" size={15}/>}{" " + i18nT("\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0648\u0631\u0648\u062F \u062F\u0648 \u0645\u0631\u062D\u0644\u0647\u200C\u0627\u06CC") + " "}</button>
          </>)}
      </Card>

      <Card title={i18nT("\u0646\u0634\u0633\u062A\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644")} icon="user">
        <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
          {d.sessions.map((s) => (<div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="ltr font-medium text-slate-200" dir="ltr">{s.ip || "?"}</span>
                  {s.current && <span className="badge badge-ok">{i18nT("\u0647\u0645\u06CC\u0646 \u0645\u0631\u0648\u0631\u06AF\u0631")}</span>}
                </div>
                <div className="ltr mt-0.5 max-w-[18rem] truncate text-slate-500" dir="ltr" title={s.ua}>{s.ua || "—"}</div>
                <div className="mt-0.5 text-slate-500">{i18nT("\u0622\u062E\u0631\u06CC\u0646 \u0641\u0639\u0627\u0644\u06CC\u062A:") + " "}{timeAgo(s.lastSeenAt)}</div>
              </div>
              {!s.current && (<button className="btn btn-sm btn-ghost" disabled={busy === "revoke-" + s.id} onClick={() => run("revoke-" + s.id, () => revokeSessionAction(s.id), i18nT("\u0646\u0634\u0633\u062A \u0628\u0633\u062A\u0647 \u0634\u062F"))}>
                  {busy === "revoke-" + s.id ? <Spinner size={12}/> : <Icon name="x" size={13}/>}{" " + i18nT("\u0628\u0633\u062A\u0646") + " "}</button>)}
            </div>))}
        </div>
        <button className="btn btn-sm" disabled={busy === "revoke-others" || d.sessions.length <= 1} onClick={() => run("revoke-others", async () => { const r = await revokeOtherSessionsAction(); return r; }, i18nT("\u0646\u0634\u0633\u062A\u200C\u0647\u0627\u06CC \u062F\u06CC\u06AF\u0631 \u0628\u0633\u062A\u0647 \u0634\u062F"))}>
          {busy === "revoke-others" ? <Spinner size={14}/> : <Icon name="logout" size={15}/>}{" " + i18nT("\u062E\u0631\u0648\u062C \u0627\u0632 \u0647\u0645\u0647\u200C\u06CC \u062F\u0633\u062A\u06AF\u0627\u0647\u200C\u0647\u0627\u06CC \u062F\u06CC\u06AF\u0631") + " "}</button>
      </Card>

      <div className="lg:col-span-2">
        <Card title={i18nT("\u0645\u062F\u06CC\u0631\u0627\u0646 \u067E\u0646\u0644")} icon="user">
          <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs leading-6 text-slate-500">{i18nT("همه‌ی مدیران پنل دسترسی کامل دارند. برای هر نفر یک حساب جدا با 2FA بسازید تا بتوانید دسترسی‌اش را جدا ببندید.")}</p>
          <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
            {d.admins.map((a) => (<div key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="ltr font-medium" dir="ltr">{a.username}</span>
                  {a.self && <span className="badge badge-ok">{i18nT("\u0634\u0645\u0627")}</span>}
                  {a.totpEnabled && <span className="badge badge-mute">2FA</span>}
                </div>
                {!a.self && (<button className="btn btn-sm btn-ghost text-rose-300" disabled={busy === "admin-del-" + a.id} onClick={async () => {
                    if (!(await confirm({ title: i18nTV("\u062D\u0630\u0641 \u0645\u062F\u06CC\u0631 \u00AB\u27E60\u27E7\u00BB\u061F", a.username), body: i18nT("\u0646\u0634\u0633\u062A\u200C\u0647\u0627\u06CC \u0627\u0648 \u0628\u0633\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u062F\u06CC\u06AF\u0631 \u0646\u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u062F \u0648\u0627\u0631\u062F \u0634\u0648\u062F."), okText: i18nT("\u062D\u0630\u0641"), danger: true })))
                        return;
                    await run("admin-del-" + a.id, () => deleteAdminAction(a.id), i18nT("\u0645\u062F\u06CC\u0631 \u062D\u0630\u0641 \u0634\u062F"));
                }}>
                    <Icon name="trash" size={14}/>{" " + i18nT("\u062D\u0630\u0641") + " "}</button>)}
              </div>))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={i18nT("\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0645\u062F\u06CC\u0631 \u062C\u062F\u06CC\u062F")}>
              <input className="field ltr" dir="ltr" autoComplete="off" value={newUser} onChange={(e) => setNewUser(e.target.value)}/>
            </Field>
            <Field label={i18nT("\u0631\u0645\u0632 \u0639\u0628\u0648\u0631")} hint={i18nT("\u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631")}>
              <input className="field ltr" dir="ltr" type="password" autoComplete="new-password" value={newPass} onChange={(e) => setNewPass(e.target.value)}/>
            </Field>
          </div>
          <button className="btn btn-sm btn-primary" disabled={busy === "admin-add" || !newUser || newPass.length < 8} onClick={addAdmin}>
            {busy === "admin-add" ? <Spinner size={14}/> : <Icon name="plus" size={15}/>}{" " + i18nT("\u0627\u0641\u0632\u0648\u062F\u0646 \u0645\u062F\u06CC\u0631") + " "}</button>
        </Card>
      </div>
      {qrOpen && setup && (<Modal open onClose={() => setQrOpen(false)} title={i18nT("بارکد ورود دو مرحله‌ای")}>
          <div className="flex flex-col items-center gap-4">
            <TotpQr value={setup.url}/>
            <p className="max-w-sm text-center text-xs leading-6 text-slate-400">{i18nT("این بارکد را با Google Authenticator، Aegis یا هر برنامه‌ی Authenticator دیگر اسکن کنید؛ دیگر نیازی به کپی کردن کلید نیست.")}</p>
          </div>
        </Modal>)}
    </div>);
}
function TotpQr({ value }: {
    value: string;
}) {
    const qr = useMemo(() => encodeQr(value), [value]);
    const quiet = 4;
    const total = qr.size + quiet * 2;
    return (<div className="rounded-2xl bg-white p-3">
      <svg width={232} height={232} viewBox={`0 0 ${total} ${total}`} role="img" aria-label={i18nT("بارکد ورود دو مرحله‌ای")} shapeRendering="crispEdges">
        <rect width={total} height={total} fill="#ffffff"/>
        <path d={qrSvgPath(qr, quiet)} fill="#09090b"/>
      </svg>
    </div>);
}
