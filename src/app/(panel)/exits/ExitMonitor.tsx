"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  chooseMemberAction,
  exitProbeAction,
  getExitMonAction,
  saveExitMonAction,
  type BalInput,
  type BalView,
  type ExitMonData,
  type ExitMonItem,
} from "@/app/exit-actions";
import Pager, { SlidePage } from "@/components/Pager";
import { Icon, Spinner, useUI } from "@/components/ui";
import { PSI_REGIONS, TOR_REGIONS } from "@/lib/regions";
import { STRATEGIES, STRATEGY_LABEL, type Strategy } from "@/lib/routing";

type R = { ok: boolean; error?: string; data?: ExitMonData; msgs?: { level: string; text: string }[] };
type Draft = { id: string; name: string; strategy: Strategy; members: string[]; fallback: string | null };
/** وضعیت «در حال استفاده» فقط برای least ping و least load از سرور می‌آید. */
type LiveMember = ExitMonItem & { inUse?: boolean };

/** دو کارت در هر صفحه (یک ردیف دوستونه). */
const PER_PAGE = 2;
const DIRECT_ID = "exit";
const DIRECT_LABEL = "Direct · همین سرور";
const LIVE_STRATEGIES: readonly string[] = ["leastPing", "leastLoad"];
const newId = () => Math.random().toString(36).slice(2, 10);

/** یک رنگ خنثی واحد برای همه‌ی تگ‌های عادی (اعضای کادر، اعضای زیر بالانسر). */
const TAG_NEUTRAL = "border-slate-600/30 bg-slate-700/15 text-slate-300";
/** فالبک از اعضا کم‌رنگ‌تر است. */
const TAG_FALLBACK = "border-slate-600/20 bg-transparent text-slate-500";
/** قطع: نارنجی ملایم. */
const TAG_DOWN = "border-orange-500/40 bg-orange-500/10 text-orange-200";
/** در حال استفاده (سبز) همان رنگ نشانگر «سالم» بالای کارت است. */
const TAG_INUSE = "badge-ok";

const BAL_STATUS: Record<BalView["status"], { t: string; tone: string }> = {
  ok: { t: "سالم", tone: "badge-ok" },
  partial: { t: "یک عضو قطع", tone: "badge-warn" },
  down: { t: "قطع", tone: "badge-bad" },
  none: { t: "بدون عضو فعال", tone: "badge-mute" },
};

/** کارت کشویی (صفحه‌ی سایفون و Tor). */
const CARD = "cursor-pointer rounded-xl border border-indigo-400/25 bg-indigo-500/5 transition hover:border-indigo-400/40";
/** کارت همیشه‌باز (داشبورد بریج). */
const CARD_PLAIN = "rounded-xl border border-indigo-400/25 bg-indigo-500/5";
/** چیپ عضو زیر بالانسر: متن به‌صورت یک جمله‌ی پیوسته نمایش داده می‌شود (بدون flex). */
const MEMBER_CHIP = "rounded-md border px-2 py-0.5 text-[0.7rem] transition disabled:opacity-60";
/** تگ انتخاب عضو در کادر اعضا (با دکمه‌ی ×). */
const PICK_CHIP = "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.7rem]";

const toDraft = (bals: BalView[]): Draft[] =>
  bals.map((b) => ({ id: b.id, name: b.name, strategy: b.strategy, members: b.memberIds, fallback: b.fallbackId }));

function countryName(kind: ExitMonItem["kind"], code: string): string {
  const list = kind === "tor" ? TOR_REGIONS : PSI_REGIONS;
  return list.find((r) => r.code === code)?.name ?? (code || "هر کشور");
}

/** نمایش عضو: «Psiphon - Austria» یا «Tor - Austria». */
const optionLabel = (o: ExitMonItem) =>
  `${o.kind === "tor" ? "Tor" : "Psiphon"} - ${countryName(o.kind, o.region)}`;

function fbName(b: BalView): string {
  if (b.fallback) return optionLabel(b.fallback);
  return b.fallbackId === DIRECT_ID ? DIRECT_LABEL : "";
}

