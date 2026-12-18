"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  createExitAction,
  deleteExitAction,
  getExitMonAction,
  getExitsAction,
  savePsiConfigAction,
  toggleExitAction,
  type ExitItem,
  type ExitsData,
} from "@/app/exit-actions";
import { bulkExitAction, type BulkOp } from "@/app/exit-bulk-actions";
import { exitSnippetAction } from "@/app/exit-snippet-actions";
import { CopyButton, Empty, Icon, Modal, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import { PSI_REGIONS, TOR_REGIONS, type RegionOpt } from "@/lib/regions";
import ExitMonitor from "./ExitMonitor";

type Kind = "psiphon" | "tor";
type Health = { down: boolean; latencyMs: number | null };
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
  const [snip, setSnip] = useState<{ name: string; json: string } | null>(null);

  const load = useCallback(async () => {
    const [r, m] = await Promise.all([getExitsAction(), getExitMonAction()]);
    if (r.ok && r.data) setD(r.data);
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

  async function run(
    key: string,
    fn: () => Promise<{ ok: boolean; error?: string; data?: ExitsData; msgs?: { level: string; text: string }[] }>,
    okText: string,
  ) {
    setBusy(key);
    try {
      const r = await fn();
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, okText);
      if (r.data) setD(r.data);
      return r.ok;
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function bulk(op: BulkOp) {
    const ids = [...sel];
    if (ids.length === 0) {
      toast("info", "موردی برای تغییر وجود ندارد.");
      return;
    }
    if (op === "delete") {
      const ok = await confirm({
        title: `حذف ${ids.length} خروجی؟`,
        body: "سرویس‌ها متوقف و فایل‌هایشان پاک می‌شود. رول‌های Routing که به این خروجی‌ها اشاره دارند هم حذف می‌شوند.",
        okText: "حذف",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy("bulk");
    try {
      const r = await bulkExitAction(ids, op);
      const text = op === "delete" ? "حذف شد" : op === "enable" ? "فعال شد" : "غیرفعال شد";
      // انبوه: فقط تعداد، بدون اسم‌ها
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, `${r.done} خروجی ${text}`);
      setSel(new Set());
      await load();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function openSnippet(e: ExitItem) {
    try {
      const r = await exitSnippetAction(e.id);
      if (!r.ok || !r.data) return toast("error", r.error ?? "خطا");
      setSnip({ name: e.name, json: r.data.json });
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    }
  }

  if (!d) return <div className="skeleton h-40" />;

  if (d.role !== "kharej") {
    return (
      <div>
        <PageHeader title="خروجی‌های سایفون و Tor" />
        <Empty
          icon="globe"
          title="این بخش فقط روی سرور خارج (بریج) است"
          body="سایفون و Tor روی سرور خارج اجرا می‌شوند و خروجی نهایی از همان‌جا خارج می‌شود."
        />
      </div>
    );
  }

  const regions: RegionOpt[] = kind === "psiphon" ? PSI_REGIONS : TOR_REGIONS;
  const regionName = (code: string) => regions.find((r) => r.code === code)?.name ?? code;
  const regionLabel = (code: string) => (code ? `${regionName(code)} (${code})` : "هر کشور");
  const baseNameOf = (code: string) => (code ? regionName(code) : kind === "tor" ? "Tor" : "Psiphon");

  // نام نمایشی: برای چند انتخاب، تعداد؛ برای تک انتخاب، نام خودکار با شماره‌گذاری.
  const previewName = (() => {
    if (picked.length === 0) return "";
    if (picked.length > 1) return `${picked.length} خروجی`;
    const base = baseNameOf(picked[0]);
    let name = base;
    let n = 2;
    while (d.exits.some((e) => e.name === name)) name = `${base} ${n++}`;
    return name;
  })();

  const createDisabled = busy === "create" || picked.length === 0;

  const pages = Math.max(1, Math.ceil(d.exits.length / PER_PAGE));
  const cur = Math.min(page, pages - 1);
  const items = d.exits.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
  const pageIds = items.map((e) => e.id);
  const allPageSel = pageIds.length > 0 && pageIds.every((id) => sel.has(id));
  const toggleOne = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const togglePage = () =>
    setSel((s) => {
      const n = new Set(s);
      if (allPageSel) pageIds.forEach((id) => n.delete(id));
      else pageIds.forEach((id) => n.add(id));
      return n;
    });

  async function createMany() {
    if (picked.length === 0 || !d) return;
    setBusy("create");
    try {
      const taken = new Set(d.exits.map((e) => e.name));
      const jobs = picked.map((rg) => {
        const base = baseNameOf(rg);
        let name = base;
        let n = 2;
        while (taken.has(name)) name = `${base} ${n++}`;
        taken.add(name);
        return { rg, name };
      });

      const allMsgs: { level: string; text: string }[] = [];
      const done: string[] = [];
      let failErr: string | null = null;
      let failLabel = "";

      for (const j of jobs) {
        const r = await createExitAction({ kind, name: j.name, region: j.rg });
        if (r.msgs) allMsgs.push(...r.msgs);
        if (!r.ok) {
          failErr = r.error ?? "";
          failLabel = regionLabel(j.rg);
          break;
        }
        done.push(j.name);
        if (r.data) setD(r.data);
      }

      if (failErr !== null) {
        notify(
          {
            ok: false,
            error: `${done.length ? `${done.length} خروجی ساخته شد، اما ` : ""}ساخت خروجی «${failLabel}» ناموفق بود${failErr ? `: ${failErr}` : "."}`,
            msgs: allMsgs,
          },
          "ساخت خروجی",
        );
      } else {
        const okText = done.length === 1 ? `«${done[0]}» ساخته و اجرا شد` : `${done.length} خروجی ساخته و اجرا شد`;
        notify({ ok: true, msgs: allMsgs }, okText);
      }
      setPicked([]);
      await load();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="خروجی‌های سایفون و Tor"
        subtitle="این خروجی‌ها روی همین سرور خارج اجرا می‌شوند و در Outbounds، Routing و مانیتور قابل استفاده‌اند."
      />

      <div className="space-y-4">
        {/* ── کانفیگ Psiphon (اولین کارت، کشویی، پیش‌فرض بسته) ── */}
        <details className="glass p-4 sm:p-5">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-bold">
              <Icon name="key" size={16} className="text-cyan-300" /> کانفیگ Psiphon (JSON)
            </span>
            <span className={`badge ${d.psiBin ? "badge-ok" : "badge-bad"}`}>
              {d.psiBin ? "ConsoleClient آماده است" : "ConsoleClient پیدا نشد"}
            </span>
          </summary>
          <div className="mt-4">
            <p className="mb-3 text-xs leading-6 text-slate-500">
              کانفیگ JSON دیپلوی Psiphon خودتان را اینجا قرار دهید. کلیدهای PropagationChannelId و SponsorId الزامی‌اند. کلیدهای EgressRegion، LocalSocksProxyPort، ListenInterface و DataRootDirectory توسط پنل تنظیم می‌شوند.
            </p>
            <textarea
              className="field ltr min-h-40 font-mono text-xs"
              dir="ltr"
              placeholder='{"PropagationChannelId": "...", "SponsorId": "..."}'
              value={psiJson}
              onChange={(e) => setPsiJson(e.target.value)}
            />
            <div className="mt-4 flex justify-end">
              <button
                className="btn btn-primary btn-sm"
                disabled={!!busy}
                onClick={() => run("psi", () => savePsiConfigAction(psiJson), "کانفیگ Psiphon ذخیره شد")}
              >
                {busy === "psi" && <Spinner size={14} />} ذخیره کانفیگ
              </button>
            </div>
          </div>
        </details>

        {/* ── افزودن خروجی: نوع ← کشور (چندتایی) ← نام نمایشی ← دکمه ── */}
        <section className="glass p-4 sm:p-5">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.4fr_1.4fr_1fr]">
            <Field label="نوع خروجی">
              <div className="inline-flex h-10 w-full items-center rounded-xl border border-white/10 bg-white/[0.02] p-1 text-sm">
                {(["psiphon", "tor"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setKind(k);
                      setPicked([]);
                    }}
                    className={`h-8 flex-1 rounded-[10px] transition ${kind === k ? "bg-gradient-to-l from-cyan-400/25 to-indigo-400/25 font-bold text-white" : "text-slate-400 hover:text-slate-200"}`}
                  >
                    {k === "psiphon" ? "Psiphon" : "Tor"}
                  </button>
                ))}
              </div>
            </Field>

            <Field label="کشور (چند انتخابی)">
              <button
                type="button"
                className="field flex h-10 w-full items-center gap-2 text-start text-sm"
                onClick={() => setPicker(true)}
              >
                <Icon name="globe" size={15} className="shrink-0 text-slate-500" />
                <span className="min-w-0 flex-1 truncate">
                  {picked.length === 0
                    ? "انتخاب کشور"
                    : picked.length === 1
                      ? regionLabel(picked[0])
                      : `${picked.length} کشور انتخاب شد`}
                </span>
              </button>
            </Field>

            <Field label="نام نمایشی">
              <input
                className="field h-10 w-full cursor-default text-sm"
                readOnly
                tabIndex={-1}
                value={previewName}
                placeholder="با انتخاب کشور پر می‌شود"
              />
            </Field>

            <Field label=" ">
              <button className="btn btn-primary h-10 w-full" disabled={createDisabled} onClick={createMany}>
                {busy === "create" ? <Spinner size={14} /> : <Icon name="plus" size={14} />}
                {picked.length > 1 ? `ساخت ${picked.length} خروجی` : "ساخت و اجرا"}
              </button>
            </Field>
          </div>
        </section>

        {picker && (
          <RegionPicker
            title={kind === "psiphon" ? "انتخاب کشور Psiphon" : "انتخاب کشور Tor"}
            options={regions}
            allowAny={kind === "tor"}
            values={picked}
            onPick={(v) => {
              setPicked(v);
              setPicker(false);
            }}
            onClose={() => setPicker(false)}
          />
        )}

        {/* ── لیست خروجی‌ها (۸تایی، اسلایدی، انتخاب چندتایی) ── */}
        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="text-sm font-bold">خروجی‌های ساخته‌شده</div>
              <span className="text-[0.7rem] text-slate-500">{d.exits.length} مورد</span>
            </div>
          </div>

          {d.exits.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-sm" onClick={togglePage}>
                  {allPageSel ? "لغو انتخاب این صفحه" : "انتخاب این صفحه"}
                </button>
                <span className="text-xs tabular-nums text-slate-400">{sel.size} مورد انتخاب شده</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={sel.size === 0 || busy === "bulk"}
                  onClick={() => bulk("enable")}
                >
                  فعال‌سازی
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={sel.size === 0 || busy === "bulk"}
                  onClick={() => bulk("disable")}
                >
                  غیرفعال‌سازی
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={sel.size === 0 || busy === "bulk"}
                  onClick={() => bulk("delete")}
                >
                  {busy === "bulk" ? <Spinner size={12} /> : <Icon name="trash" size={13} />} حذف
                </button>
              </div>
            </div>
          )}

          {d.exits.length === 0 ? (
            <p className="text-sm text-slate-500">هنوز خروجی‌ای ساخته نشده است.</p>
          ) : (
            <>
              <SlidePage k={cur}>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {items.map((e) => (
                    <ExitCard
                      key={e.id}
                      e={e}
                      h={health[e.id]}
                      checked={sel.has(e.id)}
                      onCheck={() => toggleOne(e.id)}
                      busy={!!busy}
                      onToggle={(v) =>
                        run(
                          "t" + e.id,
                          () => toggleExitAction(e.id, v),
                          `«${e.name}» ${v ? "فعال شد" : "غیرفعال شد"}`,
                        )
                      }
                      onJson={() => openSnippet(e)}
                      onDelete={async () => {
                        if (
                          !(await confirm({
                            title: `حذف «${e.name}»؟`,
                            body: "سرویس متوقف و فایل‌هایش پاک می‌شود. رول‌های Routing که به این خروجی اشاره دارند هم حذف می‌شوند.",
                            okText: "حذف",
                            danger: true,
                          }))
                        )
                          return;
                        await run("d" + e.id, () => deleteExitAction(e.id), `«${e.name}» حذف شد`);
                      }}
                    />
                  ))}
                </div>
              </SlidePage>
              {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)} />}
            </>
          )}
        </section>

        {/* ── مانیتورینگ ── */}
        <ExitMonitor />
      </div>

      <Modal open={!!snip} onClose={() => setSnip(null)} title={`JSON اوتباند SOCKS · ${snip?.name ?? ""}`} wide>
        {snip && (
          <div className="space-y-3">
            <p className="text-xs leading-6 text-slate-500">
              این JSON را در پنل دیگری روی همین سرور به‌عنوان اوتباند وارد کنید. آدرس روی 127.0.0.1 است.
            </p>
            <textarea className="field ltr min-h-40 font-mono text-xs" dir="ltr" readOnly value={snip.json} />
            <div className="flex justify-end">
              <CopyButton text={snip.json} label="کپی JSON" />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function ExitStatus({ e, h }: { e: ExitItem; h?: Health }) {
  if (!e.enabled) {
    return (
      <span className="badge badge-mute text-[0.7rem]">
        <span className="dot" />خاموش
      </span>
    );
  }
  if (!h) {
    return (
      <span className="badge badge-warn text-[0.7rem]">
        <span className="dot" />در حال تست
      </span>
    );
  }
  if (h.down) {
    return (
      <span className="badge badge-bad text-[0.7rem]">
        <span className="dot" />قطع / تایم‌اوت
      </span>
    );
  }
  if (h.latencyMs != null) {
    return (
      <span className="badge badge-ok text-[0.7rem]">
        <span className="dot" />سالم · {h.latencyMs} ms
      </span>
    );
  }
  return (
    <span className="badge badge-warn text-[0.7rem]">
      <span className="dot" />در حال تست
    </span>
  );
}

function ExitCard({
  e,
  h,
  checked,
  onCheck,
  busy,
  onToggle,
  onJson,
  onDelete,
}: {
  e: ExitItem;
  h?: Health;
  checked: boolean;
  onCheck: () => void;
  busy: boolean;
  onToggle: (v: boolean) => void;
  onJson: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`flex flex-col gap-2 rounded-xl border p-3 transition ${checked ? "border-cyan-400/40 bg-cyan-400/[0.05]" : "border-white/[0.07] bg-white/[0.02]"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            aria-label={`انتخاب ${e.name}`}
            onClick={onCheck}
            className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border transition ${checked ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent hover:border-white/40"}`}
          >
            <Icon name="check" size={12} />
          </button>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{e.name}</span>
              <span className="badge badge-mute shrink-0 text-[0.7rem]">{e.kind === "tor" ? "Tor" : "Psiphon"}</span>
            </div>
          </div>
        </div>
        <Switch checked={e.enabled} label={`روشن/خاموش ${e.name}`} disabled={busy} onChange={onToggle} />
      </div>
      <div className="ltr text-[0.7rem] text-slate-500" dir="ltr">SOCKS 127.0.0.1:{e.socksPort}</div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <ExitStatus e={e} h={h} />
        <div className="flex gap-1">
          <button className="btn btn-sm" disabled={busy} onClick={onJson} title="JSON اوتباند SOCKS">
            <Icon name="copy" size={13} /> JSON
          </button>
          <button className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" disabled={busy} title="حذف" onClick={onDelete}>
            <Icon name="trash" size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="block min-w-0">
      <span className="mb-1.5 block text-center text-[0.72rem] font-medium text-slate-400">{label}</span>
      {children}
    </div>
  );
}

function RegionPicker({
  title,
  options,
  allowAny,
  values,
  onPick,
  onClose,
}: {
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
      if (a === "" && b !== "") return -1;
      if (b === "" && a !== "") return 1;
      return options.findIndex((o) => o.code === a) - options.findIndex((o) => o.code === b);
    });
    onPick(ordered);
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass modal flex max-h-[80vh] flex-col p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-bold">{title}</h3>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label="بستن">
            <Icon name="x" />
          </button>
        </div>
        <input className="field mb-3" placeholder="جستجو..." value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grid flex-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {allowAny && (
            <button
              type="button"
              onClick={() => toggle("")}
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-start text-sm ${has("") ? "border-cyan-400/60 bg-cyan-400/15" : "border-white/10 hover:border-white/25"}`}
            >
              <span className="flex items-center gap-2">
                <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${has("") ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent"}`}>
                  <Icon name="check" size={11} />
                </span>
                هر کشور
              </span>
            </button>
          )}
          {list.map((o) => (
            <button
              key={o.code}
              type="button"
              onClick={() => toggle(o.code)}
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-start text-sm ${has(o.code) ? "border-cyan-400/60 bg-cyan-400/15" : "border-white/10 hover:border-white/25"}`}
            >
              <span className="flex items-center gap-2">
                <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${has(o.code) ? "border-cyan-400 bg-cyan-400/25 text-cyan-200" : "border-white/20 text-transparent"}`}>
                  <Icon name="check" size={11} />
                </span>
                {o.name}
              </span>
              <span className="ltr text-xs text-slate-500" dir="ltr">{o.code}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{sel.length ? `${sel.length} مورد انتخاب شد` : "چیزی انتخاب نشده"}</span>
          <div className="flex gap-2">
            <button type="button" className="btn btn-sm" onClick={onClose}>انصراف</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={confirm}>تأیید انتخاب</button>
          </div>
        </div>
      </div>
    </div>
  );
}
