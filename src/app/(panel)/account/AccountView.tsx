"use client";

import { useState } from "react";
import { changePasswordAction } from "@/app/actions";
import { Field, Icon, PageHeader, Spinner, useUI } from "@/components/ui";
import type { SslInfo } from "@/lib/ssl";
import SslCard from "./SslCard";
import SecurityPanels from "./SecurityPanels";
import type { AccountSecurityData } from "@/app/account-actions";

export default function AccountView({ username, ssl, initialSecurity }: { username: string; ssl: SslInfo; initialSecurity: AccountSecurityData }) {
  const { notify, toast } = useUI();
  const [o, setO] = useState("");
  const [n, setN] = useState("");
  const [n2, setN2] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (n !== n2) return toast("error", "رمز جدید و تکرار آن یکسان نیست.");
    setBusy(true);
    try {
      const r = await changePasswordAction(o, n);
      notify(r, "رمز عبور تغییر کرد");
      if (r.ok) {
        setO("");
        setN("");
        setN2("");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="حساب کاربری" subtitle="مدیریت رمز عبور، گواهی SSL، پورت و پچ ورود به پنل." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="glass flex flex-col items-center p-6 text-center lg:col-span-1">
          <div className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400/30 to-indigo-500/30 text-2xl font-bold uppercase">{username[0]}</div>
          <div className="mt-3 font-bold" dir="ltr">{username}</div>
          <div className="mt-1 text-xs text-slate-500">مدیر پنل</div>
        </div>

        <form onSubmit={submit} className="glass space-y-4 p-6 lg:col-span-2">
          <div className="flex items-center gap-2 font-bold">
            <Icon name="key" size={18} className="text-cyan-300" /> تغییر رمز عبور
          </div>
          <Field label="رمز فعلی"><input className="field ltr" dir="ltr" type="password" value={o} onChange={(e) => setO(e.target.value)} autoComplete="current-password" required /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="رمز جدید" hint="حداقل ۸ کاراکتر"><input className="field ltr" dir="ltr" type="password" value={n} onChange={(e) => setN(e.target.value)} autoComplete="new-password" required /></Field>
            <Field label="تکرار رمز جدید"><input className="field ltr" dir="ltr" type="password" value={n2} onChange={(e) => setN2(e.target.value)} autoComplete="new-password" required /></Field>
          </div>
          <div className="flex justify-end pt-2">
            <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <Icon name="key" size={16} />} ذخیره رمز جدید</button>
          </div>
        </form>

        <div className="lg:col-span-3">
          <SecurityPanels initial={initialSecurity} />
        </div>

        <div className="lg:col-span-3">
          <SslCard initial={ssl} />
        </div>
      </div>
    </div>
  );
}
