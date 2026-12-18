"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { chooseMemberAction, exitProbeAction, getExitMonAction, saveExitMonAction, type BalInput, type BalView, type ExitMonData, type ExitMonItem, } from "@/app/exit-actions";
import Pager, { SlidePage } from "@/components/Pager";
import { Icon, Spinner, useUI } from "@/components/ui";
import { PSI_REGIONS, TOR_REGIONS } from "@/lib/regions";
import { STRATEGIES, STRATEGY_LABEL, type Strategy } from "@/lib/routing";
type R = {
    ok: boolean;
    error?: string;
    data?: ExitMonData;
    msgs?: {
        level: string;
        text: string;
    }[];
};
type Draft = {
    id: string;
    name: string;
    strategy: Strategy;
    members: string[];
    fallback: string | null;
};
/** وضعیت «در حال استفاده» فقط برای least ping و least load از سرور می‌آید. */
type LiveMember = ExitMonItem & {
    inUse?: boolean;
};
/** دو کارت در هر صفحه (یک ردیف دوستونه). */
const PER_PAGE = 2;
const DIRECT_ID = "exit";
const DIRECT_LABEL = "Direct \u00B7 \u0647\u0645\u06CC\u0646 \u0633\u0631\u0648\u0631";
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
const BAL_STATUS: Record<BalView["status"], {
    t: string;
    tone: string;
}> = {
    ok: { t: "\u0633\u0627\u0644\u0645", tone: "badge-ok" },
    partial: { t: "\u06CC\u06A9 \u0639\u0636\u0648 \u0642\u0637\u0639", tone: "badge-warn" },
    down: { t: "\u0642\u0637\u0639", tone: "badge-bad" },
    none: { t: "\u0628\u062F\u0648\u0646 \u0639\u0636\u0648 \u0641\u0639\u0627\u0644", tone: "badge-mute" },
};
/** کارت کشویی (صفحه‌ی سایفون و Tor). */
const CARD = "cursor-pointer rounded-xl border border-indigo-400/25 bg-indigo-500/5 transition hover:border-indigo-400/40";
/** کارت همیشه‌باز (داشبورد بریج). */
const CARD_PLAIN = "rounded-xl border border-indigo-400/25 bg-indigo-500/5";
/** چیپ عضو زیر بالانسر: متن به‌صورت یک جمله‌ی پیوسته نمایش داده می‌شود (بدون flex). */
const MEMBER_CHIP = "rounded-md border px-2 py-0.5 text-[0.7rem] transition disabled:opacity-60";
/** تگ انتخاب عضو در کادر اعضا (با دکمه‌ی ×). */
const PICK_CHIP = "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.7rem]";
const toDraft = (bals: BalView[]): Draft[] => bals.map((b) => ({ id: b.id, name: b.name, strategy: b.strategy, members: b.memberIds, fallback: b.fallbackId }));
function countryName(kind: ExitMonItem["kind"], code: string): string {
    const list = kind === "tor" ? TOR_REGIONS : PSI_REGIONS;
    return list.find((r) => r.code === code)?.name ?? (code || i18nT("\u0647\u0631 \u06A9\u0634\u0648\u0631"));
}
/** نمایش عضو: «Psiphon - Austria» یا «Tor - Austria». */
const optionLabel = (o: ExitMonItem) => `${o.kind === "tor" ? "Tor" : "Psiphon"} - ${countryName(o.kind, o.region)}`;
function fbName(b: BalView): string {
    if (b.fallback)
        return optionLabel(b.fallback);
    return b.fallbackId === DIRECT_ID ? i18nT(DIRECT_LABEL) : "";
}
/** ارزیابی بالانسر بر اساس استراتژی انتخابی. */
function evalLine(b: BalView): string {
    if (b.members.length === 0)
        return i18nT("\u0639\u0636\u0648 \u0641\u0639\u0627\u0644\u06CC \u0646\u062F\u0627\u0631\u062F.");
    const ov = b.overrideId ? b.members.find((m) => m.id === b.overrideId) : undefined;
    if (ov)
        return i18nTV("\u062D\u0627\u0644\u062A \u062F\u0633\u062A\u06CC \u0631\u0648\u06CC \u27E60\u27E7\u061B \u062A\u0627 \u0644\u063A\u0648 \u062F\u0633\u062A\u06CC \u06CC\u0627 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0647\u0633\u062A\u0647 \u0627\u062F\u0627\u0645\u0647 \u062F\u0627\u0631\u062F.", optionLabel(ov));
    const healthy = b.members.filter((m) => !m.down);
    if (healthy.length === 0) {
        return b.fallbackId
            ? i18nTV("\u0647\u0645\u0647\u200C\u06CC \u0627\u0639\u0636\u0627 \u0642\u0637\u0639\u200C\u0627\u0646\u062F\u061B \u062A\u0631\u0627\u0641\u06CC\u06A9 \u0628\u0647 \u0641\u0627\u0644\u0628\u06A9 (\u27E60\u27E7) \u0645\u06CC\u200C\u0631\u0648\u062F.", fbName(b)) : i18nT("\u0647\u0645\u0647\u200C\u06CC \u0627\u0639\u0636\u0627 \u0642\u0637\u0639\u200C\u0627\u0646\u062F \u0648 \u0641\u0627\u0644\u0628\u06A9\u06CC \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
    }
    switch (String(b.strategy)) {
        case "leastPing": {
            const best = healthy
                .filter((m) => m.latencyMs != null)
                .sort((x, y) => (x.latencyMs ?? 0) - (y.latencyMs ?? 0))[0];
            return best ? i18nTV("\u06A9\u0645\u062A\u0631\u06CC\u0646 \u067E\u06CC\u0646\u06AF: \u27E60\u27E7 (\u27E61\u27E7 ms)", optionLabel(best), best.latencyMs) : i18nT("\u067E\u06CC\u0646\u06AF \u0627\u0639\u0636\u0627 \u0647\u0646\u0648\u0632 \u0627\u0646\u062F\u0627\u0632\u0647\u200C\u06AF\u06CC\u0631\u06CC \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
        }
        case "leastLoad":
            return i18nTV("\u06A9\u0645\u062A\u0631\u06CC\u0646 \u0628\u0627\u0631 \u0628\u06CC\u0646 \u27E60\u27E7 \u0639\u0636\u0648 \u0633\u0627\u0644\u0645.", healthy.length);
        case "random":
            return i18nTV("\u0627\u0646\u062A\u062E\u0627\u0628 \u062A\u0635\u0627\u062F\u0641\u06CC \u0628\u06CC\u0646 \u27E60\u27E7 \u0639\u0636\u0648 \u0633\u0627\u0644\u0645 \u0628\u0631\u0627\u06CC \u0647\u0631 \u0627\u062A\u0635\u0627\u0644 \u062C\u062F\u06CC\u062F.", healthy.length);
        default:
            return i18nTV("\u0646\u0648\u0628\u062A\u06CC \u0628\u06CC\u0646 \u27E60\u27E7 \u0639\u0636\u0648 \u0633\u0627\u0644\u0645 \u0628\u0631\u0627\u06CC \u0647\u0631 \u0627\u062A\u0635\u0627\u0644 \u062C\u062F\u06CC\u062F.", healthy.length);
    }
}
/** رنگ هر عضو: قطع = نارنجی، در حال استفاده (فقط least ping / least load) = سبز سالم، بقیه = خاکستری خنثی. */
function memberTone(b: BalView, m: LiveMember): string {
    if (m.down)
        return TAG_DOWN;
    if (LIVE_STRATEGIES.includes(String(b.strategy)) && m.inUse)
        return TAG_INUSE;
    return TAG_NEUTRAL;
}
/**
 * variant="page": ساخت و ویرایش بالانسر. ۲تا در هر صفحه، ۲تا در هر ردیف، کارت‌ها کشویی و پیش‌فرض باز.
 * variant="dashboard": فقط نمایش بالانسرها؛ ۲تا در هر صفحه و کارت‌ها همیشه باز (بدون کشویی).
 */
export default function ExitMonitor({ variant = "page" }: {
    variant?: "page" | "dashboard";
}) {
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
        if (inFlight.current || document.hidden)
            return;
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
        }
        catch {
            /* ignore */
        }
        finally {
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
            if (r.data)
                setD(r.data);
            return r;
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
            return null;
        }
        finally {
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
        const r = await run("save", () => saveExitMonAction({ balancers: payload }), i18nT("\u0628\u0627\u0644\u0627\u0646\u0633\u0631\u0647\u0627 \u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F"));
        if (r?.data)
            setDraft(toDraft(r.data.balancers));
    }
    const pick = (balId: string, exitId: string | null) => run(`ov-${balId}`, () => chooseMemberAction(balId, exitId), exitId ? i18nT("Override \u062A\u0646\u0638\u06CC\u0645 \u0634\u062F") : i18nT("Override \u0644\u063A\u0648 \u0634\u062F"));
    const toggleOpen = (id: string) => setClosedIds((s) => {
        const n = new Set(s);
        if (n.has(id))
            n.delete(id);
        else
            n.add(id);
        return n;
    });
    if (!d)
        return <div className="skeleton h-40"/>;
    if (d.role !== "kharej")
        return null;
    if (dash) {
        const pages = Math.max(1, Math.ceil(d.balancers.length / PER_PAGE));
        const cur = Math.min(page, pages - 1);
        const items = d.balancers.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
        return (<div>
        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-bold">
              <Icon name="shield" size={16} className="text-cyan-300"/>{" " + i18nT("\u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u0633\u0627\u06CC\u0641\u0648\u0646 \u0648 Tor") + " "}</div>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("probe", exitProbeAction, i18nT("\u062A\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F"))}>
              {busy === "probe" ? <Spinner size={14}/> : <Icon name="refresh" size={14}/>}{" " + i18nT("\u062A\u0633\u062A \u067E\u06CC\u0646\u06AF") + " "}</button>
          </div>
          {d.balancers.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0647\u0646\u0648\u0632 \u0628\u0627\u0644\u0627\u0646\u0633\u0631\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</p>) : (<SlidePage k={cur}>
              <div className="grid items-start gap-3 sm:grid-cols-2">
                {items.map((b) => (<BalCard key={b.id} b={b} busy={busy} onPick={pick}/>))}
              </div>
            </SlidePage>)}
        </section>
        {d.balancers.length > 0 && pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
      </div>);
    }
    const pages = Math.max(1, Math.ceil(draft.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const start = cur * PER_PAGE;
    const patch = (idx: number, p: Partial<Draft>) => setDraft((ds) => ds.map((x, j) => (j === idx ? { ...x, ...p } : x)));
    const setMembers = (idx: number, ids: string[]) => setDraft((ds) => ds.map((x, j) => j === idx ? { ...x, members: ids, fallback: x.fallback && ids.includes(x.fallback) ? null : x.fallback } : x));
    const addBal = () => {
        const id = newId();
        setDraft([...draft, { id, name: "", strategy: "roundRobin", members: [], fallback: null }]);
        setPage(Math.floor(draft.length / PER_PAGE));
    };
    return (<section className="glass p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold">
          <Icon name="shield" size={16} className="text-cyan-300"/>{" " + i18nT("\u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u0633\u0627\u06CC\u0641\u0648\u0646 \u0648 Tor") + " "}</div>
        <div className="flex items-center gap-2">
          <button className="btn btn-sm" disabled={!!busy} onClick={addBal}>
            <Icon name="plus" size={14}/>{" " + i18nT("\u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u062C\u062F\u06CC\u062F") + " "}</button>
          <button className="btn btn-sm" disabled={!!busy} onClick={() => run("probe", exitProbeAction, i18nT("\u062A\u0633\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F"))}>
            {busy === "probe" ? <Spinner size={14}/> : <Icon name="refresh" size={14}/>}{" " + i18nT("\u062A\u0633\u062A \u067E\u06CC\u0646\u06AF (Real delay)") + " "}</button>
        </div>
      </div>

      <p className="mb-3 text-xs leading-6 text-slate-500">{" " + i18nT("\u0647\u0631 \u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u0686\u0646\u062F \u0639\u0636\u0648 \u062F\u0627\u0631\u062F \u0648 \u062A\u0631\u0627\u0641\u06CC\u06A9 \u0631\u0627 \u0637\u0628\u0642 \u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC \u0628\u06CC\u0646 \u0627\u0639\u0636\u0627\u06CC \u0633\u0627\u0644\u0645 \u067E\u062E\u0634 \u0645\u06CC\u200C\u06A9\u0646\u062F. \u0627\u06AF\u0631 \u0647\u0645\u0647\u200C\u06CC \u0627\u0639\u0636\u0627 \u0642\u0637\u0639 \u0634\u0648\u0646\u062F\u060C \u0641\u0627\u0644\u0628\u06A9 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0633\u0648\u0626\u06CC\u0686 \u062F\u0627\u062E\u0644 \u0647\u0633\u062A\u0647 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u06A9\u0627\u0631\u0628\u0631 \u0642\u0637\u0639\u06CC \u062D\u0633 \u0646\u0645\u06CC\u200C\u06A9\u0646\u062F.") + " "}</p>

      {draft.length === 0 ? (<p className="text-sm text-slate-500">{i18nT("\u0628\u0627 \u00AB\u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u062C\u062F\u06CC\u062F\u00BB \u06CC\u06A9 \u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u0628\u0633\u0627\u0632\u06CC\u062F.")}</p>) : (<>
          <SlidePage k={cur}>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              {draft.slice(start, start + PER_PAGE).map((x, k) => {
                const idx = start + k;
                const live = d.balancers.find((b) => b.id === x.id);
                const st = live ? BAL_STATUS[live.status] : { t: "\u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F\u0647", tone: "badge-warn" };
                const open = !closedIds.has(x.id);
                const fbOptions = d.items.filter((i) => !x.members.includes(i.id));
                return (<div key={x.id} className={CARD}>
                    <div role="button" tabIndex={0} onClick={() => toggleOpen(x.id)} onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            toggleOpen(x.id);
                        }
                    }} className="flex items-center justify-between gap-2 p-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="badge badge-mute shrink-0">{idx + 1}</span>
                        <span className="truncate text-sm font-bold">{x.name || i18nTV("\u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u27E60\u27E7", idx + 1)}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className={`badge ${st.tone} text-[0.68rem]`}>
                          <span className="dot"/>
                          {i18nT(st.t)}
                        </span>
                        <button type="button" className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" disabled={!!busy} onClick={(e) => {
                        e.stopPropagation();
                        setDraft(draft.filter((_, j) => j !== idx));
                    }}>
                          <Icon name="trash" size={14}/>
                        </button>
                      </div>
                    </div>

                    {open && (<div className="cursor-default space-y-2 border-t border-indigo-400/15 p-3">
                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">{i18nT("\u0646\u0627\u0645 \u0628\u0627\u0644\u0627\u0646\u0633\u0631")}</div>
                          <input className="field h-8 w-full text-sm" maxLength={40} placeholder={i18nTV("\u0628\u0627\u0644\u0627\u0646\u0633\u0631 \u27E60\u27E7", idx + 1)} value={x.name} onChange={(e) => patch(idx, { name: e.target.value })}/>
                        </div>

                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">{i18nT("\u0627\u0633\u062A\u0631\u0627\u062A\u0698\u06CC")}</div>
                          <select className="field h-8 w-full text-sm" value={x.strategy} onChange={(e) => patch(idx, { strategy: e.target.value as Strategy })}>
                            {STRATEGIES.map((s) => (<option key={s} value={s}>
                                {STRATEGY_LABEL[s]}
                              </option>))}
                          </select>
                        </div>

                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">{i18nT("\u0627\u0639\u0636\u0627 (Psiphon / Tor)")}</div>
                          <TagPicker options={d.items} selected={x.members} placeholder={i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u0639\u0636\u0648\u2026")} onChange={(ids) => setMembers(idx, ids)}/>
                        </div>

                        <div>
                          <div className="mb-1.5 text-xs text-slate-400">{i18nT("\u0641\u0627\u0644\u0628\u06A9 (\u0648\u0642\u062A\u06CC \u0647\u0645\u0647\u200C\u06CC \u0627\u0639\u0636\u0627 \u0642\u0637\u0639 \u0628\u0627\u0634\u0646\u062F)")}</div>
                          <select className="field h-8 w-full text-sm" value={x.fallback ?? ""} onChange={(e) => patch(idx, { fallback: e.target.value || null })}>
                            <option value="">{i18nT("\u2014 \u0628\u062F\u0648\u0646 \u0641\u0627\u0644\u0628\u06A9 \u2014")}</option>
                            <option value={DIRECT_ID}>{i18nT(DIRECT_LABEL)}</option>
                            {fbOptions.map((o) => (<option key={o.id} value={o.id}>
                                {optionLabel(o)}
                                {o.enabled ? "" : i18nT(" (\u062E\u0627\u0645\u0648\u0634)")}
                              </option>))}
                          </select>
                        </div>

                        {live && <BalInfo b={live} busy={busy} onPick={pick}/>}
                      </div>)}
                  </div>);
            })}
            </div>
          </SlidePage>
          {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
        </>)}

      <div className="mt-3 flex justify-end border-t border-white/[0.06] pt-3">
        <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={save}>
          {busy === "save" ? <Spinner size={14}/> : <Icon name="bolt" size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644") + " "}</button>
      </div>
    </section>);
}
/** کادر چندانتخابی اعضا: هر عضو به‌صورت تگ خنثی «Psiphon - Austria» یا «Tor - Austria» نمایش داده می‌شود. */
function TagPicker({ options, selected, placeholder, onChange, }: {
    options: ExitMonItem[];
    selected: string[];
    placeholder: string;
    onChange: (ids: string[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open)
            return;
        const h = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node))
                setOpen(false);
        };
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, [open]);
    const byId = new Map(options.map((o) => [o.id, o]));
    const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
    return (<div ref={ref} className="relative">
      <button type="button" className="field flex min-h-8 w-full flex-wrap items-center gap-1 text-start text-sm" onClick={() => setOpen((o) => !o)}>
        {selected.length === 0 && <span className="text-slate-500">{placeholder}</span>}
        {selected.map((id) => {
            const o = byId.get(id);
            return (<span key={id} className={`${PICK_CHIP} ${TAG_NEUTRAL}`}>
              {o ? optionLabel(o) : id}
              <span role="button" className="px-0.5 text-slate-400 hover:text-rose-300" onClick={(e) => {
                    e.stopPropagation();
                    toggle(id);
                }}>
                ×
              </span>
            </span>);
        })}
      </button>
      {open && (<div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-white/[0.1] bg-slate-950 p-1 shadow-xl">
          {options.map((o) => (<button key={o.id} type="button" className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-white/5" onClick={() => toggle(o.id)}>
              <span>{optionLabel(o)}</span>
              {selected.includes(o.id) && <span className="h-2 w-2 shrink-0 rounded-full bg-slate-400"/>}
            </button>))}
          {options.length === 0 && <div className="px-2 py-1.5 text-xs text-slate-500">{i18nT("\u0639\u0636\u0648\u06CC \u0633\u0627\u062E\u062A\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</div>}
        </div>)}
    </div>);
}
/** اطلاعات زیر هر بالانسر: ارزیابی، اعضا با پینگ و رنگ وضعیت، فالبک و Override. */
function BalInfo({ b, busy, onPick, }: {
    b: BalView;
    busy: string | null;
    onPick: (balId: string, exitId: string | null) => void;
}) {
    return (<div className="space-y-2">
      <div className="rounded-lg border border-white/[0.06] bg-black/20 px-2.5 py-2 text-[0.72rem] leading-6 text-slate-300">
        <span className="text-slate-500">{i18nT("\u0627\u0631\u0632\u06CC\u0627\u0628\u06CC:") + " "}</span>
        {evalLine(b)}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {b.members.map((m) => {
            const mm = m as LiveMember;
            return (<MemberChip key={m.id} m={mm} tone={memberTone(b, mm)} active={b.overrideId === m.id} disabled={!!busy} onClick={() => onPick(b.id, b.overrideId === m.id ? null : m.id)}/>);
        })}
        {b.members.length === 0 && <span className="text-[0.7rem] text-slate-500">{i18nT("\u0639\u0636\u0648 \u0641\u0639\u0627\u0644\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.")}</span>}
        {b.fallbackId && (<span className={`${MEMBER_CHIP} ${TAG_FALLBACK}`}>{i18nT("\u0641\u0627\u0644\u0628\u06A9:") + " "}{fbName(b)}</span>)}
      </div>

      {b.overrideId && (<div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-400/20 bg-cyan-400/5 px-2.5 py-1.5 text-[0.7rem] text-cyan-100">
          <span>{i18nT("\u062D\u0627\u0644\u062A \u062F\u0633\u062A\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A (\u0645\u0648\u0642\u062A\u060C \u0628\u0627 \u0631\u06CC\u200C\u0627\u0633\u062A\u0627\u0631\u062A \u0647\u0633\u062A\u0647 \u067E\u0627\u06A9 \u0645\u06CC\u200C\u0634\u0648\u062F)")}</span>
          <button type="button" className="shrink-0 rounded px-1.5 text-slate-300 hover:text-rose-300" disabled={!!busy} onClick={() => onPick(b.id, null)}>{" " + i18nT("\u00D7 \u0644\u063A\u0648") + " "}</button>
        </div>)}
    </div>);
}
function MemberChip({ m, tone, active, disabled, onClick, }: {
    m: LiveMember;
    tone: string;
    active: boolean;
    disabled: boolean;
    onClick: () => void;
}) {
    const txt = m.down ? i18nT("\u0642\u0637\u0639") : m.latencyMs != null ? `${m.latencyMs} ms` : "—";
    return (<button type="button" disabled={disabled} onClick={onClick} title={i18nT("\u0627\u0646\u062A\u062E\u0627\u0628 \u062F\u0633\u062A\u06CC \u0645\u0648\u0642\u062A (Override)")} className={`${MEMBER_CHIP} ${tone} ${active ? "ring-1 ring-cyan-300" : ""}`}>
      {optionLabel(m)} · <b>{txt}</b>
      {active ? i18nT(" \u00B7 \u062F\u0633\u062A\u06CC") : ""}
    </button>);
}
/** کارت بالانسر در داشبورد بریج: همیشه باز (بدون کشویی) با همان استایل کارت صفحه. */
function BalCard({ b, busy, onPick, }: {
    b: BalView;
    busy: string | null;
    onPick: (balId: string, exitId: string | null) => void;
}) {
    const s = BAL_STATUS[b.status];
    return (<div className={CARD_PLAIN}>
      <div className="flex items-center justify-between gap-2 p-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold">{b.name}</div>
          <div className="text-xs text-slate-400">{STRATEGY_LABEL[b.strategy]}</div>
        </div>
        <span className={`badge ${s.tone} shrink-0 text-[0.65rem]`}>
          <span className="dot"/>
          {i18nT(s.t)}
        </span>
      </div>
      <div className="border-t border-indigo-400/15 p-3">
        <BalInfo b={b} busy={busy} onPick={onPick}/>
      </div>
    </div>);
}