/** ارزیابی بالانسر بر اساس استراتژی انتخابی. */
function evalLine(b: BalView): string {
  if (b.members.length === 0) return "عضو فعالی ندارد.";
  const ov = b.overrideId ? b.members.find((m) => m.id === b.overrideId) : undefined;
  if (ov) return `حالت دستی روی ${optionLabel(ov)}؛ تا لغو دستی یا ری‌استارت هسته ادامه دارد.`;
  const healthy = b.members.filter((m) => !m.down);
  if (healthy.length === 0) {
    return b.fallbackId
      ? `همه‌ی اعضا قطع‌اند؛ ترافیک به فالبک (${fbName(b)}) می‌رود.`
      : "همه‌ی اعضا قطع‌اند و فالبکی تنظیم نشده است.";
  }
  switch (String(b.strategy)) {
    case "leastPing": {
      const best = healthy
        .filter((m) => m.latencyMs != null)
        .sort((x, y) => (x.latencyMs ?? 0) - (y.latencyMs ?? 0))[0];
      return best ? `کمترین پینگ: ${optionLabel(best)} (${best.latencyMs} ms)` : "پینگ اعضا هنوز اندازه‌گیری نشده است.";
    }
    case "leastLoad":
      return `کمترین بار بین ${healthy.length} عضو سالم.`;
    case "random":
      return `انتخاب تصادفی بین ${healthy.length} عضو سالم برای هر اتصال جدید.`;
    default:
      return `نوبتی بین ${healthy.length} عضو سالم برای هر اتصال جدید.`;
  }
}

/** رنگ هر عضو: قطع = نارنجی، در حال استفاده (فقط least ping / least load) = سبز سالم، بقیه = خاکستری خنثی. */
function memberTone(b: BalView, m: LiveMember): string {
  if (m.down) return TAG_DOWN;
  if (LIVE_STRATEGIES.includes(String(b.strategy)) && m.inUse) return TAG_INUSE;
  return TAG_NEUTRAL;
}

/**
 * variant="page": ساخت و ویرایش بالانسر. ۲تا در هر صفحه، ۲تا در هر ردیف، کارت‌ها کشویی و پیش‌فرض باز.
 * variant="dashboard": فقط نمایش بالانسرها؛ ۲تا در هر صفحه و کارت‌ها همیشه باز (بدون کشویی).
 */
