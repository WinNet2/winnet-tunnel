"use client";
import { i18nT } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { getBridgesAction, type BridgesData } from "@/app/bridge-actions";
import { Icon } from "@/components/ui";
import Pager, { SlidePage } from "@/components/Pager";
import CdnMonitor from "./tunnel/CdnMonitor";
import BridgeCleanIps from "./BridgeCleanIps";
import { onCleanIpsChanged } from "@/lib/clean-sync";
const PER_PAGE = 1;
/** مانیتور CDN و پروتکل بریج‌ها در داشبورد؛ هر صفحه یک تانل. روی پورتال کنترل کامل، روی بریج فقط نمایش. */
export default function BridgeMonitors() {
    const [d, setD] = useState<BridgesData | null>(null);
    const [page, setPage] = useState(0);
    const inFlight = useRef(false);
    const load = useCallback(async () => {
        if (inFlight.current || document.hidden)
            return;
        inFlight.current = true;
        try {
            const r = await getBridgesAction();
            if (r.ok && r.data)
                setD(r.data);
        }
        finally {
            inFlight.current = false;
        }
    }, []);
    useEffect(() => {
        void load();
        const t = setInterval(() => { if (!document.hidden) void load(); }, 4000);
        const vis = () => { if (!document.hidden) void load(); };
        document.addEventListener("visibilitychange", vis);
        return () => {
            clearInterval(t);
            document.removeEventListener("visibilitychange", vis);
        };
    }, [load]);
    useEffect(() => onCleanIpsChanged(() => void load()), [load]);
    if (!d)
        return <div className="skeleton h-40"/>;
    if (d.bridges.length === 0)
        return <p className="text-sm text-slate-500">{i18nT("\u0647\u0646\u0648\u0632 \u0628\u0631\u06CC\u062C\u06CC \u0627\u0636\u0627\u0641\u0647 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.")}</p>;
    const readOnly = d.role !== "iran";
    const pages = Math.max(1, Math.ceil(d.bridges.length / PER_PAGE));
    const cur = Math.min(page, pages - 1);
    const items = d.bridges.slice(cur * PER_PAGE, cur * PER_PAGE + PER_PAGE);
    return (<div className="min-w-0">
      <SlidePage k={cur}>
        <div className="space-y-4">
          {items.map((b) => (<div key={b.id} className="glass min-w-0 max-w-full overflow-hidden p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2 font-bold">
                <Icon name="link" size={16} className="text-violet-300"/>{" " + i18nT("\u062A\u0627\u0646\u0644 -") + " "}{b.name}
              </div>
              <CdnMonitor b={b} variant="dashboard" readOnly={readOnly} onData={setD}/>
            </div>))}
        </div>
      </SlidePage>
      {pages > 1 && <Pager page={cur + 1} pages={pages} onChange={(p) => setPage(p - 1)}/>}
      {readOnly && <BridgeCleanIps bridges={d.bridges}/>}
    </div>);
}
