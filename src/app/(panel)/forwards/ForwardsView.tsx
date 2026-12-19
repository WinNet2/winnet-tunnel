"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createForwardAction, deleteForwardAction, toggleForwardAction } from "@/app/actions";
import { deleteForwardsAction, setForwardsEnabledAction } from "@/app/forward-bulk-actions";
import { Empty, Field, Icon, Modal, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import type { ForwardRow, NodeRow } from "@/lib/types";
const PER_PAGE = 12;
export default function ForwardsView({ forwards, nodes }: {
    forwards: ForwardRow[];
    nodes: NodeRow[];
}) {
    const router = useRouter();
    const { notify, confirm, toast } = useUI();
    const blank = { name: "", nodeId: nodes[0]?.id ?? "", localPort: "", targetHost: "", targetPort: "", network: "tcp" };
    const [form, setForm] = useState<typeof blank | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [page, setPage] = useState(0);
    const [sel, setSel] = useState<Set<number>>(new Set());
    const pages = Math.max(1, Math.ceil(forwards.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = forwards.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    const selected = forwards.filter((f) => sel.has(f.id));
    const pageAllSelected = items.length > 0 && items.every((f) => sel.has(f.id));
    useEffect(() => {
        const ids = new Set(forwards.map((f) => f.id));
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSel((prev) => {
            const next = new Set([...prev].filter((id) => ids.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [forwards]);
    function toggleSel(id: number) {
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
                items.forEach((f) => next.delete(f.id));
            else
                items.forEach((f) => next.add(f.id));
            return next;
        });
    }
    async function create() {
        if (!form)
            return;
        setBusy("create");
        try {
            const r = await createForwardAction({ ...form, localPort: Number(form.localPort), targetPort: Number(form.targetPort) });
            notify(r, i18nT("\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"));
            if (r.ok) {
                setForm(null);
                router.refresh();
            }
        }
        finally {
            setBusy(null);
        }
    }
    async function toggle(f: ForwardRow, v: boolean) {
        setBusy(String(f.id));
        try {
            notify(await toggleForwardAction(f.id, v), v ? i18nT("\u0641\u0639\u0627\u0644 \u0634\u062F") : i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0634\u062F"));
            router.refresh();
        }
        finally {
            setBusy(null);
        }
    }
    async function remove(f: ForwardRow) {
        if (!(await confirm({ title: i18nTV("\u062D\u0630\u0641 \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u00AB\u27E60\u27E7\u00BB\u061F", f.name), body: i18nTV("\u067E\u0648\u0631\u062A \u27E60\u27E7 \u0628\u0633\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.", f.localPort), okText: i18nT("\u062D\u0630\u0641"), danger: true })))
            return;
        setBusy(String(f.id));
        try {
            notify(await deleteForwardAction(f.id), i18nT("\u062D\u0630\u0641 \u0634\u062F"));
            router.refresh();
        }
        finally {
            setBusy(null);
        }
    }
    async function bulkToggle(v: boolean) {
        const list = selected.filter((f) => f.enabled !== v);
        if (list.length === 0) {
            toast("info", i18nT("\u0645\u0648\u0631\u062F\u06CC \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F."));
            return;
        }
        setBusy("bulk");
        try {
            const r = await setForwardsEnabledAction(list.map((f) => f.id), v);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nTV("\u27E60\u27E7 \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u27E61\u27E7 \u0634\u062F", list.length, v ? i18nT("\u0641\u0639\u0627\u0644") : i18nT("\u063A\u06CC\u0631\u0641\u0639\u0627\u0644")));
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
        if (!(await confirm({ title: i18nTV("\u062D\u0630\u0641 \u27E60\u27E7 \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647\u061F", n), body: i18nT("\u067E\u0648\u0631\u062A\u200C\u0647\u0627\u06CC \u0622\u0646\u200C\u0647\u0627 \u0628\u0633\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F."), okText: i18nT("\u062D\u0630\u0641"), danger: true })))
            return;
        setBusy("bulk");
        try {
            const r = await deleteForwardsAction(selected.map((f) => f.id));
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nTV("\u27E60\u27E7 \u0641\u0648\u0631\u0648\u0627\u0631\u062F \u062D\u0630\u0641 \u0634\u062F", n));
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
    const nodeName = (id: string) => nodes.find((n) => n.id === id)?.name ?? "—";
    return (<div>
      <PageHeader title={i18nT("\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u067E\u0648\u0631\u062A")} subtitle={i18nT("\u06CC\u06A9 \u067E\u0648\u0631\u062A \u0631\u0648\u06CC \u0627\u06CC\u0631\u0627\u0646 \u0631\u0627 \u0627\u0632 \u062A\u0627\u0646\u0644 \u06CC\u06A9 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0628\u0647 \u0645\u0642\u0635\u062F \u0645\u0634\u062E\u0635 \u0645\u06CC\u200C\u0631\u0633\u0627\u0646\u062F. \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646\u0628\u0627\u0646\u062F \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0644\u0627\u0632\u0645 \u0646\u06CC\u0633\u062A.")} actions={<button className="btn btn-primary" onClick={() => (nodes.length ? setForm(blank) : toast("warn", i18nT("\u0627\u0648\u0644 \u06CC\u06A9 \u0644\u0648\u06A9\u06CC\u0634\u0646 \u0628\u0633\u0627\u0632\u06CC\u062F.")))}>
            <Icon name="plus" size={16}/>{" " + i18nT("\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u062C\u062F\u06CC\u062F") + " "}</button>}/>

      {forwards.length === 0 ? (<Empty icon="forward" title={i18nT("\u0641\u0648\u0631\u0648\u0627\u0631\u062F\u06CC \u0646\u062F\u0627\u0631\u06CC\u062F")} body={i18nT("\u0627\u062E\u062A\u06CC\u0627\u0631\u06CC \u0627\u0633\u062A\u061B \u0628\u0631\u0627\u06CC \u0631\u0633\u0627\u0646\u062F\u0646 \u06CC\u06A9 \u067E\u0648\u0631\u062A \u0627\u06CC\u0631\u0627\u0646 \u0628\u0647 \u0645\u0642\u0635\u062F\u06CC \u0627\u0632 \u0637\u0631\u06CC\u0642 \u062A\u0627\u0646\u0644 \u0628\u0633\u0627\u0632\u06CC\u062F.")}/>) : (<>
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
              {items.map((f) => {
                const checked = sel.has(f.id);
                return (<div key={f.id} className={`glass flex items-center justify-between gap-3 p-3 transition ${f.enabled ? "" : "opacity-60"} ${checked ? "ring-1 ring-cyan-400/60" : ""}`}>
                    <div className="flex min-w-0 items-center gap-2">
                      <button type="button" role="checkbox" aria-checked={checked} aria-label={i18nT("\u0627\u0646\u062A\u062E\u0627\u0628")} onClick={() => toggleSel(f.id)} className={`grid h-5 w-5 shrink-0 place-items-center rounded border transition ${checked ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent hover:border-white/40"}`}>
                        <Icon name="check" size={12}/>
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-bold">{f.name}</span>
                          <span className="badge badge-mute">{nodeName(f.nodeId)}</span>
                          <span className="badge badge-mute uppercase">{f.network}</span>
                        </div>
                        <div className="ltr mt-1 truncate text-xs text-slate-400" dir="ltr">
                          :{f.localPort} → {f.targetHost}:{f.targetPort}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Switch checked={f.enabled} disabled={busy === String(f.id)} onChange={(v) => toggle(f, v)} label={i18nT("\u0641\u0639\u0627\u0644")}/>
                      <button className="btn btn-sm btn-danger" onClick={() => remove(f)} disabled={busy === String(f.id)} aria-label={i18nT("\u062D\u0630\u0641")}>
                        <Icon name="trash" size={14}/>
                      </button>
                    </div>
                  </div>);
            })}
            </div>
          </SlidePage>
          <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>
        </>)}

      <Modal open={!!form} onClose={() => setForm(null)} title={i18nT("\u0641\u0648\u0631\u0648\u0627\u0631\u062F \u062C\u062F\u06CC\u062F")}>
        {form && (<div className="space-y-4">
            <Field label={i18nT("\u0646\u0627\u0645")}><input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus/></Field>
            <Field label={i18nT("\u0644\u0648\u06A9\u06CC\u0634\u0646 (\u062E\u0631\u0648\u062C \u0627\u0632 \u062A\u0627\u0646\u0644)")}>
              <select className="field" value={form.nodeId} onChange={(e) => setForm({ ...form, nodeId: e.target.value })}>
                {nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={i18nT("\u067E\u0648\u0631\u062A \u0631\u0648\u06CC \u0627\u06CC\u0631\u0627\u0646")}><input className="field ltr" dir="ltr" type="number" min={1} max={65535} step={1} value={form.localPort} onChange={(e) => setForm({ ...form, localPort: e.target.value.replace(/\D/g, "") })}/></Field>
              <Field label={i18nT("\u0634\u0628\u06A9\u0647")}>
                <select className="field" value={form.network} onChange={(e) => setForm({ ...form, network: e.target.value })}>
                  <option value="tcp">TCP</option>
                  <option value="udp">UDP</option>
                  <option value="tcp,udp">TCP + UDP</option>
                </select>
              </Field>
              <Field label={i18nT("\u0622\u062F\u0631\u0633 \u0645\u0642\u0635\u062F")}><input className="field ltr" dir="ltr" value={form.targetHost} onChange={(e) => setForm({ ...form, targetHost: e.target.value })} placeholder="example.com"/></Field>
              <Field label={i18nT("\u067E\u0648\u0631\u062A \u0645\u0642\u0635\u062F")}><input className="field ltr" dir="ltr" type="number" min={1} max={65535} step={1} value={form.targetPort} onChange={(e) => setForm({ ...form, targetPort: e.target.value.replace(/\D/g, "") })}/></Field>
            </div>
            <p className="text-xs leading-6 text-slate-500">{i18nT("\u0645\u0642\u0635\u062F \u0627\u0632 \u0633\u0645\u062A \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C \u0628\u0627\u0632 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0628\u0627\u06CC\u062F \u0622\u062F\u0631\u0633 \u0639\u0645\u0648\u0645\u06CC \u0628\u0627\u0634\u062F\u061B \u0622\u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u062F\u0627\u062E\u0644\u06CC \u0645\u0633\u062F\u0648\u062F \u0647\u0633\u062A\u0646\u062F.")}</p>
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn" onClick={() => setForm(null)}>{i18nT("\u0627\u0646\u0635\u0631\u0627\u0641")}</button>
              <button className="btn btn-primary" onClick={create} disabled={busy === "create"}>{busy === "create" && <Spinner />}{" " + i18nT("\u0633\u0627\u062E\u062A")}</button>
            </div>
          </div>)}
      </Modal>
    </div>);
}
