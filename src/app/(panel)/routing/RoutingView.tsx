"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { getRoutingAction, saveRoutingAction, type RoutingData } from "@/app/routing-actions";
import { Empty, Icon, PageHeader, Spinner, useUI } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import type { RoutingRule } from "@/lib/routing";
type Draft = {
    name: string;
    inbound: string[];
    outbound: string;
    enabled: boolean;
    sourceIP: string;
    sourcePort: string;
    vlessRoute: string;
    network: string;
    protocol: string;
    attrs: string;
    ip: string;
    domain: string;
    user: string;
    port: string;
};
const BLANK_DRAFT: Draft = {
    name: "",
    inbound: [],
    outbound: "direct",
    enabled: true,
    sourceIP: "",
    sourcePort: "",
    vlessRoute: "",
    network: "",
    protocol: "",
    attrs: "",
    ip: "",
    domain: "",
    user: "",
    port: "",
};
const PER_PAGE = 6;
export default function RoutingView() {
    const { notify, toast } = useUI();
    const [d, setD] = useState<RoutingData | null>(null);
    const [rules, setRules] = useState<Draft[]>([]);
    const [busy, setBusy] = useState(false);
    const [page, setPage] = useState(0);
    const load = useCallback(async () => {
        const r = await getRoutingAction();
        if (r.ok && r.data) {
            setD(r.data);
            setRules(r.data.rules.map((x: RoutingRule) => ({
                name: x.name,
                inbound: x.inbound,
                outbound: x.outbound,
                enabled: x.enabled !== false,
                sourceIP: x.sourceIP ?? "",
                sourcePort: x.sourcePort ?? "",
                vlessRoute: x.vlessRoute ?? "",
                network: x.network ?? "",
                protocol: x.protocol ?? "",
                attrs: x.attrs ?? "",
                ip: x.ip ?? "",
                domain: x.domain ?? "",
                user: x.user ?? "",
                port: x.port ?? "",
            })));
        }
    }, []);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);
    if (!d)
        return <div className="skeleton h-40"/>;
    if (d.role !== "kharej") {
        return (<div>
        <PageHeader title={i18nT("روتینگ")}/>
        <Empty icon="forward" title={i18nT("\u0627\u06CC\u0646 \u0628\u062E\u0634 \u0641\u0642\u0637 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C (\u0628\u0631\u06CC\u062C) \u0627\u0633\u062A")} body={i18nT("\u0631\u0648\u0644\u200C\u0647\u0627\u06CC \u0645\u0633\u06CC\u0631\u06CC\u0627\u0628\u06CC \u0631\u0648\u06CC \u0628\u0631\u06CC\u062C \u0627\u0639\u0645\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")}/>
      </div>);
    }
    const enabledOut = d.outbounds.filter((o) => o.enabled);
    const labelOf = (v: string) => runtimeT(d.outbounds.find((o) => o.value === v)?.label ?? i18nT("\u0646\u0627\u0645\u0639\u062A\u0628\u0631"));
    const pages = Math.max(1, Math.ceil(rules.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const start = cur * PER_PAGE;
    const items = rules.slice(start, start + PER_PAGE);
    const patch = (i: number, p: Partial<Draft>) => setRules((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
    const removeAt = (i: number) => setRules(rules.filter((_, j) => j !== i));
    const addRule = () => {
        setRules([...rules, { ...BLANK_DRAFT }]);
        setPage(Math.floor(rules.length / PER_PAGE));
    };
    async function save() {
        setBusy(true);
        try {
            const r = await saveRoutingAction(rules);
            notify({ ok: r.ok, error: r.error, msgs: r.msgs }, i18nT("\u0631\u0648\u0644\u200C\u0647\u0627 \u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F"));
            if (r.data)
                setD(r.data);
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(false);
        }
    }
    return (<div>
      <PageHeader title={i18nT("روتینگ")} subtitle={i18nT("\u062A\u0631\u0627\u0641\u06CC\u06A9 \u0647\u0631 \u0628\u0631\u06CC\u062C \u0631\u0627 \u0628\u0647 \u06CC\u06A9 \u062E\u0631\u0648\u062C\u06CC \u0647\u062F\u0627\u06CC\u062A \u06A9\u0646\u06CC\u062F. \u0631\u0648\u0644\u200C\u0647\u0627 \u0628\u0647 \u062A\u0631\u062A\u06CC\u0628 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")} actions={<>
            <button className="btn btn-sm" disabled={busy} onClick={addRule}>
              <Icon name="plus" size={14}/>{" " + i18nT("\u0631\u0648\u0644 \u062C\u062F\u06CC\u062F") + " "}</button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
              {busy ? <Spinner size={12}/> : <Icon name="bolt" size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644") + " "}</button>
          </>}/>

      {d.inboundGroups.length === 0 && (<Empty icon="link" title={i18nT("\u0628\u0631\u06CC\u062C\u06CC \u0648\u0635\u0644 \u0646\u06CC\u0633\u062A")} body={i18nT("\u0627\u0628\u062A\u062F\u0627 \u062F\u0631 \u0635\u0641\u062D\u0647\u200C\u06CC \u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u06CC\u062C \u06CC\u06A9 Bundle \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F\u061B \u0628\u0639\u062F \u0628\u0631\u06CC\u062C \u0627\u06CC\u0646\u062C\u0627 \u0628\u0631\u0627\u06CC \u0631\u0648\u0644 \u0642\u0627\u0628\u0644 \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u0634\u0648\u062F.")}/>)}

      {rules.length === 0 && d.inboundGroups.length > 0 && (<Empty icon="forward" title={i18nT("\u0647\u06CC\u0686 \u0631\u0648\u0644\u06CC \u0646\u06CC\u0633\u062A")} body={i18nT("\u0628\u0631\u0627\u06CC \u0647\u062F\u0627\u06CC\u062A \u062A\u0631\u0627\u0641\u06CC\u06A9 \u06CC\u06A9 \u0628\u0631\u06CC\u062C\u060C \u0631\u0648\u0644 \u062C\u062F\u06CC\u062F \u0628\u0633\u0627\u0632\u06CC\u062F.")}/>)}

      {rules.length > 0 && (<>
          <SlidePage k={cur}>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {items.map((r, k) => {
                const i = start + k;
                return (<section key={i} className="glass flex flex-col gap-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="badge badge-mute shrink-0">{i + 1}</span>
                        <input className="field h-8 min-w-0 text-sm" value={r.name} maxLength={40} placeholder={i18nTV("\u0631\u0648\u0644 \u27E60\u27E7", i + 1)} onChange={(e) => patch(i, { name: e.target.value })}/>
                      </div>
                      <button className="btn btn-ghost btn-sm shrink-0 text-slate-500 hover:text-rose-300" onClick={() => removeAt(i)}>
                        <Icon name="trash" size={14}/>
                      </button>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-400">
                      <input type="checkbox" checked={r.enabled} onChange={(e) => patch(i, { enabled: e.target.checked })}/>{" " + i18nT("\u0641\u0639\u0627\u0644") + " "}</label>

                    <BridgePicker groups={d.inboundGroups} selectedTags={r.inbound} onChange={(tags) => patch(i, { inbound: tags })}/>

                    <AdvancedFields v={r} set={(p) => patch(i, p)}/>

                    <div className="mt-auto">
                      <div className="mb-1.5 text-xs text-slate-400">{i18nT("\u0627\u0648\u062A\u0628\u0627\u0646\u062F (\u062E\u0631\u0648\u062C\u06CC)")}</div>
                      <select className="field h-8 text-sm" value={r.outbound} onChange={(e) => patch(i, { outbound: e.target.value })}>
                        {r.outbound && !enabledOut.some((o) => o.value === r.outbound) && (<option value={r.outbound}>{labelOf(r.outbound)}{" " + i18nT("(\u063A\u06CC\u0631\u0641\u0639\u0627\u0644)")}</option>)}
                        {enabledOut.map((o) => (<option key={o.value} value={o.value}>{runtimeT(o.label)}</option>))}
                      </select>
                    </div>
                  </section>);
            })}
            </div>
          </SlidePage>
          {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
        </>)}
    </div>);
}
function AFld({ label, children }: {
    label: string;
    children: React.ReactNode;
}) {
    return (<label className="block">
      <span className="mb-1 block text-[0.7rem] text-slate-400">{label}</span>
      {children}
    </label>);
}
function AdvancedFields({ v, set }: {
    v: Draft;
    set: (p: Partial<Draft>) => void;
}) {
    const C = "field h-8 text-xs";
    return (<details className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2">
      <summary className="cursor-pointer text-xs text-slate-400">{i18nT("\u0634\u0631\u0627\u06CC\u0637 \u067E\u06CC\u0634\u0631\u0641\u062A\u0647 (Source / IP / Domain / Port / ...)")}</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <AFld label="Source IPs"><input className={C} value={v.sourceIP} onChange={(e) => set({ sourceIP: e.target.value })} placeholder="0.0.0.0/8, fc00::/7, geoip:ir"/></AFld>
        <AFld label="Source port"><input className={C} value={v.sourcePort} onChange={(e) => set({ sourcePort: e.target.value })} placeholder="53,443,1000-2000"/></AFld>
        <AFld label="VLESS route"><input className={C} value={v.vlessRoute} onChange={(e) => set({ vlessRoute: e.target.value })} placeholder="53,443,1000-2000"/></AFld>
        <AFld label="Network">
          <select className={C} value={v.network} onChange={(e) => set({ network: e.target.value })}>
            <option value="">any</option>
            <option value="tcp">tcp</option>
            <option value="udp">udp</option>
            <option value="tcp,udp">tcp,udp</option>
          </select>
        </AFld>
        <AFld label="Protocol"><input className={C} value={v.protocol} onChange={(e) => set({ protocol: e.target.value })} placeholder="http, tls, bittorrent"/></AFld>
        <AFld label="Attributes"><input className={C} value={v.attrs} onChange={(e) => set({ attrs: e.target.value })} placeholder=":method=GET, :path=/..."/></AFld>
        <AFld label="IP"><input className={C} value={v.ip} onChange={(e) => set({ ip: e.target.value })} placeholder="geoip:private, 192.168.0.0/16"/></AFld>
        <AFld label="Domain Name"><input className={C} value={v.domain} onChange={(e) => set({ domain: e.target.value })} placeholder="example.com, geosite:cn"/></AFld>
        <AFld label="User"><input className={C} value={v.user} onChange={(e) => set({ user: e.target.value })} placeholder="email1, email2"/></AFld>
        <AFld label="Port"><input className={C} value={v.port} onChange={(e) => set({ port: e.target.value })} placeholder="443, 1000-2000"/></AFld>
      </div>
      <p className="mt-2 text-[0.65rem] leading-5 text-slate-500">{i18nT("\u0641\u06CC\u0644\u062F\u0647\u0627\u06CC \u062E\u0627\u0644\u06CC \u06CC\u0639\u0646\u06CC \u0628\u062F\u0648\u0646 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A. \u0686\u0646\u062F \u0645\u0642\u062F\u0627\u0631 \u0631\u0627 \u0628\u0627 \u06A9\u0627\u0645\u0627 \u06CC\u0627 \u062E\u0637 \u062C\u062F\u06CC\u062F \u062C\u062F\u0627 \u06A9\u0646\u06CC\u062F. \u0642\u0648\u0627\u0646\u06CC\u0646 \u0628\u0647 \u062A\u0631\u062A\u06CC\u0628 \u0627\u0632 \u0628\u0627\u0644\u0627 \u0627\u062C\u0631\u0627 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")}</p>
    </details>);
}
/** کادر چندانتخابی بریج (اینباند) مثل 3x-ui: با کلیک لیست باز می‌شود و انتخاب‌ها به‌صورت تگ نمایش داده می‌شوند. */
function BridgePicker({ groups, selectedTags, onChange, }: {
    groups: {
        key: string;
        label: string;
        tags: string[];
    }[];
    selectedTags: string[];
    onChange: (tags: string[]) => void;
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
    const isOn = (g: {
        tags: string[];
    }) => g.tags.length > 0 && g.tags.every((t) => selectedTags.includes(t));
    const selected = groups.filter(isOn);
    const toggle = (g: {
        tags: string[];
    }) => {
        const on = isOn(g);
        onChange(on ? selectedTags.filter((t) => !g.tags.includes(t)) : [...new Set([...selectedTags, ...g.tags])]);
    };
    const remove = (g: {
        tags: string[];
    }) => onChange(selectedTags.filter((t) => !g.tags.includes(t)));
    return (<div className="relative" ref={ref}>
      <div className="mb-1.5 text-xs text-slate-400">{i18nT("\u0628\u0631\u06CC\u062C (\u0627\u06CC\u0646\u0628\u0627\u0646\u062F)")}</div>
      <div role="button" tabIndex={0} onClick={() => setOpen((o) => !o)} onKeyDown={(e) => e.key === "Enter" && setOpen((o) => !o)} className="field flex min-h-8 cursor-pointer flex-wrap items-center gap-1.5 py-1 text-sm">
        {selected.length === 0 && <span className="text-slate-500">{i18nT("\u0647\u0645\u0647\u200C\u06CC \u0628\u0631\u06CC\u062C\u200C\u0647\u0627 (\u0628\u062F\u0648\u0646 \u0645\u062D\u062F\u0648\u062F\u06CC\u062A)")}</span>}
        {selected.map((g) => (<span key={g.key} className="inline-flex items-center gap-1 rounded-md border border-cyan-400/40 bg-cyan-400/15 px-2 py-0.5 text-[0.72rem] text-cyan-100">
            {g.label}
            <button type="button" aria-label={i18nT("\u062D\u0630\u0641")} onClick={(e) => {
                e.stopPropagation();
                remove(g);
            }} className="text-cyan-200/80 hover:text-white">
              ×
            </button>
          </span>))}
      </div>

      {open && (<div className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-white/10 bg-[#0d1426] p-1 shadow-xl">
          {groups.length === 0 && <div className="p-2 text-xs text-slate-500">{i18nT("\u0628\u0631\u06CC\u062C\u06CC \u0648\u0635\u0644 \u0646\u06CC\u0633\u062A.")}</div>}
          {groups.map((g) => {
                const on = isOn(g);
                return (<button key={g.key} type="button" onClick={() => toggle(g)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-sm transition ${on ? "bg-cyan-400/15 text-cyan-100" : "text-slate-300 hover:bg-white/[0.05]"}`}>
                <span>{g.label}</span>
                {on && <Icon name="check" size={14} className="text-cyan-300"/>}
              </button>);
            })}
        </div>)}
    </div>);
}
