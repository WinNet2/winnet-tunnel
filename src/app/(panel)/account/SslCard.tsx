"use client";

import { useState } from "react";
import {
  issueSslAction,
  randomPanelPathAction,
  savePanelPathAction,
  savePanelPortAction,
} from "@/app/ssl-actions";
import { Field, Icon, Spinner, useUI } from "@/components/ui";
import type { SslInfo } from "@/lib/ssl";

function fmtLeft(h: number): string {
  if (h <= 0) return "منقضی شده";
  if (h < 48) return `${h} ساعت`;
  return `${Math.floor(h / 24)} روز`;
}

export default function SslCard({ initial }: { initial: SslInfo }) {
  const { notify, toast } = useUI();
  const [info, setInfo] = useState<SslInfo>(initial);
  const [host, setHost] = useState(initial.host);
  const [path, setPath] = useState(initial.path);
  const [port, setPort] = useState(String(initial.port));
  const [busy, setBusy] = useState<"" | "ssl" | "path" | "rand" | "port" | "randport">("");
  const [log, setLog] = useState("");

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify({ ok: true }, "کپی شد");
    } catch {
      toast("error", "کپی انجام نشد.");
    }
  }

  async function issue() {
    setBusy("ssl");
    setLog("");
    try {
      const r = await issueSslAction(host);
      setLog(r.log ?? "");
      notify({ ok: r.ok, error: r.error }, "گواهی SSL صادر و نصب شد");
      if (r.ok && r.data) {
        setInfo(r.data);
        setHost(r.data.host);
      }
    } finally {
      setBusy("");
    }
  }

  function goTo(url: string, delay: number) {
    notify({ ok: true }, "در حال انتقال به آدرس جدید...");
    setTimeout(() => {
      window.location.href = url;
    }, delay);
  }

  async function savePath() {
    setBusy("path");
    try {
      const r = await savePanelPathAction(path.trim());
      notify({ ok: r.ok, error: r.error }, path.trim() ? "پچ پنل ذخیره شد" : "پچ تصادفی ساخته شد");
      if (r.ok && r.data) {
        setInfo(r.data);
        setPath(r.data.path);
        goTo(`${window.location.origin}/${r.data.path}`, 5000);
      }
    } finally {
      setBusy("");
    }
  }

  async function randomPath() {
    setBusy("rand");
    try {
      const r = await randomPanelPathAction();
      notify({ ok: r.ok, error: r.error }, "پچ تصادفی ساخته شد");
      if (r.ok && r.data) {
        setInfo(r.data);
        setPath(r.data.path);
        goTo(`${window.location.origin}/${r.data.path}`, 5000);
      }
    } finally {
      setBusy("");
    }
  }

  async function applyPort(value: string, random: boolean) {
    setBusy(random ? "randport" : "port");
    try {
      const r = await savePanelPortAction(value);
      notify({ ok: r.ok, error: r.error }, value ? "پورت ذخیره شد" : "پورت تصادفی انتخاب شد");
      if (r.ok && r.data) {
        setInfo(r.data);
        setPort(String(r.data.port));
        const currentPort = window.location.port || "443";
        if (String(r.data.port) !== currentPort) {
          const p = r.data.path ? `/${r.data.path}` : "";
          goTo(`https://${window.location.hostname}:${r.data.port}${p}`, 5000);
        }
      }
    } finally {
      setBusy("");
    }
  }

  const expired = info.hasCert && info.hoursLeft <= 0;
  const state = !info.hasCert ? "بدون گواهی" : expired ? "منقضی شده" : !info.matchesHost ? "نامطابق با آدرس" : "معتبر";
  const stateCls = !info.hasCert || expired ? "bg-rose-500/15 text-rose-300" : !info.matchesHost ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300";

  const pathUnchanged = path.trim() !== "" && path.trim() === info.path;
  const portUnchanged = port.trim() !== "" && Number(port) === info.port;

  return (
    <div className="glass space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold">
          <Icon name="key" size={18} className="text-cyan-300" /> گواهی SSL و آدرس پنل
        </div>
        <span className={`rounded-lg px-2.5 py-1 text-xs font-medium ${stateCls}`}>{state}</span>
      </div>

      <div className="rounded-xl border border-white/10 bg-black/20 p-3">
        <div className="mb-1 text-xs text-slate-500">آدرس ورود به پنل</div>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate font-mono text-sm" dir="ltr">{info.url}</div>
          <button type="button" className="btn" onClick={() => copy(info.url)}>کپی</button>
        </div>
      </div>

      {info.hasCert && (
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <div className="text-xs text-slate-500">صادرکننده</div>
            <div dir="ltr" className="truncate">{info.issuer || "—"}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">انقضا</div>
            <div>
              {new Date(info.validTo).toLocaleString("fa-IR")} <span className="text-slate-500">({fmtLeft(info.hoursLeft)})</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">نام‌ها</div>
            <div dir="ltr" className="truncate">{info.names.join(", ") || "—"}</div>
          </div>
        </div>
      )}

      {info.shortLived && (
        <div className="text-xs text-slate-500">گواهی آی‌پی کوتاه‌مدت است و به‌صورت خودکار تمدید می‌شود.</div>
      )}
      {!info.acmeInstalled && !info.hasCert && (
        <div className="text-xs text-amber-300">acme.sh هنوز نصب نشده است. با اولین صدور گواهی نصب می‌شود.</div>
      )}

      <div className="space-y-3 border-t border-white/10 pt-4">
        <Field label="آی‌پی یا دامنه" hint="برای صدور یا تمدید، پورت ۸۰ سرور باید از اینترنت باز باشد.">
          <div className="flex gap-2">
            <input className="field ltr flex-1" dir="ltr" value={host} onChange={(e) => setHost(e.target.value)} placeholder="1.2.3.4 یا panel.example.com" />
            <button type="button" className="btn btn-primary" disabled={busy !== "" || !host.trim()} onClick={issue}>
              {busy === "ssl" ? <Spinner /> : <Icon name="key" size={16} />} {info.hasCert ? "صدور مجدد" : "صدور گواهی"}
            </button>
          </div>
        </Field>
        {log && <pre className="max-h-48 overflow-auto rounded-xl bg-black/30 p-3 text-xs text-slate-400" dir="ltr">{log}</pre>}
      </div>

      <div className="grid gap-4 border-t border-white/10 pt-4 sm:grid-cols-2">
        <Field label="پچ پنل" hint="۶ تا ۶۴ حرف انگلیسی یا عدد. خالی بگذارید تا تصادفی ساخته شود. بعد از ذخیره به آدرس جدید منتقل می‌شوید.">
          <div className="space-y-2">
            <input
              className="field ltr w-full"
              dir="ltr"
              value={path}
              maxLength={64}
              onChange={(e) => setPath(e.target.value.replace(/[^A-Za-z0-9]/g, ""))}
              placeholder="خالی = تصادفی"
            />
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" disabled={busy !== "" || pathUnchanged} onClick={savePath}>
                {busy === "path" ? <Spinner /> : null} ذخیره
              </button>
              <button type="button" className="btn" disabled={busy !== ""} onClick={randomPath}>
                {busy === "rand" ? <Spinner /> : null} پچ تصادفی
              </button>
            </div>
          </div>
        </Field>

        <Field label="پورت پنل" hint="۱ تا ۶۵۵۳۵. خالی بگذارید تا پورت تصادفی (۲۰۰۰۰ تا ۶۰۰۰۰) انتخاب شود. با تغییر پورت، پنل چند ثانیه ری‌استارت می‌شود.">
          <div className="space-y-2">
            <input
              className="field ltr w-full"
              dir="ltr"
              inputMode="numeric"
              value={port}
              maxLength={5}
              onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
              placeholder="خالی = تصادفی"
            />
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" disabled={busy !== "" || portUnchanged} onClick={() => applyPort(port.trim(), false)}>
                {busy === "port" ? <Spinner /> : null} ذخیره پورت
              </button>
              <button type="button" className="btn" disabled={busy !== ""} onClick={() => applyPort("", true)}>
                {busy === "randport" ? <Spinner /> : null} پورت تصادفی
              </button>
            </div>
          </div>
        </Field>
      </div>
    </div>
  );
}
