"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createForwardAction, deleteForwardAction, toggleForwardAction } from "@/app/actions";
import { deleteForwardsAction, setForwardsEnabledAction } from "@/app/forward-bulk-actions";
import { Empty, Field, Icon, Modal, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import type { ForwardRow, NodeRow } from "@/lib/types";

const PER_PAGE = 12;

export default function ForwardsView({ forwards, nodes }: { forwards: ForwardRow[]; nodes: NodeRow[] }) {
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
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSel((prev) => {
      const next = new Set(prev);
      if (pageAllSelected) items.forEach((f) => next.delete(f.id));
      else items.forEach((f) => next.add(f.id));
      return next;
    });
  }

  async function create() {
    if (!form) return;
    setBusy("create");
    try {
      const r = await createForwardAction({ ...form, localPort: Number(form.localPort), targetPort: Number(form.targetPort) });
      notify(r, "فوروارد ساخته شد");
      if (r.ok) {
        setForm(null);
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function toggle(f: ForwardRow, v: boolean) {
    setBusy(String(f.id));
    try {
      notify(await toggleForwardAction(f.id, v), v ? "فعال شد" : "غیرفعال شد");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function remove(f: ForwardRow) {
    if (!(await confirm({ title: `حذف فوروارد «${f.name}»؟`, body: `پورت ${f.localPort} بسته می‌شود.`, okText: "حذف", danger: true }))) return;
    setBusy(String(f.id));
    try {
      notify(await deleteForwardAction(f.id), "حذف شد");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function bulkToggle(v: boolean) {
    const list = selected.filter((f) => f.enabled !== v);
    if (list.length === 0) {
      toast("info", "موردی برای تغییر وجود ندارد.");
      return;
    }
    setBusy("bulk");
    try {
      const r = await setForwardsEnabledAction(list.map((f) => f.id), v);
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, `${list.length} فوروارد ${v ? "فعال" : "غیرفعال"} شد`);
      setSel(new Set());
      router.refresh();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function bulkRemove() {
    if (selected.length === 0) return;
    const n = selected.length;
    if (!(await confirm({ title: `حذف ${n} فوروارد انتخاب‌شده؟`, body: "پورت‌های آن‌ها بسته می‌شود.", okText: "حذف", danger: true }))) return;
    setBusy("bulk");
    try {
      const r = await deleteForwardsAction(selected.map((f) => f.id));
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, `${n} فوروارد حذف شد`);
      setSel(new Set());
      router.refresh();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  const nodeName = (id: string) => nodes.find((n) => n.id === id)?.name ?? "—";

  return (
    <div>
      <PageHeader
        title="فوروارد پورت"
        subtitle="یک پورت روی ایران را از تانل یک لوکیشن به مقصد مشخص می‌رساند. برای اینباند کاربران لازم نیست."
        actions={
          <button className="btn btn-primary" onClick={() => (nodes.length ? setForm(blank) : toast("warn", "اول یک لوکیشن بسازید."))}>
            <Icon name="plus" size={16} /> فوروارد جدید
          </button>
        }
      />

      {forwards.length === 0 ? (
        <Empty icon="forward" title="فورواردی ندارید" body="اختیاری است؛ برای رساندن یک پورت ایران به مقصدی از طریق تانل بسازید." />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm" onClick={togglePage}>
                {pageAllSelected ? "لغو انتخاب این صفحه" : "انتخاب این صفحه"}
              </button>
              <span className="text-xs tabular-nums text-slate-400">{selected.length} مورد انتخاب شده</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-sm" disabled={selected.length === 0 || busy === "bulk"} onClick={() => bulkToggle(true)}>
                فعال‌سازی
              </button>
              <button type="button" className="btn btn-sm" disabled={selected.length === 0 || busy === "bulk"} onClick={() => bulkToggle(false)}>
                غیرفعال‌سازی
              </button>
              <button type="button" className="btn btn-sm btn-danger" disabled={selected.length === 0 || busy === "bulk"} onClick={bulkRemove}>
                {busy === "bulk" ? <Spinner size={12} /> : <Icon name="trash" size={13} />} حذف
              </button>
            </div>
          </div>

          <SlidePage k={cur}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((f) => {
                const checked = sel.has(f.id);
                return (
                  <div
                    key={f.id}
                    className={`glass flex items-center justify-between gap-3 p-3 transition ${f.enabled ? "" : "opacity-60"} ${checked ? "ring-1 ring-cyan-400/60" : ""}`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        aria-label="انتخاب"
                        onClick={() => toggleSel(f.id)}
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded border transition ${checked ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent hover:border-white/40"}`}
                      >
                        <Icon name="check" size={12} />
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
                      <Switch checked={f.enabled} disabled={busy === String(f.id)} onChange={(v) => toggle(f, v)} label="فعال" />
                      <button className="btn btn-sm btn-danger" onClick={() => remove(f)} disabled={busy === String(f.id)} aria-label="حذف">
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </SlidePage>
          <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)} />
        </>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title="فوروارد جدید">
        {form && (
          <div className="space-y-4">
            <Field label="نام"><input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
            <Field label="لوکیشن (خروج از تانل)">
              <select className="field" value={form.nodeId} onChange={(e) => setForm({ ...form, nodeId: e.target.value })}>
                {nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="پورت روی ایران"><input className="field ltr" dir="ltr" inputMode="numeric" value={form.localPort} onChange={(e) => setForm({ ...form, localPort: e.target.value.replace(/\D/g, "") })} /></Field>
              <Field label="شبکه">
                <select className="field" value={form.network} onChange={(e) => setForm({ ...form, network: e.target.value })}>
                  <option value="tcp">TCP</option>
                  <option value="udp">UDP</option>
                  <option value="tcp,udp">TCP + UDP</option>
                </select>
              </Field>
              <Field label="آدرس مقصد"><input className="field ltr" dir="ltr" value={form.targetHost} onChange={(e) => setForm({ ...form, targetHost: e.target.value })} placeholder="example.com" /></Field>
              <Field label="پورت مقصد"><input className="field ltr" dir="ltr" inputMode="numeric" value={form.targetPort} onChange={(e) => setForm({ ...form, targetPort: e.target.value.replace(/\D/g, "") })} /></Field>
            </div>
            <p className="text-xs leading-6 text-slate-500">مقصد از سمت سرور خارج باز می‌شود و باید آدرس عمومی باشد؛ آدرس‌های داخلی مسدود هستند.</p>
            <div className="flex justify-end gap-2 pt-1">
              <button className="btn" onClick={() => setForm(null)}>انصراف</button>
              <button className="btn btn-primary" onClick={create} disabled={busy === "create"}>{busy === "create" && <Spinner />} ساخت</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
