"use client";
import { i18nT } from "@/lib/i18n";
import { useState } from "react";
import { changePasswordAction } from "@/app/actions";
import { Field, Icon, PageHeader, Spinner, useUI } from "@/components/ui";
import type { SslInfo } from "@/lib/ssl";
import SslCard from "./SslCard";
import SecurityPanels from "./SecurityPanels";
import type { AccountSecurityData } from "@/app/account-actions";
export default function AccountView({ username, ssl, initialSecurity }: {
    username: string;
    ssl: SslInfo;
    initialSecurity: AccountSecurityData;
}) {
    const { notify, toast } = useUI();
    const [o, setO] = useState("");
    const [n, setN] = useState("");
    const [n2, setN2] = useState("");
    const [busy, setBusy] = useState(false);
    async function submit(e: React.FormEvent) {
        e.preventDefault();
        if (n !== n2)
            return toast("error", i18nT("\u0631\u0645\u0632 \u062C\u062F\u06CC\u062F \u0648 \u062A\u06A9\u0631\u0627\u0631 \u0622\u0646 \u06CC\u06A9\u0633\u0627\u0646 \u0646\u06CC\u0633\u062A."));
        setBusy(true);
        try {
            const r = await changePasswordAction(o, n);
            notify(r, i18nT("\u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F"));
            if (r.ok) {
                setO("");
                setN("");
                setN2("");
            }
        }
        finally {
            setBusy(false);
        }
    }
    return (<div>
      <PageHeader title={i18nT("\u062D\u0633\u0627\u0628 \u06A9\u0627\u0631\u0628\u0631\u06CC")} subtitle={i18nT("\u0645\u062F\u06CC\u0631\u06CC\u062A \u0631\u0645\u0632 \u0639\u0628\u0648\u0631\u060C \u06AF\u0648\u0627\u0647\u06CC SSL\u060C \u067E\u0648\u0631\u062A \u0648 \u067E\u0686 \u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644.")}/>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="glass flex flex-col items-center p-6 text-center lg:col-span-1">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400/30 to-indigo-500/30 text-2xl font-bold uppercase">{username[0]}</div>
          <div className="mt-3 font-bold" dir="ltr">{username}</div>
          <div className="mt-1 text-xs text-slate-500">{i18nT("\u0645\u062F\u06CC\u0631 \u067E\u0646\u0644")}</div>
        </div>

        <form onSubmit={submit} className="glass space-y-4 p-6 lg:col-span-2">
          <div className="flex items-center gap-2 font-bold">
            <Icon name="key" size={18} className="text-cyan-300"/>{" " + i18nT("\u062A\u063A\u06CC\u06CC\u0631 \u0631\u0645\u0632 \u0639\u0628\u0648\u0631") + " "}</div>
          <Field label={i18nT("\u0631\u0645\u0632 \u0641\u0639\u0644\u06CC")}><input className="field ltr" dir="ltr" type="password" value={o} onChange={(e) => setO(e.target.value)} autoComplete="current-password" required/></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={i18nT("\u0631\u0645\u0632 \u062C\u062F\u06CC\u062F")} hint={i18nT("\u062D\u062F\u0627\u0642\u0644 \u06F8 \u06A9\u0627\u0631\u0627\u06A9\u062A\u0631")}><input className="field ltr" dir="ltr" type="password" value={n} onChange={(e) => setN(e.target.value)} autoComplete="new-password" required/></Field>
            <Field label={i18nT("\u062A\u06A9\u0631\u0627\u0631 \u0631\u0645\u0632 \u062C\u062F\u06CC\u062F")}><input className="field ltr" dir="ltr" type="password" value={n2} onChange={(e) => setN2(e.target.value)} autoComplete="new-password" required/></Field>
          </div>
          <div className="flex justify-end pt-2">
            <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <Icon name="key" size={16}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0631\u0645\u0632 \u062C\u062F\u06CC\u062F")}</button>
          </div>
        </form>

        <div className="lg:col-span-3">
          <SecurityPanels initial={initialSecurity}/>
        </div>

        <div className="lg:col-span-3">
          <SslCard initial={ssl}/>
        </div>
      </div>
    </div>);
}
