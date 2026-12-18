"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createExitAction, deleteExitAction, getExitMonAction, getExitsAction, savePsiConfigAction, toggleExitAction, type ExitItem, type ExitsData, } from "@/app/exit-actions";
import { bulkExitAction, type BulkOp } from "@/app/exit-bulk-actions";
import { exitSnippetAction } from "@/app/exit-snippet-actions";
import { CopyButton, Empty, Icon, Modal, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import { PSI_REGIONS, TOR_REGIONS, type RegionOpt } from "@/lib/regions";
import ExitMonitor from "./ExitMonitor";
type Kind = "psiphon" | "tor";
type Health = {
    down: boolean;
    latencyMs: number | null;
};
const PER_PAGE = 8;
export default function ExitsView() {
    const { notify, confirm, toast } = useUI();
    const [d, setD] = useState<ExitsData | null>(null);
    const [health, setHealth] = useState<Record<string, Health>>({});
    const [busy, setBusy] = useState<string | null>(null);
    const [psiJson, setPsiJson] = useState("");
    const [psiInit, setPsiInit] = useState(false);
    const [kind, setKind] = useState<Kind>("psiphon");
    const [picked, setPicked] = useState<string[]>([]);
    const [picker, setPicker] = useState(false);
    const [page, setPage] = useState(0);
    const [sel, setSel] = useState<Set<string>>(new Set());
    const [snip, setSnip] = useState<{
        name: string;
        json: string;
    } | null>(null);
    const load = useCallback(async () => {
        const [r, m] = await Promise.all([getExitsAction(), getExitMonAction()]);
        if (r.ok && r.data)
            setD(r.data);
        if (m.ok && m.data) {
            const h: Record<string, Health> = {};
            for (const it of m.data.items) {
                h[it.id] = { down: !!it.down, latencyMs: typeof it.latencyMs === "number" ? it.latencyMs : null };
            }
            setHealth(h);
        }
    }, []);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
        const t = setInterval(load, 10000);
        return () => clearInterval(t);
    }, [load]);
    useEffect(() => {
        if (d && !psiInit) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setPsiJson(d.psiConfig);
            setPsiInit(true);
        }
    }, [d, psiInit]);
    async function run(key: string, fn: () => Promise<{
        ok: boolean;
        error?: string;
        data?: ExitsData;
        msgs?: {
            level: string;
            text: string;
        }[];
    }>, okText: string) {
        setBusy(key);
        try {
            const r = await fn();
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, okText);
            if (r.data)
                setD(r.data);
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
    async function bulk(op: BulkOp) {
        const ids = [...sel];
        if (ids.length === 0) {
            toast("info", i18nT("\u0645\u0648\u0631\u062F\u06CC \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."));
            return;
        }
        if (op === "delete") {
            const ok = await confirm({
                title: i18nTV("\u062D\u0630\u0641 \u27E60\u27E7 \u062E\u0631\u0648\u062C\u06CC\u061F", ids.length),
                body: i18nT("\u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u0645\u062A\u0648\u0642\u0641 \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u0634\u0627\u0646 \u067E\u0627\u06A9 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0631\u0648\u0644\u200C\u0647\u0627\u06CC Routing \u06A9\u0647 \u0628\u0647 \u0627\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627 \u0627\u0634\u0627\u0631\u0647 \u062F\u0627\u0631\u0646\u062F \u0647\u0645 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."),
                okText: i18nT("\u062D\u0630\u0641"),
                danger: true,
            });
            if (!ok)
                return;
        }
        setBusy("bulk");
        try {
            const r = await bulkExitAction(ids, op);
            const text = op === "delete" ? i18nT("\u062D\u0630\u0641 \u0634\u062F") : op === "enable" ? i18nT("\u0641\u0639\u0627\u0644 \u0634\u062F") : i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F");
            // انبوه: فقط تعداد، بدون اسم‌ها
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nTV("\u27E60\u27E7 \u062E\u0631\u0648\u062C\u06CC \u27E61\u27E7", r.done, text));
            setSel(new Set());
            await load();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function openSnippet(e: ExitItem) {
        try {
            const r = await exitSnippetAction(e.id);
            if (!r.ok || !r.data)
                return toast("error", r.error ?? i18nT("\u062E\u0637\u0627"));
            setSnip({ name: e.name, json: r.data.json });
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
    }
    if (!d)
        return <div className="skeleton h-40"/>;
    if (d.role !== "kharej") {
        return (<div>
        <PageHeader title={i18nT("\u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627\u06CC \u0633\u0627\u06CC\u0641\u0648\u0646 \u0648 Tor")}/>
        <Empty icon="globe" title={i18nT("\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C (\u0628\u0631\u06CC\u062C) \u0627\u0633\u062A")} body={i18nT("\u0633\u0627\u06CC\u0641\u0648\u0646 \u0648 Tor \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u062E\u0631\u0648\u062C\u06CC \u0646\u0647\u0627\u06CC\u06CC \u0627\u0632 \u0647\u0645\u0627\u0646\u200C\u062C\u0627 \u062E\u0627\u0631\u062C \u0645\u06CC\u200C\u0634\u0648\u062F.")}/>
      </div>);
    }
    const regions: RegionOpt[] = kind === "psiphon" ? PSI_REGIONS : TOR_REGIONS;
    const regionName = (code: string) => regions.find((r) => r.code === code)?.name ?? code;
    const regionLabel = (code: string) => (code ? `${regionName(code)} (${code})` : i18nT("\u0647\u0631 \u06A9\u0634\u0648\u0631"));
    const baseNameOf = (code: string) => (code ? regionName(code) : kind === "tor" ? "Tor" : "Psiphon");
    // نام نمایشی: برای چند انتخاب، تعداد؛ برای تک انتخاب، نام خودکار با شماره‌گذاری.
    const previewName = (() => {
        if (picked.length === 0)
            return "";
        if (picked.length > 1)
            return i18nTV("\u27E60\u27E7 \u062E\u0631\u0648\u062C\u06CC", picked.length);
        const base = baseNameOf(picked[0]);
        let name = base;
        let n = 2;
        while (d.exits.some((e) => e.name === name))
            name = `${base} ${n++}`;
        return name;
    })();
    const createDisabled = busy === "create" || picked.length === 0;
    const pages = Math.max(1, Math.ceil(d.exits.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = d.exits.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    const pageIds = items.map((e) => e.id);
    const allPageSel = pageIds.length > 0 && pageIds.every((id) => sel.has(id));
    const toggleOne = (id: string) => setSel((s) => {
        const n = new Set(s);
        if (n.has(id))
            n.delete(id);
        else
            n.add(id);
        return n;
    });
    const togglePage = () => setSel((s) => {
        const n = new Set(s);
        if (allPageSel)
            pageIds.forEach((id) => n.delete(id));
        else
            pageIds.forEach((id) => n.add(id));
        return n;
    });
    async function createMany() {
        if (picked.length === 0 || !d)
            return;
        setBusy("create");
        try {
            const taken = new Set(d.exits.map((e) => e.name));
            const jobs = picked.map((rg) => {
                const base = baseNameOf(rg);
                let name = base;
                let n = 2;
                while (taken.has(name))
                    name = `${base} ${n++}`;
                taken.add(name);
                return { rg, name };
            });
            const allMsgs: {
                level: string;
                text: string;
            }[] = [];
            const done: string[] = [];
            let failErr: string | null = null;
            let failLabel = "";
            for (const j of jobs) {
                const r = await createExitAction({ kind, name: j.name, region: j.rg });
                if (r.msgs)
                    allMsgs.push(...r.msgs);
                if (!r.ok) {
                    failErr = r.error ?? "";
                    failLabel = regionLabel(j.rg);
                    break;
                }
                done.push(j.name);
                if (r.data)
                    setD(r.data);
            }
            if (failErr !== null) {
                notify({
                    ok: false,
                    error: i18nTV("\u27E60\u27E7\u0633\u0627\u062E\u062A \u062E\u0631\u0648\u062C\u06CC \u00AB\u27E61\u27E7\u00BB \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F\u27E62\u27E7", done.length ? i18nTV("\u27E60\u27E7 \u062E\u0631\u0648\u062C\u06CC \u0633\u0627\u062E\u062A\u0647 \u0634\u062F\u060C \u0627\u0645\u0627 ", done.length) : "", failLabel, failErr ? `: ${failErr}` : "."),
                    msgs: allMsgs,
                }, i18nT("\u0633\u0627\u062E\u062A \u062E\u0631\u0648\u062C\u06CC"));
            }
            else {
                const okText = done.length === 1 ? i18nTV("\u00AB\u27E60\u27E7\u00BB \u0633\u0627\u062E\u062A\u0647 \u0648 \u0627\u062C\u0631\u0627 \u0634\u062F", done[0]) : i18nTV("\u27E60\u27E7 \u062E\u0631\u0648\u062C\u06CC \u0633\u0627\u062E\u062A\u0647 \u0648 \u0627\u062C\u0631\u0627 \u0634\u062F", done.length);
                notify({ ok: true, msgs: allMsgs }, okText);
            }
            setPicked([]);
            await load();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    return (<div>
      <PageHeader title={i18nT("\u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627\u06CC \u0633\u0627\u06CC\u0641\u0648\u0646 \u0648 Tor")} subtitle={i18nT("\u0627\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627 \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u062F\u0631 Outbounds\u060C Routing \u0648 \u0645\u0627\u0646\u06CC\u062A\u0648\u0631 \u0642\u0627\u0628\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647\u200C\u0627\u0646\u062F.")}/>

      <div className="space-y-4">
        {/* ── کانفیگ Psiphon (اولین کارت، کشویی، پیش‌فرض بسته) ── */}
        <details className="glass p-4 sm:p-5">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-bold">
              <Icon name="key" size={16} className="text-cyan-300"/>{" " + i18nT("\u06A9\u0627\u0646\u0641\u06CC\u06AF Psiphon (JSON)") + " "}</span>
            <span className={`badge ${d.psiBin ? "badge-ok" : "badge-bad"}`}>
              {d.psiBin ? i18nT("ConsoleClient \u0622\u0645\u0627\u062F\u0647 \u0627\u0633\u062A") : i18nT("ConsoleClient \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F")}
            </span>
          </summary>
          <div className="mt-4">
            <p className="mb-3 text-xs leading-6 text-slate-500">{" " + i18nT("\u06A9\u0627\u0646\u0641\u06CC\u06AF JSON \u062F\u06CC\u067E\u0644\u0648\u06CC Psiphon \u062E\u0648\u062F\u062A\u0627\u0646 \u0631\u0627 \u0627\u06CC\u0646\u062C\u0627 \u0642\u0631\u0627\u0631 \u062F\u0647\u06CC\u062F. \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC PropagationChannelId \u0648 SponsorId \u0627\u0644\u0632\u0627\u0645\u06CC\u200C\u0627\u0646\u062F. \u06A9\u0644\u06CC\u062F\u0647\u0627\u06CC EgressRegion\u060C LocalSocksProxyPort\u060C ListenInterface \u0648 DataRootDirectory \u062A\u0648\u0633\u0637 \u067E\u0646\u0644 \u062A\u0646\u0638\u06CC\u0645 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.") + " "}</p>
            <textarea className="field ltr min-h-40 font-mono text-xs" dir="ltr" placeholder='{"PropagationChannelId": "...", "SponsorId": "..."}' value={psiJson} onChange={(e) => setPsiJson(e.target.value)}/>
            <div className="mt-4 flex justify-end">
              <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run("psi", () => savePsiConfigAction(psiJson), i18nT("\u06A9\u0627\u0646\u0641\u06CC\u06AF Psiphon \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"))}>
                {busy === "psi" && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u06A9\u0627\u0646\u0641\u06CC\u06AF") + " "}</button>
            </div>
          </div>
        </details>

        {/* ── افزودن خروجی: نوع ← کشور (چندتایی) ← نام نمایشی ← دکمه ── */}
        <section className="glass p-4 sm:p-5">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1.4fr_1fr]">
            <Field label={i18nT("\u0646\u0648\u0639 \u062E\u0631\u0648\u062C\u06CC")}>
              <div className="inline-flex h-10 w-full items-center rounded-xl border border-white/10 bg-white/[0.02] p-1 text-sm">
                {(["psiphon", "tor"] as const).map((k) => (<button key={k} type="button" onClick={() => {
                setKind(k);
                setPicked([]);
            }} className={`h-8 flex-1 rounded-[10px] transition ${kind === k ? "bg-gradient-to-l from-cyan-400/25 to-indigo-400/25 font-bold text-white" : "text-slate-400 hover:text-slate-200"}`}>
                    {k === "psiphon" ? "Psiphon" : "Tor"}
                  </button>))}
              </div>
            </Field>

            <Field label={i18nT("\u06A9\u0634\u0648\u0631 (\u0686\u0646\u062F \u0627\u0646\u062A\u062E\u0627\u0628\u06CC)")}>
              <button type="button" className="field flex h-10 w-full items-center gap-2 text-start text-sm" onClick={() => setPicker(true)}>
                <Icon name="globe" size={15} className="shrink-0 text-slate-500"/>
                <span className="min-w-0 flex-1 truncate">
                  {picked.length === 0
            ? i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0634\u0648\u0631") : picked.length === 1
            ? regionLabel(picked[0])
            : i18nTV("\u27E60\u27E7 \u06A9\u0634\u0648\u0631 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F", picked.length)}
                </span>
              </button>
            </Field>

            <Field label={i18nT("\u0646\u0627\u0645 \u0646\u0645\u0627\u06CC\u0634\u06CC")}>
              <input className="field h-10 w-full cursor-default text-sm" readOnly tabIndex={-1} value={previewName} placeholder={i18nT("\u0628\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0634\u0648\u0631 \u067E\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F")}/>
            </Field>

            <Field label=" ">
              <button className="btn btn-primary h-10 w-full" disabled={createDisabled} onClick={createMany}>
                {busy === "create" ? <Spinner size={14}/> : <Icon name="plus" size={14}/>}
                {picked.length > 1 ? i18nTV("\u0633\u0627\u062E\u062A \u27E60\u27E7 \u062E\u0631\u0648\u062C\u06CC", picked.length) : i18nT("\u0633\u0627\u062E\u062A \u0648 \u0627\u062C\u0631\u0627")}
              </button>
            </Field>
          </div>
        </section>

        {picker && (<RegionPicker title={kind === "psiphon" ? i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0634\u0648\u0631 Psiphon") : i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0634\u0648\u0631 Tor")} options={regions} allowAny={kind === "tor"} values={picked} onPick={(v) => {
                setPicked(v);
                setPicker(false);
            }} onClose={() => setPicker(false)}/>)}

        {/* ── لیست خروجی‌ها (۸تایی، اسلایدی، انتخاب چندتایی) ── */}
        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="text-sm font-bold">{i18nT("\u062E\u0631\u0648\u062C\u06CC\u200C\u0647\u0627\u06CC \u0633\u0627\u062E\u062A\u0647\u200C\u0634\u062F\u0647")}</div>
              <span className="text-[0.7rem] text-slate-500">{d.exits.length}{" " + i18nT("\u0645\u0648\u0631\u062F")}</span>
            </div>
          </div>

          {d.exits.length > 0 && (<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-sm" onClick={togglePage}>
                  {allPageSel ? i18nT("\u0644\u063A\u0648 \u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647") : i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647")}
                </button>
                <span className="text-xs tabular-nums text-slate-400">{sel.size}{" " + i18nT("\u0645\u0648\u0631\u062F \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0647")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-sm" disabled={sel.size === 0 || busy === "bulk"} onClick={() => bulk("enable")}>{" " + i18nT("\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
                <button type="button" className="btn btn-sm" disabled={sel.size === 0 || busy === "bulk"} onClick={() => bulk("disable")}>{" " + i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
                <button type="button" className="btn btn-sm btn-danger" disabled={sel.size === 0 || busy === "bulk"} onClick={() => bulk("delete")}>
                  {busy === "bulk" ? <Spinner size={12}/> : <Icon name="trash" size={13}/>}{" " + i18nT("\u062D\u0630\u0641") + " "}</button>
              </div>
            </div>)}

          {d.exits.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0647\u0646\u0648\u0632 \u062E\u0631\u0648\u062C\u06CC\u200C\u0627\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</p>) : (<>
              <SlidePage k={cur}>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {items.map((e) => (<ExitCard key={e.id} e={e} h={health[e.id]} checked={sel.has(e.id)} onCheck={() => toggleOne(e.id)} busy={!!busy} onToggle={(v) => run("t" + e.id, () => toggleExitAction(e.id, v), `«${e.name}» ${v ? i18nT("\u0641\u0639\u0627\u0644 \u0634\u062F") : i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F")}`)} onJson={() => openSnippet(e)} onDelete={async () => {
                    if (!(await confirm({
                        title: i18nTV("\u062D\u0630\u0641 \u00AB\u27E60\u27E7\u00BB\u061F", e.name),
                        body: i18nT("\u0633\u0631\u0648\u06CC\u0633 \u0645\u062A\u0648\u0642\u0641 \u0648 \u0641\u0627\u06CC\u0644\u200C\u0647\u0627\u06CC\u0634 \u067E\u0627\u06A9 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0631\u0648\u0644\u200C\u0647\u0627\u06CC Routing \u06A9\u0647 \u0628\u0647 \u0627\u06CC\u0646 \u062E\u0631\u0648\u062C\u06CC \u0627\u0634\u0627\u0631\u0647 \u062F\u0627\u0631\u0646\u062F \u0647\u0645 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."),
                        okText: i18nT("\u062D\u0630\u0641"),
                        danger: true,
                    })))
                        return;
                    await run("d" + e.id, () => deleteExitAction(e.id), i18nTV("\u00AB\u27E60\u27E7\u00BB \u062D\u0630\u0641 \u0634\u062F", e.name));
                }}/>))}
                </div>
              </SlidePage>
              {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
            </>)}
        </section>

        {/* ── مانیتورینگ ── */}
        <ExitMonitor />
      </div>

      <Modal open={!!snip} onClose={() => setSnip(null)} title={i18nTV("JSON \u0627\u0648\u062A\u0628\u0627\u0646\u062F SOCKS \u00B7 \u27E60\u27E7", snip?.name ?? "")} wide>
        {snip && (<div className="space-y-3">
            <p className="text-xs leading-6 text-slate-500">{" " + i18nT("\u0627\u06CC\u0646 JSON \u0631\u0627 \u062F\u0631 \u067E\u0646\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u0631\u0648\u06CC \u0647\u0645\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0628\u0647\u200C\u0639\u0646\u0648\u0627\u0646 \u0627\u0648\u062A\u0628\u0627\u0646\u062F \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F. \u0622\u062F\u0631\u0633 \u0631\u0648\u06CC 127.0.0.1 \u0627\u0633\u062A.") + " "}</p>
            <textarea className="field ltr min-h-40 font-mono text-xs" dir="ltr" readOnly value={snip.json}/>
            <div className="flex justify-end">
              <CopyButton text={snip.json} label={i18nT("\u06A9\u067E\u06CC JSON")}/>
            </div>
          </div>)}
      </Modal>
    </div>);
}
function ExitStatus({ e, h }: {
    e: ExitItem;
    h?: Health;
}) {
    if (!e.enabled) {
        return (<span className="badge badge-mute text-[0.7rem]">
        <span className="dot"/>{i18nT("\u062E\u0627\u0645\u0648\u0634") + " "}</span>);
    }
    if (!h) {
        return (<span className="badge badge-warn text-[0.7rem]">
        <span className="dot"/>{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u062A\u0633\u062A") + " "}</span>);
    }
    if (h.down) {
        return (<span className="badge badge-bad text-[0.7rem]">
        <span className="dot"/>{i18nT("\u0642\u0637\u0639 / \u062A\u0627\u06CC\u0645\u200C\u0627\u0648\u062A") + " "}</span>);
    }
    if (h.latencyMs != null) {
        return (<span className="badge badge-ok text-[0.7rem]">
        <span className="dot"/>{i18nT("\u0633\u0627\u0644\u0645 \u00B7") + " "}{h.latencyMs} ms
      </span>);
    }
    return (<span className="badge badge-warn text-[0.7rem]">
      <span className="dot"/>{i18nT("\u062F\u0631 \u062D\u0627\u0644 \u062A\u0633\u062A") + " "}</span>);
}
function ExitCard({ e, h, checked, onCheck, busy, onToggle, onJson, onDelete, }: {
    e: ExitItem;
    h?: Health;
    checked: boolean;
    onCheck: () => void;
    busy: boolean;
    onToggle: (v: boolean) => void;
    onJson: () => void;
    onDelete: () => void;
}) {
    return (<div className={`flex flex-col gap-2 rounded-xl border p-3 transition ${checked ? "border-cyan-400/40 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <button type="button" role="checkbox" aria-checked={checked} aria-label={i18nTV("\u0627\u0646\u062A\u062E\u0627\u0628 \u27E60\u27E7", e.name)} onClick={onCheck} className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border transition ${checked ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent hover:border-white/40"}`}>
            <Icon name="check" size={12}/>
          </button>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{e.name}</span>
              <span className="badge badge-mute shrink-0 text-[0.7rem]">{e.kind === "tor" ? "Tor" : "Psiphon"}</span>
            </div>
          </div>
        </div>
        <Switch checked={e.enabled} label={i18nTV("\u0631\u0648\u0634\u0646/\u062E\u0627\u0645\u0648\u0634 \u27E60\u27E7", e.name)} disabled={busy} onChange={onToggle}/>
      </div>
      <div className="ltr text-[0.7rem] text-slate-500" dir="ltr">SOCKS 127.0.0.1:{e.socksPort}</div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <ExitStatus e={e} h={h}/>
        <div className="flex gap-1">
          <button className="btn btn-sm" disabled={busy} onClick={onJson} title={i18nT("JSON \u0627\u0648\u062A\u0628\u0627\u0646\u062F SOCKS")}>
            <Icon name="copy" size={13}/> JSON
          </button>
          <button className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" disabled={busy} title={i18nT("\u062D\u0630\u0641")} onClick={onDelete}>
            <Icon name="trash" size={14}/>
          </button>
        </div>
      </div>
    </div>);
}
function Field({ label, children }: {
    label: string;
    children: ReactNode;
}) {
    return (<div className="block min-w-0">
      <span className="mb-1.5 block text-center text-[0.72rem] font-medium text-slate-400">{label}</span>
      {children}
    </div>);
}
function RegionPicker({ title, options, allowAny, values, onPick, onClose, }: {
    title: string;
    options: RegionOpt[];
    allowAny: boolean;
    values: string[];
    onPick: (v: string[]) => void;
    onClose: () => void;
}) {
    const [q, setQ] = useState("");
    const [sel, setSel] = useState<string[]>(values);
    const list = options.filter((o) => `${o.name} ${o.code}`.toLowerCase().includes(q.trim().toLowerCase()));
    const has = (v: string) => sel.includes(v);
    const toggle = (v: string) => setSel((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));
    function confirm() {
        const ordered = [...sel].sort((a, b) => {
            if (a === "" && b !== "")
                return -1;
            if (b === "" && a !== "")
                return 1;
            return options.findIndex((o) => o.code === a) - options.findIndex((o) => o.code === b);
        });
        onPick(ordered);
    }
    return (<div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass modal flex max-h-[80vh] flex-col p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-bold">{title}</h3>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label={i18nT("\u0628\u0633\u062A\u0646")}>
            <Icon name="x"/>
          </button>
        </div>
        <input className="field mb-3" placeholder={i18nT("\u062C\u0633\u062A\u062C\u0648...")} value={q} onChange={(e) => setQ(e.target.value)}/>
        <div className="grid flex-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {allowAny && (<button type="button" onClick={() => toggle("")} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-start text-sm ${has("") ? "border-cyan-400/60 bg-cyan-400/15" : "border-white/10 hover:border-white/25"}`}>
              <span className="flex items-center gap-2">
                <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${has("") ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent"}`}>
                  <Icon name="check" size={11}/>
                </span>{" " + i18nT("\u0647\u0631 \u06A9\u0634\u0648\u0631") + " "}</span>
            </button>)}
          {list.map((o) => (<button key={o.code} type="button" onClick={() => toggle(o.code)} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-start text-sm ${has(o.code) ? "border-cyan-400/60 bg-cyan-400/15" : "border-white/10 hover:border-white/25"}`}>
              <span className="flex items-center gap-2">
                <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${has(o.code) ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent"}`}>
                  <Icon name="check" size={11}/>
                </span>
                {o.name}
              </span>
              <span className="ltr text-xs text-slate-500" dir="ltr">{o.code}</span>
            </button>))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{sel.length ? i18nTV("\u27E60\u27E7 \u0645\u0648\u0631\u062F \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F", sel.length) : i18nT("\u0686\u06CC\u0632\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u0646\u0634\u062F\u0647")}</span>
          <div className="flex gap-2">
            <button type="button" className="btn btn-sm" onClick={onClose}>{i18nT("\u0627\u0646\u0635\u0631\u0627\u0641")}</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={confirm}>{i18nT("\u062A\u0623\u06CC\u06CC\u062F \u0627\u0646\u062A\u062E\u0627\u0628")}</button>
          </div>
        </div>
      </div>
    </div>);
}