export default function ExitMonitor({ variant = "page" }: { variant?: "page" | "dashboard" }) {
  const { notify, toast } = useUI();
  const [d, setD] = useState<ExitMonData | null>(null);
  const [draft, setDraft] = useState<Draft[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  /** فقط کارت‌هایی که کاربر بسته است؛ پیش‌فرض همه باز هستند. */
  const [closedIds, setClosedIds] = useState<Set<string>>(new Set());
  const init = useRef(false);
  const inFlight = useRef(false);
  const dash = variant === "dashboard";

  const load = useCallback(async () => {
    if (inFlight.current || document.hidden) return;
    inFlight.current = true;
    try {
      const r = await getExitMonAction();
      if (r.ok && r.data) {
        setD(r.data);
        if (!init.current) {
          init.current = true;
          setDraft(toDraft(r.data.balancers));
        }
      }
    } catch {
      /* ignore */
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  async function run(key: string, fn: () => Promise<R>, okText: string): Promise<R | null> {
    setBusy(key);
    try {
      const r = await fn();
      notify({ ok: r.ok, error: r.error, msgs: r.msgs }, okText);
      if (r.data) setD(r.data);
      return r;
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const payload: BalInput[] = draft.map((x) => ({
      id: x.id,
      name: x.name,
      strategy: x.strategy,
      members: x.members,
      fallback: x.fallback,
    }));
    const r = await run("save", () => saveExitMonAction({ balancers: payload }), "بالانسرها ذخیره و اعمال شد");
    if (r?.data) setDraft(toDraft(r.data.balancers));
  }

  const pick = (balId: string, exitId: string | null) =>
    run(`ov-${balId}`, () => chooseMemberAction(balId, exitId), exitId ? "Override تنظیم شد" : "Override لغو شد");

  const toggleOpen = (id: string) =>
    setClosedIds((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (!d) return <div className="skeleton h-40" />;
  if (d.role !== "kharej") return null;

  if (dash) {
    const pages = Math.max(1, Math.ceil(d.balancers.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = d.balancers.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    return (
      <div>
        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold">
              <Icon name="shield" size={16} className="text-cyan-300" /> بالانسر سایفون و Tor
            </div>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("probe", exitProbeAction, "تست انجام شد")}>
              {busy === "probe" ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} تست پینگ
            </button>
          </div>
          {d.balancers.length === 0 ? (
            <p className="text-sm text-slate-500">هنوز بالانسری ساخته نشده است.</p>
          ) : (
            <SlidePage k={cur}>
              <div className="grid items-start gap-3 sm:grid-cols-2">
                {items.map((b) => (
                  <BalCard key={b.id} b={b} busy={busy} onPick={pick} />
                ))}
              </div>
            </SlidePage>
          )}
        </section>
        {d.balancers.length > 0 && pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)} />}
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(draft.length / PER_PAGE));
  const cur = Math.min(page, pages - 1);
  const start = cur * PER_PAGE;

  const patch = (idx: number, p: Partial<Draft>) => setDraft((ds) => ds.map((x, j) => (j === idx ? { ...x, ...p } : x)));
  const setMembers = (idx: number, ids: string[]) =>
    setDraft((ds) =>
      ds.map((x, j) =>
        j === idx ? { ...x, members: ids, fallback: x.fallback && ids.includes(x.fallback) ? null : x.fallback } : x,
      ),
    );
  const addBal = () => {
    const id = newId();
    setDraft([...draft, { id, name: "", strategy: "roundRobin", members: [], fallback: null }]);
    setPage(Math.floor(draft.length / PER_PAGE));
  };

  return (
    <section className="glass p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold">
          <Icon name="shield" size={16} className="text-cyan-300" /> بالانسر سایفون و Tor
        </div>
        <div className="flex items-center gap-2">
          <button className="btn btn-sm" disabled={!!busy} onClick={addBal}>
            <Icon name="plus" size={14} /> بالانسر جدید
          </button>
          <button className="btn btn-sm" disabled={!!busy} onClick={() => run("probe", exitProbeAction, "تست انجام شد")}>
            {busy === "probe" ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} تست پینگ (Real delay)
          </button>
        </div>
      </div>

      <p className="mb-3 text-xs leading-6 text-slate-500">
        هر بالانسر چند عضو دارد و ترافیک را طبق استراتژی بین اعضای سالم پخش می‌کند. اگر همه‌ی اعضا قطع شوند، فالبک استفاده می‌شود. سوئیچ داخل هسته انجام می‌شود و کاربر قطعی حس نمی‌کند.
      </p>

      {draft.length === 0 ? (
        <p className="text-sm text-slate-500">با «بالانسر جدید» یک بالانسر بسازید.</p>
      ) : (
        <>
          <SlidePage k={cur}>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              {draft.slice(start, start + PER_PAGE).map((x, k) => {
                const idx = start + k;
                const live = d.balancers.find((b) => b.id === x.id);
                const st = live ? BAL_STATUS[live.status] : { t: "ذخیره نشده", tone: "badge-warn" };
                const open = !closedIds.has(x.id);
                const fbOptions = d.items.filter((i) => !x.members.includes(i.id));
                return (
                  <div key={x.id} className={CARD}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleOpen(x.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggleOpen(x.id);
                        }
                      }}
                      className="flex items-center justify-between gap-2 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="badge badge-mute shrink-0">{idx + 1}</span>
                        <span className="truncate text-sm font-bold">{x.name || `بالانسر ${idx + 1}`}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className={`badge ${st.tone} text-[0.68rem]`}>
                          <span className="dot" />
                          {st.t}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300"
                          disabled={!!busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDraft(draft.filter((_, j) => j !== idx));
                          }}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </div>
                    </div>

                    {open && (
                      <div className="cursor-default space-y-2 border-t border-indigo-400/15 p-3">
                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">نام بالانسر</div>
                          <input
                            className="field h-8 w-full text-sm"
                            maxLength={40}
                            placeholder={`بالانسر ${idx + 1}`}
                            value={x.name}
                            onChange={(e) => patch(idx, { name: e.target.value })}
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">استراتژی</div>
                          <select
                            className="field h-8 w-full text-sm"
                            value={x.strategy}
                            onChange={(e) => patch(idx, { strategy: e.target.value as Strategy })}
                          >
                            {STRATEGIES.map((s) => (
                              <option key={s} value={s}>
                                {STRATEGY_LABEL[s]}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">اعضا (Psiphon / Tor)</div>
                          <TagPicker
                            options={d.items}
                            selected={x.members}
                            placeholder="انتخاب عضو…"
                            onChange={(ids) => setMembers(idx, ids)}
                          />
                        </div>

                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">فالبک (وقتی همه‌ی اعضا قطع باشند)</div>
                          <select
                            className="field h-8 w-full text-sm"
                            value={x.fallback ?? ""}
                            onChange={(e) => patch(idx, { fallback: e.target.value || null })}
                          >
                            <option value="">— بدون فالبک —</option>
                            <option value={DIRECT_ID}>{DIRECT_LABEL}</option>
                            {fbOptions.map((o) => (
                              <option key={o.id} value={o.id}>
                                {optionLabel(o)}
                                {o.enabled ? "" : " (خاموش)"}
                              </option>
                            ))}
                          </select>
                        </div>

                        {live && <BalInfo b={live} busy={busy} onPick={pick} />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SlidePage>
          {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)} />}
        </>
      )}

      <div className="mt-3 flex justify-end border-t border-white/[0.06] pt-3">
        <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={save}>
          {busy === "save" ? <Spinner size={14} /> : <Icon name="bolt" size={14} />} ذخیره و اعمال
        </button>
      </div>
    </section>
  );
}

/** کادر چندانتخابی اعضا: هر عضو به‌صورت تگ خنثی «Psiphon - Austria» یا «Tor - Austria» نمایش داده می‌شود. */
function TagPicker({
  options,
  selected,
  placeholder,
  onChange,
}: {
  options: ExitMonItem[];
  selected: string[];
  placeholder: string;
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  const byId = new Map(options.map((o) => [o.id, o]));
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="field flex min-h-8 w-full flex-wrap items-center gap-1 text-start text-sm"
        onClick={() => setOpen((o) => !o)}
      >
        {selected.length === 0 && <span className="text-slate-500">{placeholder}</span>}
        {selected.map((id) => {
          const o = byId.get(id);
          return (
            <span key={id} className={`${PICK_CHIP} ${TAG_NEUTRAL}`}>
              {o ? optionLabel(o) : id}
              <span
                role="button"
                className="px-0.5 text-slate-400 hover:text-rose-300"
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(id);
                }}
              >
                ×
              </span>
            </span>
          );
        })}
      </button>
      {open && (
        <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-white/[0.1] bg-slate-950 p-1 shadow-xl">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-white/5"
              onClick={() => toggle(o.id)}
            >
              <span>{optionLabel(o)}</span>
              {selected.includes(o.id) && <span className="h-2 w-2 shrink-0 rounded-full bg-slate-400" />}
            </button>
          ))}
          {options.length === 0 && <div className="px-2 py-1.5 text-xs text-slate-500">عضوی ساخته نشده است.</div>}
        </div>
      )}
    </div>
  );
}

/** اطلاعات زیر هر بالانسر: ارزیابی، اعضا با پینگ و رنگ وضعیت، فالبک و Override. */
function BalInfo({
  b,
  busy,
  onPick,
}: {
  b: BalView;
  busy: string | null;
  onPick: (balId: string, exitId: string | null) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-2 text-[0.72rem] leading-6 text-slate-300">
        <span className="text-slate-500">ارزیابی: </span>
        {evalLine(b)}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {b.members.map((m) => {
          const mm = m as LiveMember;
          return (
            <MemberChip
              key={m.id}
              m={mm}
              tone={memberTone(b, mm)}
              active={b.overrideId === m.id}
              disabled={!!busy}
              onClick={() => onPick(b.id, b.overrideId === m.id ? null : m.id)}
            />
          );
        })}
        {b.members.length === 0 && <span className="text-[0.7rem] text-slate-500">عضو فعالی وجود ندارد.</span>}
        {b.fallbackId && (
          <span className={`${MEMBER_CHIP} ${TAG_FALLBACK}`}>فالبک: {fbName(b)}</span>
        )}
      </div>

      {b.overrideId && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-2.5 py-1.5 text-[0.7rem] text-cyan-100">
          <span>حالت دستی فعال است (موقت، با ری‌استارت هسته پاک می‌شود)</span>
          <button
            type="button"
            className="shrink-0 rounded px-1.5 text-slate-300 hover:text-rose-300"
            disabled={!!busy}
            onClick={() => onPick(b.id, null)}
          >
            × لغو
          </button>
        </div>
      )}
    </div>
  );
}

function MemberChip({
  m,
  tone,
  active,
  disabled,
  onClick,
}: {
  m: LiveMember;
  tone: string;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const txt = m.down ? "قطع" : m.latencyMs != null ? `${m.latencyMs} ms` : "—";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title="انتخاب دستی موقت (Override)"
      className={`${MEMBER_CHIP} ${tone} ${active ? "ring-1 ring-cyan-300" : ""}`}
    >
      {optionLabel(m)} · <b>{txt}</b>
      {active ? " · دستی" : ""}
    </button>
  );
}

/** کارت بالانسر در داشبورد بریج: همیشه باز (بدون کشویی) با همان استایل کارت صفحه. */
function BalCard({
  b,
  busy,
  onPick,
}: {
  b: BalView;
  busy: string | null;
  onPick: (balId: string, exitId: string | null) => void;
}) {
  const s = BAL_STATUS[b.status];
  return (
    <div className={CARD_PLAIN}>
      <div className="flex items-center justify-between gap-2 p-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">{b.name}</div>
          <div className="text-xs text-slate-400">{STRATEGY_LABEL[b.strategy]}</div>
        </div>
        <span className={`badge ${s.tone} shrink-0 text-[0.65rem]`}>
          <span className="dot" />
          {s.t}
        </span>
      </div>
      <div className="border-t border-indigo-400/15 p-3">
        <BalInfo b={b} busy={busy} onPick={onPick} />
      </div>
    </div>
  );
}
