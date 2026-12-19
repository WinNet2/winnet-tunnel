"use client";
import { currentUiLang, i18nT, i18nTV } from "@/lib/i18n";
import { useState } from "react";
import { issueSslAction, randomPanelPathAction, savePanelPathAction, savePanelPortAction, } from "@/app/ssl-actions";
import { Field, Icon, Spinner, useUI } from "@/components/ui";
import type { SslInfo } from "@/lib/ssl";
function fmtLeft(h: number): string {
    if (h <= 0)
        return i18nT("\u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647");
    if (h < 48)
        return i18nTV("\u27E60\u27E7 \u0633\u0627\u0639\u062A", h);
    return i18nTV("\u27E60\u27E7 \u0631\u0648\u0632", Math.floor(h / 24));
}
export default function SslCard({ initial }: {
    initial: SslInfo;
}) {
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
            notify({ ok: true }, i18nT("\u06A9\u067E\u06CC \u0634\u062F"));
        }
        catch {
            toast("error", i18nT("\u06A9\u067E\u06CC \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F."));
        }
    }
    async function issue() {
        setBusy("ssl");
        setLog("");
        try {
            const r = await issueSslAction(host);
            setLog(r.log ?? "");
            notify({ ok: r.ok, error: r.error }, i18nT("\u06AF\u0648\u0627\u0647\u06CC SSL \u0635\u0627\u062F\u0631 \u0648 \u0646\u0635\u0628 \u0634\u062F"));
            if (r.ok && r.data) {
                setInfo(r.data);
                setHost(r.data.host);
            }
        }
        finally {
            setBusy("");
        }
    }
    function goTo(url: string, delay: number) {
        notify({ ok: true }, i18nT("\u062F\u0631 \u062D\u0627\u0644 \u0627\u0646\u062A\u0642\u0627\u0644 \u0628\u0647 \u0622\u062F\u0631\u0633 \u062C\u062F\u06CC\u062F..."));
        setTimeout(() => {
            window.location.href = url;
        }, delay);
    }
    async function savePath() {
        setBusy("path");
        try {
            const r = await savePanelPathAction(path.trim());
            notify({ ok: r.ok, error: r.error }, path.trim() ? i18nT("\u067E\u0686 \u067E\u0646\u0644 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F") : i18nT("\u067E\u0686 \u062A\u0635\u0627\u062F\u0641\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"));
            if (r.ok && r.data) {
                setInfo(r.data);
                setPath(r.data.path);
                goTo(`${window.location.origin}/${r.data.path}`, 5000);
            }
        }
        finally {
            setBusy("");
        }
    }
    async function randomPath() {
        setBusy("rand");
        try {
            const r = await randomPanelPathAction();
            notify({ ok: r.ok, error: r.error }, i18nT("\u067E\u0686 \u062A\u0635\u0627\u062F\u0641\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"));
            if (r.ok && r.data) {
                setInfo(r.data);
                setPath(r.data.path);
                goTo(`${window.location.origin}/${r.data.path}`, 5000);
            }
        }
        finally {
            setBusy("");
        }
    }
    async function applyPort(value: string, random: boolean) {
        setBusy(random ? "randport" : "port");
        try {
            const r = await savePanelPortAction(value);
            notify({ ok: r.ok, error: r.error }, value ? i18nT("\u067E\u0648\u0631\u062A \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F") : i18nT("\u067E\u0648\u0631\u062A \u062A\u0635\u0627\u062F\u0641\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F"));
            if (r.ok && r.data) {
                setInfo(r.data);
                setPort(String(r.data.port));
                const currentPort = window.location.port || "443";
                if (String(r.data.port) !== currentPort) {
                    const p = r.data.path ? `/${r.data.path}` : "";
                    goTo(`https://${window.location.hostname}:${r.data.port}${p}`, 5000);
                }
            }
        }
        finally {
            setBusy("");
        }
    }
    const expired = info.hasCert && info.hoursLeft <= 0;
    const state = !info.hasCert ? i18nT("\u0628\u062F\u0648\u0646 \u06AF\u0648\u0627\u0647\u06CC") : expired ? i18nT("\u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647") : !info.matchesHost ? i18nT("\u0646\u0627\u0645\u0637\u0627\u0628\u0642 \u0628\u0627 \u0622\u062F\u0631\u0633") : i18nT("\u0645\u0639\u062A\u0628\u0631");
    const stateCls = !info.hasCert || expired ? "bg-rose-500/15 text-rose-300" : !info.matchesHost ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300";
    const pathUnchanged = path.trim() !== "" && path.trim() === info.path;
    const portUnchanged = port.trim() !== "" && Number(port) === info.port;
    return (<div className="glass space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold">
          <Icon name="key" size={18} className="text-cyan-300"/>{" " + i18nT("\u06AF\u0648\u0627\u0647\u06CC SSL \u0648 \u0622\u062F\u0631\u0633 \u067E\u0646\u0644") + " "}</div>
        <span className={`rounded-lg px-2.5 py-1 text-xs font-medium ${stateCls}`}>{state}</span>
      </div>

      <div className="rounded-xl border border-white/10 bg-black/20 p-3">
        <div className="mb-1 text-xs text-slate-500">{i18nT("\u0622\u062F\u0631\u0633 \u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644")}</div>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate font-mono text-sm" dir="ltr">{info.url}</div>
          <button type="button" className="btn" onClick={() => copy(info.url)}>{i18nT("\u06A9\u067E\u06CC")}</button>
        </div>
      </div>

      {info.hasCert && (<div className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <div className="text-xs text-slate-500">{i18nT("\u0635\u0627\u062F\u0631\u06A9\u0646\u0646\u062F\u0647")}</div>
            <div dir="ltr" className="truncate">{info.issuer || "—"}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">{i18nT("\u0627\u0646\u0642\u0636\u0627")}</div>
            <div>
              <span dir={currentUiLang() === "en" ? "ltr" : undefined}>{new Date(info.validTo).toLocaleString(currentUiLang() === "en" ? "en-GB" : "fa-IR", currentUiLang() === "en" ? { dateStyle: "medium", timeStyle: "short" } : undefined)}</span> <span className="text-slate-500">({fmtLeft(info.hoursLeft)})</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">{i18nT("\u0646\u0627\u0645\u200C\u0647\u0627")}</div>
            <div dir="ltr" className="truncate">{info.names.join(", ") || "—"}</div>
          </div>
        </div>)}

      {info.shortLived && (<div className="text-xs text-slate-500">{i18nT("\u06AF\u0648\u0627\u0647\u06CC \u0622\u06CC\u200C\u067E\u06CC \u06A9\u0648\u062A\u0627\u0647\u200C\u0645\u062F\u062A \u0627\u0633\u062A \u0648 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062A\u0645\u062F\u06CC\u062F \u0645\u06CC\u200C\u0634\u0648\u062F.")}</div>)}
      {!info.acmeInstalled && !info.hasCert && (<div className="text-xs text-amber-300">{i18nT("acme.sh \u0647\u0646\u0648\u0632 \u0646\u0635\u0628 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A. \u0628\u0627 \u0627\u0648\u0644\u06CC\u0646 \u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC \u0646\u0635\u0628 \u0645\u06CC\u200C\u0634\u0648\u062F.")}</div>)}

      <div className="space-y-3 border-t border-white/10 pt-4">
        <Field label={i18nT("\u0622\u06CC\u200C\u067E\u06CC \u06CC\u0627 \u062F\u0627\u0645\u0646\u0647")} hint={i18nT("\u0628\u0631\u0627\u06CC \u0635\u062F\u0648\u0631 \u06CC\u0627 \u062A\u0645\u062F\u06CC\u062F\u060C \u067E\u0648\u0631\u062A \u06F8\u06F0 \u0633\u0631\u0648\u0631 \u0628\u0627\u06CC\u062F \u0627\u0632 \u0627\u06CC\u0646\u062A\u0631\u0646\u062A \u0628\u0627\u0632 \u0628\u0627\u0634\u062F.")}>
          <div className="flex gap-2">
            <input className="field ltr flex-1" dir="ltr" value={host} onChange={(e) => setHost(e.target.value)} placeholder={i18nT("1.2.3.4 \u06CC\u0627 panel.example.com")}/>
            <button type="button" className="btn btn-primary" disabled={busy !== "" || !host.trim()} onClick={issue}>
              {busy === "ssl" ? <Spinner /> : <Icon name="key" size={16}/>} {info.hasCert ? i18nT("\u0635\u062F\u0648\u0631 \u0645\u062C\u062F\u062F") : i18nT("\u0635\u062F\u0648\u0631 \u06AF\u0648\u0627\u0647\u06CC")}
            </button>
          </div>
        </Field>
        {log && <pre className="max-h-48 overflow-auto rounded-xl bg-black/30 p-3 text-xs text-slate-400" dir="ltr">{log}</pre>}
      </div>

      <div className="grid gap-4 border-t border-white/10 pt-4 sm:grid-cols-2">
        <Field label={i18nT("\u067E\u0686 \u067E\u0646\u0644")} hint={i18nT("\u06F6 \u062A\u0627 \u06F6\u06F4 \u062D\u0631\u0641 \u0627\u0646\u06AF\u0644\u06CC\u0633\u06CC \u06CC\u0627 \u0639\u062F\u062F. \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F \u062A\u0627 \u062A\u0635\u0627\u062F\u0641\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u0648\u062F. \u0628\u0639\u062F \u0627\u0632 \u0630\u062E\u06CC\u0631\u0647 \u0628\u0647 \u0622\u062F\u0631\u0633 \u062C\u062F\u06CC\u062F \u0645\u0646\u062A\u0642\u0644 \u0645\u06CC\u200C\u0634\u0648\u06CC\u062F.")}>
          <div className="space-y-2">
            <input className="field ltr w-full" dir="ltr" value={path} maxLength={64} onChange={(e) => setPath(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} placeholder={i18nT("\u062E\u0627\u0644\u06CC = \u062A\u0635\u0627\u062F\u0641\u06CC")}/>
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" disabled={busy !== "" || pathUnchanged} onClick={savePath}>
                {busy === "path" ? <Spinner /> : null}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647") + " "}</button>
              <button type="button" className="btn" disabled={busy !== ""} onClick={randomPath}>
                {busy === "rand" ? <Spinner /> : null}{" " + i18nT("\u067E\u0686 \u062A\u0635\u0627\u062F\u0641\u06CC") + " "}</button>
            </div>
          </div>
        </Field>

        <Field label={i18nT("\u067E\u0648\u0631\u062A \u067E\u0646\u0644")} hint={i18nT("\u06F1 \u062A\u0627 \u06F6\u06F5\u06F5\u06F3\u06F5. \u062E\u0627\u0644\u06CC \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F \u062A\u0627 \u067E\u0648\u0631\u062A \u062A\u0635\u0627\u062F\u0641\u06CC (\u06F2\u06F0\u06F0\u06F0\u06F0 \u062A\u0627 \u06F6\u06F0\u06F0\u06F0\u06F0) \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u0648\u062F. \u0628\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u067E\u0648\u0631\u062A\u060C \u067E\u0646\u0644 \u0686\u0646\u062F \u062B\u0627\u0646\u06CC\u0647 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0645\u06CC\u200C\u0634\u0648\u062F.")}>
          <div className="space-y-2">
            <input className="field ltr w-full" dir="ltr" type="number" min={1} max={65535} step={1} value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} placeholder={i18nT("\u062E\u0627\u0644\u06CC = \u062A\u0635\u0627\u062F\u0641\u06CC")}/>
            <div className="flex gap-2">
              <button type="button" className="btn btn-primary" disabled={busy !== "" || portUnchanged} onClick={() => applyPort(port.trim(), false)}>
                {busy === "port" ? <Spinner /> : null}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u067E\u0648\u0631\u062A") + " "}</button>
              <button type="button" className="btn" disabled={busy !== ""} onClick={() => applyPort("", true)}>
                {busy === "randport" ? <Spinner /> : null}{" " + i18nT("\u067E\u0648\u0631\u062A \u062A\u0635\u0627\u062F\u0641\u06CC") + " "}</button>
            </div>
          </div>
        </Field>
      </div>
    </div>);
}
