"use client";
import { i18nT } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { addWarpMasqueOutboundAction, createWarpMasqueAccountAction, getWarpMasqueAction, removeWarpMasqueOutboundAction, } from "@/app/warp-actions";
import { CopyButton, Icon, Modal, Spinner, timeAgo, useUI } from "@/components/ui";
export interface WarpStateView {
    account: {
        privateKey: string;
        publicKey: string;
        address: string[];
        endpoint: string;
        createdAt: number;
    } | null;
    outbound: boolean;
}
export default function WarpMasqueModal({ open, onClose, onChanged }: {
    open: boolean;
    onClose: () => void;
    onChanged?: () => void;
}) {
    const { toast, confirm } = useUI();
    const [st, setSt] = useState<WarpStateView | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const load = useCallback(async () => {
        try {
            const r = await getWarpMasqueAction();
            if (r.ok && r.data)
                setSt(r.data);
        }
        catch {
            /* ignore */
        }
    }, []);
    useEffect(() => {
        if (!open)
            return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [open, load]);
    async function run(key: string, fn: () => Promise<{
        ok: boolean;
        error?: string;
        data?: WarpStateView;
        msgs?: {
            level: string;
            text: string;
        }[];
    }>, okText: string) {
        setBusy(key);
        try {
            const r = await fn();
            if (!r.ok)
                toast("error", r.error ?? i18nT("\u0639\u0645\u0644\u06CC\u0627\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F"));
            else
                toast("ok", okText);
            if (r.data)
                setSt(r.data);
            if (okText && r.ok)
                onChanged?.();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function createAccount() {
        if (st?.account) {
            const ok = await confirm({ title: i18nT("\u0633\u0627\u062E\u062A \u0627\u06A9\u0627\u0646\u062A WARP \u062C\u062F\u06CC\u062F\u061F"), body: i18nT("\u0627\u06A9\u0627\u0646\u062A \u0641\u0639\u0644\u06CC \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0627\u06AF\u0631 outbound WARP \u0641\u0639\u0627\u0644 \u0628\u0627\u0634\u062F\u060C \u0628\u0627 \u0627\u06A9\u0627\u0646\u062A \u062C\u062F\u06CC\u062F \u0628\u0647\u200C\u0631\u0648\u0632\u0631\u0633\u0627\u0646\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F."), okText: i18nT("\u0633\u0627\u062E\u062A \u0627\u06A9\u0627\u0646\u062A \u062C\u062F\u06CC\u062F") });
            if (!ok)
                return;
        }
        await run("create", createWarpMasqueAccountAction, i18nT("\u0627\u06A9\u0627\u0646\u062A WARP \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"));
    }
    async function addOutbound() {
        await run("add", addWarpMasqueOutboundAction, i18nT("outbound WARP over MASQUE \u0627\u0636\u0627\u0641\u0647 \u0634\u062F"));
    }
    async function removeOutbound() {
        const ok = await confirm({ title: i18nT("\u062D\u0630\u0641 outbound WARP over MASQUE\u061F"), body: i18nT("\u0642\u0648\u0627\u0646\u06CC\u0646 Routing \u06A9\u0647 \u0628\u0647 \u0622\u0646 \u0627\u0634\u0627\u0631\u0647 \u0645\u06CC\u200C\u06A9\u0646\u0646\u062F \u062F\u06CC\u06AF\u0631 \u0627\u0639\u062A\u0628\u0627\u0631 \u0646\u062F\u0627\u0631\u0646\u062F."), okText: i18nT("\u062D\u0630\u0641"), danger: true });
        if (ok)
            await run("remove", removeWarpMasqueOutboundAction, i18nT("outbound WARP \u062D\u0630\u0641 \u0634\u062F"));
    }
    const acct = st?.account ?? null;
    return (<Modal open={open} onClose={onClose} title="Cloudflare WARP — MASQUE" wide>
      {!st ? (<div className="skeleton h-48"/>) : (<div className="space-y-4 text-sm">
          <button className="btn btn-primary" disabled={!!busy} onClick={() => void createAccount()}>
            {busy === "create" ? <Spinner size={15}/> : <Icon name="bolt" size={15}/>}
            {acct ? "Create new WARP account" : "Create WARP account"}
          </button>

          {acct && (<div className="glass-flat space-y-2 rounded-xl p-3 text-xs">
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Tunnel address</span><span className="ltr" dir="ltr">{acct.address.join(" , ")}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Endpoint</span><span className="ltr" dir="ltr">{acct.endpoint}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Public key</span><span className="ltr max-w-[70%] truncate" dir="ltr">{acct.publicKey}</span><CopyButton text={acct.publicKey} label={i18nT("\u06A9\u067E\u06CC")}/></div>
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Private key</span><span className="ltr max-w-[70%] truncate" dir="ltr">{acct.privateKey.split("\n").filter((x) => x && !x.startsWith("-----")).join("")}</span><CopyButton text={acct.privateKey} label={i18nT("\u06A9\u067E\u06CC")}/></div>
              <div className="text-[0.65rem] text-slate-500">{i18nT("\u0633\u0627\u062E\u062A\u0647\u200C\u0634\u062F\u0647:") + " "}{timeAgo(acct.createdAt)}</div>
            </div>)}

          <div className="flex items-center gap-3 text-xs text-slate-500"><div className="h-px flex-1 bg-white/10"/>MASQUE<div className="h-px flex-1 bg-white/10"/></div>
          <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-6 text-slate-300">{" " + i18nT("\u06CC\u06A9 \u062F\u0633\u062A\u06AF\u0627\u0647 WARP \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0628\u0631\u0627\u06CC MASQUE \u062B\u0628\u062A \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u0627\u06A9\u0627\u0646\u062A WireGuard \u062F\u0633\u062A\u200C\u0646\u062E\u0648\u0631\u062F\u0647 \u0645\u06CC\u200C\u0645\u0627\u0646\u062F. WARP over MASQUE \u0627\u0632 HTTP/3 \u0648 \u0633\u0631\u0648\u0631 consumer-masque.cloudflareclient.com \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0645\u06CC\u200C\u06A9\u0646\u062F.") + " "}</div>

          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" disabled={!acct || !!busy} onClick={() => void addOutbound()}>
              {busy === "add" ? <Spinner size={15}/> : <Icon name="plus" size={15}/>} + Add WARP over MASQUE outbound
            </button>
            {st.outbound && (<button className="btn btn-danger" disabled={!!busy} onClick={() => void removeOutbound()}>{i18nT("\u062D\u0630\u0641 outbound WARP")}</button>)}
            {st.outbound && <span className="badge badge-ok">{i18nT("outbound warp-masque \u0641\u0639\u0627\u0644 \u0627\u0633\u062A")}</span>}
          </div>
        </div>)}
    </Modal>);
}
