"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createNodeAction, deleteNodeAction, nodeBundleAction, updateNodeAction } from "@/app/actions";
import { deleteNodesAction, setNodesEnabledAction } from "@/app/node-bulk-actions";
import { CopyButton, Empty, Field, Icon, Modal, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import type { NodeRow } from "@/lib/types";

const PER_PAGE = 9;

const STEPS = [
  { t: "لوکیشن بسازید", b: "نام و آی‌پی سرور خارج را بدهید. پورت SOCKS خودکار پیشنهاد می‌شود." },
  { t: "Bundle را در خارج وارد کنید", b: "پنل سرور خارج ← «اتصال بریج» ← چسباندن Bundle." },
  { t: "Outbound پنل کاربران", b: "نوع SOCKS با آدرس 127.0.0.1 و پورت همین لوکیشن." },
];

export default function NodesView({ nodes, nextPort }: { nodes: NodeRow[]; nextPort: number }) {
  const router = useRouter();
  const { toast, notify, confirm } = useUI();
  const [form, setForm] = useState<{ id?: string; name: string; ip: string; port: string } | null>(null);
  const [bundle, setBundle] = useState<{ node: NodeRow; bundle: string; snippet: string } | null>(null);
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
    setSel((prev) => {
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [nodes]);

  const openNew = () => setForm({ name: "", ip: "", port: String(nextPort) });

  function toggleSel(id: string) {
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
      if (pageAllSelected) items.forEach((n) => next.delete(n.id));
      else items.forEach((n) => next.add(n.id));
      return next;
    });
  }

  async function save() {
    if (!form) return;
    setBusy("save");
    try {
      const port = Number(form.port);
      const r = form.id
        ? await updateNodeAction(form.id, { name: form.name, ip: form.ip, socksPort: port })
        : await createNodeAction(form.name, form.ip, port || undefined);
      notify(r, form.id ? "لوکیشن ذخیره شد" : "لوکیشن ساخته شد");
      if (r.ok) {
        setForm(null);
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function toggle(n: NodeRow, v: boolean) {
    setBusy(n.id);
    try {
      const r = await updateNodeAction(n.id, { enabled: v });
      notify(r, v ? `«${n.name}» فعال شد` : `«${n.name}» غیرفعال شد`);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function remove(n: NodeRow) {
    const ok = await confirm({
      title: `حذف لوکیشن «${n.name}»؟`,
      body: "اینباند SOCKS این لوکیشن و فورواردهای وابسته به آن حذف می‌شوند و تانلش قطع می‌شود. این کار قابل بازگشت نیست.",
      okText: "حذف لوکیشن",
      danger: true,
    });
    if (!ok) return;
    setBusy(n.id);
    try {
      notify(await deleteNodeAction(n.id), "لوکیشن حذف شد");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function bulkToggle(v: boolean) {
    const list = selected.filter((n) => n.enabled !== v);
    if (list.length === 0) {
      toast("info", "موردی برای تغییر وجود ندارد.");
      return;
    }
    setBusy("bulk");
    try {
      const r = await setNodesEnabledAction(list.map((n) => n.id), v);
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, `${list.length} لوکیشن ${v ? "فعال" : "غیرفعال"} شد`);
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
    const ok = await confirm({
      title: `حذف ${n} لوکیشن انتخاب‌شده؟`,
      body: "اینباند SOCKS و فورواردهای این لوکیشن‌ها حذف می‌شوند و تانل‌هایشان قطع می‌شود. این کار قابل بازگشت نیست.",
      okText: "حذف",
      danger: true,
    });
    if (!ok) return;
    setBusy("bulk");
    try {
      const r = await deleteNodesAction(selected.map((x) => x.id));
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, `${n} لوکیشن حذف شد`);
      setSel(new Set());
      router.refresh();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function openBundle(n: NodeRow) {
    setBusy(n.id);
    try {
      const r = await nodeBundleAction(n.id);
      if (!r.ok || !r.data) return toast("error", r.error ?? "خطا");
      setBundle({ node: n, ...r.data });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="لوکیشن‌ها"
        subtitle="هر لوکیشن یک سرور خارج است؛ برای هر کدام یک آدرس SOCKS لوکال ساخته می‌شود."
        actions={
          <button className="btn btn-primary" onClick={openNew}>
            <Icon name="plus" size={16} /> لوکیشن جدید
          </button>
        }
      />

      <div className="glass mb-6 grid gap-4 p-5 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <div key={s.t} className="flex gap-3">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-cyan-400/10 text-sm font-bold text-cyan-300">{i + 1}</span>
            <div className="min-w-0">
              <div className="text-sm font-semibold">{s.t}</div>
              <div className="mt-1 text-xs leading-6 text-slate-500">{s.b}</div>
            </div>
          </div>
        ))}
      </div>

      {nodes.length === 0 ? (
        <Empty icon="nodes" title="لوکیشنی ندارید" body="اولین لوکیشن را بسازید تا Bundle و آدرس SOCKS آن را بگیرید." action={<button className="btn btn-primary" onClick={openNew}><Icon name="plus" size={16} /> ساخت لوکیشن</button>} />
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
              {items.map((n) => {
                const checked = sel.has(n.id);
                return (
                  <div
                    key={n.id}
                    className={`glass flex flex-col gap-2.5 p-3 transition ${n.enabled ? "" : "opacity-70"} ${checked ? "ring-1 ring-cyan-400/60" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          aria-label={`انتخاب ${n.name}`}
                          onClick={() => toggleSel(n.id)}
                          className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border transition ${checked ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent hover:border-white/40"}`}
                        >
                          <Icon name="check" size={12} />
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">{n.name}</span>
                            <span className={`badge text-[0.65rem] ${n.enabled ? "badge-ok" : "badge-mute"}`}>{n.enabled ? "فعال" : "غیرفعال"}</span>
                          </div>
                          <div className="ltr mt-0.5 truncate text-[0.7rem] text-slate-500" dir="ltr">{n.ip || "IP ثبت نشده"}</div>
                        </div>
                      </div>
                      <Switch checked={n.enabled} disabled={busy === n.id} onChange={(v) => toggle(n, v)} label={`فعال/غیرفعال ${n.name}`} />
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-2">
                      <span className="ltr text-xs font-medium text-cyan-200" dir="ltr">127.0.0.1:{n.socksPort}</span>
                      <CopyButton text={`127.0.0.1:${n.socksPort}`} />
                    </div>

                    <div className="mt-auto flex items-center gap-1.5 pt-1">
                      <button className="btn btn-sm" onClick={() => openBundle(n)} disabled={busy === n.id}>
                        {busy === n.id ? <Spinner size={13} /> : <Icon name="link" size={13} />} Bundle
                      </button>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => setForm({ id: n.id, name: n.name, ip: n.ip, port: String(n.socksPort) })}
                        disabled={busy === n.id}
                      >
                        <Icon name="edit" size={13} /> ویرایش
                      </button>
                      <button
                        className="btn btn-ghost btn-sm mr-auto text-slate-500 hover:text-rose-300"
                        onClick={() => remove(n)}
                        disabled={busy === n.id}
                        aria-label="حذف"
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </SlidePage>
          {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)} />}
        </>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? "ویرایش لوکیشن" : "لوکیشن جدید"}>
        {form && (
          <div className="space-y-4">
            <Field label="نام لوکیشن" hint="مثلاً Germany">
              <input className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Germany" autoFocus />
            </Field>
            <Field label="آی‌پی سرور خارج (اختیاری)" hint="فقط برای نمایش.">
              <input className="field ltr" dir="ltr" value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value })} placeholder="1.2.3.4" />
            </Field>
            <Field label="پورت SOCKS لوکال" hint="فقط روی 127.0.0.1 گوش می‌دهد.">
              <div className="flex gap-2">
                <input className="field ltr" dir="ltr" inputMode="numeric" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value.replace(/\D/g, "") })} />
                <button type="button" className="btn" onClick={() => setForm({ ...form, port: String(nextPort) })} title="پیشنهاد خودکار"><Icon name="dice" size={16} /></button>
              </div>
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <button className="btn" onClick={() => setForm(null)}>انصراف</button>
              <button className="btn btn-primary" onClick={save} disabled={busy === "save"}>
                {busy === "save" && <Spinner />} {form.id ? "ذخیره" : "ساخت لوکیشن"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!bundle} onClose={() => setBundle(null)} title={`راهنمای اتصال «${bundle?.node.name ?? ""}»`} wide>
        {bundle && (
          <div className="space-y-5 text-sm leading-7">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <b>۱) Bundle را در سرور خارج وارد کنید</b>
                <CopyButton text={bundle.bundle} label="کپی Bundle" />
              </div>
              <pre className="code max-h-32">{bundle.bundle}</pre>
              <p className="mt-2 text-xs text-slate-500">این Bundle شامل UUID محرمانه‌ی همین لوکیشن است.</p>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <b>۲) Outbound پنل کاربران</b>
                <CopyButton text={bundle.snippet} label="کپی JSON" />
              </div>
              <pre className="code">{bundle.snippet}</pre>
              <p className="mt-2 text-xs text-slate-500">در Routing پنل کاربران، اینباند کاربران را به این Outbound بفرستید.</p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
