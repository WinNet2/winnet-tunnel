"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createNodeAction, deleteNodeAction, nodeBundleAction, resetNodeTrafficAction, rotateNodeUuidAction, updateNodeAction } from "@/app/actions";
import { deleteNodesAction, setNodesEnabledAction } from "@/app/node-bulk-actions";
import { CopyButton, Empty, Field, Icon, Modal, PageHeader, Spinner, Switch, fmtBytes, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import type { NodeRow } from "@/lib/types";
const PER_PAGE = 9;
const STEPS = [
    { t: "\u0644\u0648\u06A9\u06CC\u0634\u0646 \u0628\u0633\u0627\u0632\u06CC\u062F", b: "\u0646\u0627\u0645 \u0648 \u0622\u06CC\u200C\u067E\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0631\u0627 \u0628\u062F\u0647\u06CC\u062F. \u067E\u0648\u0631\u062A SOCKS \u062E\u0648\u062F\u06A9\u0627\u0631 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0645\u06CC\u200C\u0634\u0648\u062F." },
    { t: "Bundle \u0631\u0627 \u062F\u0631 \u062E\u0627\u0631\u062C \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F", b: "\u067E\u0646\u0644 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u2190 \u00AB\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u06CC\u062C\u00BB \u2190 \u0686\u0633\u0628\u0627\u0646\u062F\u0646 Bundle." },
    { t: "Outbound \u067E\u0646\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646", b: "\u0646\u0648\u0639 SOCKS \u0628\u0627 \u0622\u062F\u0631\u0633 127.0.0.1 \u0648 \u067E\u0648\u0631\u062A \u0647\u0645\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646." },
];
export default function NodesView({ nodes, nextPort, traffic }: {
    nodes: NodeRow[];
    nextPort: number;
    traffic: Record<string, {
        up: number;
        down: number;
    }>;
}) {
    const router = useRouter();
    const { toast, notify, confirm } = useUI();
    const steps = STEPS.map((st) => ({ t: i18nT(st.t), b: i18nT(st.b) }));
    const [form, setForm] = useState<{
        id?: string;
        name: string;
        ip: string;
        port: string;
        limit: string;
    } | null>(null);
    const [bundle, setBundle] = useState<{
        node: NodeRow;
        bundle: string;
        snippet: string;
    } | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [page, setPage] = useState(0);
    const [sel, setSel] = useState<Set<string>>(new Set());
    const pages = Math.max(1, Math.ceil(nodes.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = nodes.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    const selected = nodes.filter((n) => sel.has(n.id));
    const pageAllSelected = items.length > 0 && items.every((n) => sel.has(n.id));
    useEffect(() => {
        const ids = new Set(nodes.map((n) => n.id));
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSel((prev) => {
            const next = new Set([...prev].filter((id) => ids.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [nodes]);
    const openNew = () => setForm({ name: "", ip: "", port: String(nextPort), limit: "0" });
    function toggleSel(id: string) {
        setSel((prev) => {
            const next = new Set(prev);
            if (next.has(id))
                next.delete(id);
            else
                next.add(id);
            return next;
        });
    }
    function togglePage() {
        setSel((prev) => {
            const next = new Set(prev);
            if (pageAllSelected)
                items.forEach((n) => next.delete(n.id));
            else
                items.forEach((n) => next.add(n.id));
            return next;
        });
    }
    async function save() {
        if (!form)
            return;
        setBusy("save");
        try {
            const port = Number(form.port);
            const limit = Math.max(0, Math.round(Number(form.limit) || 0));
            const r = form.id
                ? await updateNodeAction(form.id, { name: form.name, ip: form.ip, socksPort: port, trafficLimitGb: limit })
                : await createNodeAction(form.name, form.ip, port || undefined, limit);
            notify(r, form.id ? i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F") : i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"));
            if (r.ok) {
                setForm(null);
                router.refresh();
            }
        }
        finally {
            setBusy(null);
        }
    }
    async function toggle(n: NodeRow, v: boolean) {
        setBusy(n.id);
        try {
            const r = await updateNodeAction(n.id, { enabled: v });
            notify(r, v ? i18nTV("\u00AB\u27E60\u27E7\u00BB \u0641\u0639\u0627\u0644 \u0634\u062F", n.name) : i18nTV("\u00AB\u27E60\u27E7\u00BB \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F", n.name));
            router.refresh();
        }
        finally {
            setBusy(null);
        }
    }
    async function remove(n: NodeRow) {
        const ok = await confirm({
            title: i18nTV("\u062D\u0630\u0641 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u00AB\u27E60\u27E7\u00BB\u061F", n.name),
            body: i18nT("\u0627\u06CC\u0646\u0628\u0627\u0646\u062F SOCKS \u0627\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0648\u0627\u0628\u0633\u062A\u0647 \u0628\u0647 \u0622\u0646 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u062A\u0627\u0646\u0644\u0634 \u0642\u0637\u0639 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06AF\u0634\u062A \u0646\u06CC\u0633\u062A."),
            okText: i18nT("\u062D\u0630\u0641 \u0644\u0648\u06A9\u06CC\u0634\u0646"),
            danger: true,
        });
        if (!ok)
            return;
        setBusy(n.id);
        try {
            notify(await deleteNodeAction(n.id), i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u062D\u0630\u0641 \u0634\u062F"));
            router.refresh();
        }
        finally {
            setBusy(null);
        }
    }
    async function bulkToggle(v: boolean) {
        const list = selected.filter((n) => n.enabled !== v);
        if (list.length === 0) {
            toast("info", i18nT("\u0645\u0648\u0631\u062F\u06CC \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."));
            return;
        }
        setBusy("bulk");
        try {
            const r = await setNodesEnabledAction(list.map((n) => n.id), v);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nTV("\u27E60\u27E7 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u27E61\u27E7 \u0634\u062F", list.length, v ? i18nT("\u0641\u0639\u0627\u0644") : i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644")));
            setSel(new Set());
            router.refresh();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function bulkRemove() {
        if (selected.length === 0)
            return;
        const n = selected.length;
        const ok = await confirm({
            title: i18nTV("\u062D\u0630\u0641 \u27E60\u27E7 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647\u061F", n),
            body: i18nT("\u0627\u06CC\u0646\u0628\u0627\u0646\u062F SOCKS \u0648 \u0641\u0648\u0631\u0648\u0627\u0631\u062F\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F \u0648 \u062A\u0627\u0646\u0644\u200C\u0647\u0627\u06CC\u0634\u0627\u0646 \u0642\u0637\u0639 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u0642\u0627\u0628\u0644 \u0628\u0627\u0632\u06AF\u0634\u062A \u0646\u06CC\u0633\u062A."),
            okText: i18nT("\u062D\u0630\u0641"),
            danger: true,
        });
        if (!ok)
            return;
        setBusy("bulk");
        try {
            const r = await deleteNodesAction(selected.map((x) => x.id));
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nTV("\u27E60\u27E7 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u062D\u0630\u0641 \u0634\u062F", n));
            setSel(new Set());
            router.refresh();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function openBundle(n: NodeRow) {
        setBusy(n.id);
        try {
            const r = await nodeBundleAction(n.id);
            if (!r.ok || !r.data)
                return toast("error", r.error ?? i18nT("\u062E\u0637\u0627"));
            setBundle({ node: n, ...r.data });
        }
        finally {
            setBusy(null);
        }
    }
    async function rotateUuid(n: NodeRow) {
        const ok = await confirm({
            title: i18nTV("\u0686\u0631\u062E\u0634 UUID \u0644\u0648\u06A9\u06CC\u0634\u0646 \u00AB\u27E60\u27E7\u00BB\u061F", n.name),
            body: i18nT("Bundle \u0648 UUID \u0642\u0628\u0644\u06CC \u0628\u0627\u0637\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0628\u0627\u06CC\u062F Bundle \u062C\u062F\u06CC\u062F \u0631\u0627 \u062F\u0631 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F. \u0627\u062A\u0635\u0627\u0644 \u0641\u0639\u0644\u06CC \u0627\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0642\u0637\u0639 \u062E\u0648\u0627\u0647\u062F \u0634\u062F."),
            okText: i18nT("\u0686\u0631\u062E\u0634 UUID"),
            danger: true,
        });
        if (!ok)
            return;
        setBusy("rot" + n.id);
        try {
            const r = await rotateNodeUuidAction(n.id);
            notify(r, i18nT("UUID \u0686\u0631\u062E\u0627\u0646\u062F\u0647 \u0634\u062F\u061B Bundle \u0642\u0628\u0644\u06CC \u0628\u0627\u0637\u0644 \u0627\u0633\u062A"));
            if (r.ok && r.data)
                setBundle({ node: n, ...r.data });
            router.refresh();
        }
        finally {
            setBusy(null);
        }
    }
    async function resetTraffic(n: NodeRow) {
        const ok = await confirm({ title: i18nTV("\u0631\u06CC\u0633\u062A \u0634\u0645\u0627\u0631\u0646\u062F\u0647 \u062A\u0631\u0627\u0641\u06CC\u06A9 \u00AB\u27E60\u27E7\u00BB\u061F", n.name), body: i18nT("\u0634\u0645\u0627\u0631\u0646\u062F\u0647\u200C\u06CC \u0645\u0635\u0631\u0641 \u0648 \u0647\u0634\u062F\u0627\u0631 \u0633\u0642\u0641 \u0627\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0635\u0641\u0631 \u0645\u06CC\u200C\u0634\u0648\u062F."), okText: i18nT("\u0631\u06CC\u0633\u062A") });
        if (!ok)
            return;
        setBusy("tr" + n.id);
        try {
            notify(await resetNodeTrafficAction(n.id), i18nT("\u0634\u0645\u0627\u0631\u0646\u062F\u0647 \u062A\u0631\u0627\u0641\u06CC\u06A9 \u0635\u0641\u0631 \u0634\u062F"));
            router.refresh();
        }
        finally {
            setBusy(null);
        }
    }
    return (<div>
      <PageHeader title={i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627")} subtitle={i18nT("\u0647\u0631 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u06CC\u06A9 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u0647\u0631 \u06A9\u062F\u0627\u0645 \u06CC\u06A9 \u0622\u062F\u0631\u0633 SOCKS \u0644\u0648\u06A9\u0627\u0644 \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.")} actions={<button className="btn btn-primary" onClick={openNew}>
            <Icon name="plus" size={16}/>{" " + i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u062C\u062F\u06CC\u062F") + " "}</button>}/>

      <div className="glass mb-6 grid gap-4 p-5 md:grid-cols-3">
        {steps.map((s, i) => (<div key={s.t} className="flex gap-3">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-cyan-400/10 text-sm font-bold text-cyan-300">{i + 1}</span>
            <div className="min-w-0">
              <div className="text-sm font-semibold">{s.t}</div>
              <div className="mt-1 text-xs leading-6 text-slate-500">{s.b}</div>
            </div>
          </div>))}
      </div>

      {nodes.length === 0 ? (<Empty icon="nodes" title={i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646\u06CC \u0646\u062F\u0627\u0631\u06CC\u062F")} body={i18nT("\u0627\u0648\u0644\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0631\u0627 \u0628\u0633\u0627\u0632\u06CC\u062F \u062A\u0627 Bundle \u0648 \u0622\u062F\u0631\u0633 SOCKS \u0622\u0646 \u0631\u0627 \u0628\u06AF\u06CC\u0631\u06CC\u062F.")} action={<button className="btn btn-primary" onClick={openNew}><Icon name="plus" size={16}/>{" " + i18nT("\u0633\u0627\u062E\u062A \u0644\u0648\u06A9\u06CC\u0634\u0646")}</button>}/>) : (<>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm" onClick={togglePage}>
                {pageAllSelected ? i18nT("\u0644\u063A\u0648 \u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647") : i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647")}
              </button>
              <span className="text-xs tabular-nums text-slate-400">{selected.length}{" " + i18nT("\u0645\u0648\u0631\u062F \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0647")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm" disabled={selected.length === 0 || busy === "bulk"} onClick={() => bulkToggle(true)}>{" " + i18nT("\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
              <button type="button" className="btn btn-sm" disabled={selected.length === 0 || busy === "bulk"} onClick={() => bulkToggle(false)}>{" " + i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC") + " "}</button>
              <button type="button" className="btn btn-sm btn-danger" disabled={selected.length === 0 || busy === "bulk"} onClick={bulkRemove}>
                {busy === "bulk" ? <Spinner size={12}/> : <Icon name="trash" size={13}/>}{" " + i18nT("\u062D\u0630\u0641") + " "}</button>
            </div>
          </div>

          <SlidePage k={cur}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((n) => {
                const checked = sel.has(n.id);
                const tr = traffic[n.id] ?? { up: 0, down: 0 };
                const used = (tr.up || 0) + (tr.down || 0);
                const limBytes = (n.trafficLimitGb || 0) * 1024 ** 3;
                const pct = limBytes > 0 ? Math.min(100, Math.round((used / limBytes) * 100)) : 0;
                return (<div key={n.id} className={`glass flex flex-col gap-2.5 p-3 transition ${n.enabled ? "" : "opacity-70"} ${checked ? "ring-1 ring-cyan-400/60" : ""}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        <button type="button" role="checkbox" aria-checked={checked} aria-label={i18nTV("\u0627\u0646\u062A\u062E\u0627\u0628 \u27E60\u27E7", n.name)} onClick={() => toggleSel(n.id)} className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border transition ${checked ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent hover:border-white/40"}`}>
                          <Icon name="check" size={12}/>
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">{n.name}</span>
                            <span className={`badge text-[0.65rem] ${n.enabled ? "badge-ok" : "badge-mute"}`}>{n.enabled ? i18nT("\u0641\u0639\u0627\u0644") : i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644")}</span>
                          </div>
                          <div className="ltr mt-0.5 truncate text-[0.7rem] text-slate-500" dir="ltr">{n.ip || i18nT("IP \u062B\u0628\u062A \u0646\u0634\u062F\u0647")}</div>
                        </div>
                      </div>
                      <Switch checked={n.enabled} disabled={busy === n.id} onChange={(v) => toggle(n, v)} label={i18nTV("\u0641\u0639\u0627\u0644/\u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u27E60\u27E7", n.name)}/>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-2">
                      <span className="ltr text-xs font-medium text-cyan-200" dir="ltr">127.0.0.1:{n.socksPort}</span>
                      <CopyButton text={`127.0.0.1:${n.socksPort}`}/>
                    </div>

                    <div className="rounded-lg border border-white/[0.05] px-2.5 py-2 text-[0.7rem] text-slate-400">
                      <div className="flex items-center justify-between gap-2">
                        <span>{i18nT("\u062A\u0631\u0627\u0641\u06CC\u06A9:") + " "}{fmtBytes(used)}{n.trafficLimitGb > 0 ? i18nTV(" \u0627\u0632 \u27E60\u27E7 GB", n.trafficLimitGb) : ""}</span>
                        {used > 0 && (<button className="btn btn-ghost btn-sm px-2 py-0.5 text-[0.65rem]" disabled={busy === "tr" + n.id} onClick={() => resetTraffic(n)}>{" " + i18nT("\u0631\u06CC\u0633\u062A") + " "}</button>)}
                      </div>
                      {n.trafficLimitGb > 0 && (<div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                          <div className={`h-full ${pct >= 100 ? "bg-rose-400" : pct >= 80 ? "bg-amber-400" : "bg-cyan-400"}`} style={{ width: `${pct}%` }}/>
                        </div>)}
                    </div>

                    <div className="mt-auto flex items-center gap-1.5 pt-1">
                      <button className="btn btn-sm" onClick={() => openBundle(n)} disabled={busy === n.id}>
                        {busy === n.id ? <Spinner size={13}/> : <Icon name="link" size={13}/>} Bundle
                      </button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setForm({ id: n.id, name: n.name, ip: n.ip, port: String(n.socksPort), limit: String(n.trafficLimitGb || 0) })} disabled={busy === n.id}>
                        <Icon name="edit" size={13}/>{" " + i18nT("\u0648\u06CC\u0631\u0627\u06CC\u0634") + " "}</button>
                      <button className="btn btn-ghost btn-sm mr-auto text-slate-500 hover:text-rose-300" onClick={() => remove(n)} disabled={busy === n.id} aria-label={i18nT("\u062D\u0630\u0641")}>
                        <Icon name="trash" size={13}/>
                      </button>
                    </div>
                  </div>);
            })}
            </div>
          </SlidePage>
          {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
        </>)}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? i18nT("\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0644\u0648\u06A9\u06CC\u0634\u0646") : i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 \u062C\u062F\u06CC\u062F")}>
        {form && (<div className="space-y-4">
            <Field label={i18nT("\u0646\u0627\u0645 \u0644\u0648\u06A9\u06CC\u0634\u0646")} hint={i18nT("\u0645\u062B\u0644\u0627\u064B Germany")}>
              <input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Germany" autoFocus/>
            </Field>
            <Field label={i18nT("\u0622\u06CC\u200C\u067E\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C (\u0627\u062E\u062A\u06CC\u0627\u0631\u06CC)")} hint={i18nT("\u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u0646\u0645\u0627\u06CC\u0634.")}>
              <input className="field ltr" dir="ltr" value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value })} placeholder="1.2.3.4"/>
            </Field>
            <Field label={i18nT("\u067E\u0648\u0631\u062A SOCKS \u0644\u0648\u06A9\u0627\u0644")} hint={i18nT("\u0641\u0642\u0637 \u0631\u0648\u06CC 127.0.0.1 \u06AF\u0648\u0634 \u0645\u06CC\u200C\u062F\u0647\u062F.")}>
              <div className="flex gap-2">
                <input className="field ltr" dir="ltr" type="number" min={1} max={65535} step={1} value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value.replace(/\D/g, "") })}/>
                <button type="button" className="btn" onClick={() => setForm({ ...form, port: String(nextPort) })} title={i18nT("\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062E\u0648\u062F\u06A9\u0627\u0631")}><Icon name="dice" size={16}/></button>
              </div>
            </Field>
            <Field label={i18nT("\u0633\u0642\u0641 \u062A\u0631\u0627\u0641\u06CC\u06A9 (GB)")} hint={i18nT("\u06F0 = \u0628\u062F\u0648\u0646 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A. \u0645\u062C\u0645\u0648\u0639 \u0622\u067E\u0644\u0648\u062F \u0648 \u062F\u0627\u0646\u0644\u0648\u062F\u061B \u0628\u0627 \u0639\u0628\u0648\u0631 \u0627\u0632 \u06F8\u06F0\u066A \u0648 \u06F1\u06F0\u06F0\u066A \u0647\u0634\u062F\u0627\u0631 \u0645\u06CC\u200C\u062F\u0647\u062F.")}>
              <input className="field ltr" dir="ltr" type="number" min={0} step={1} value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value.replace(/\D/g, "") })} placeholder="0"/>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn" onClick={() => setForm(null)}>{i18nT("\u0627\u0646\u0635\u0631\u0627\u0641")}</button>
              <button className="btn btn-primary" onClick={save} disabled={busy === "save"}>
                {busy === "save" && <Spinner />} {form.id ? i18nT("\u0630\u062E\u06CC\u0631\u0647") : i18nT("\u0633\u0627\u062E\u062A \u0644\u0648\u06A9\u06CC\u0634\u0646")}
              </button>
            </div>
          </div>)}
      </Modal>

      <Modal open={!!bundle} onClose={() => setBundle(null)} title={i18nTV("\u0631\u0627\u0647\u0646\u0645\u0627\u06CC \u0627\u062A\u0635\u0627\u0644 \u00AB\u27E60\u27E7\u00BB", bundle?.node.name ?? "")} wide>
        {bundle && (<div className="space-y-5 text-sm leading-7">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <b>{i18nT("\u06F1) Bundle \u0631\u0627 \u062F\u0631 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F")}</b>
                <span className="flex flex-wrap gap-2">
                  <button className="btn btn-sm btn-danger" disabled={busy === "rot" + bundle.node.id} onClick={() => rotateUuid(bundle.node)}>
                    {busy === "rot" + bundle.node.id ? <Spinner size={13}/> : <Icon name="refresh" size={13}/>}{" " + i18nT("\u0686\u0631\u062E\u0634 UUID") + " "}</button>
                  <CopyButton text={bundle.bundle} label={i18nT("\u06A9\u067E\u06CC Bundle")}/>
                </span>
              </div>
              <pre className="code max-h-32">{bundle.bundle}</pre>
              <p className="mt-2 text-xs text-slate-500">{i18nT("\u0627\u06CC\u0646 Bundle \u0634\u0627\u0645\u0644 UUID \u0645\u062D\u0631\u0645\u0627\u0646\u0647\u200C\u06CC \u0647\u0645\u06CC\u0646 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0627\u0633\u062A.")}</p>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <b>{i18nT("\u06F2) Outbound \u067E\u0646\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646")}</b>
                <CopyButton text={bundle.snippet} label={i18nT("\u06A9\u067E\u06CC JSON")}/>
              </div>
              <pre className="code">{bundle.snippet}</pre>
              <p className="mt-2 text-xs text-slate-500">{i18nT("\u062F\u0631 Routing \u067E\u0646\u0644 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646\u060C \u0627\u06CC\u0646\u0628\u0627\u0646\u062F \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0627 \u0628\u0647 \u0627\u06CC\u0646 Outbound \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.")}</p>
            </div>
          </div>)}
      </Modal>
    </div>);
}
