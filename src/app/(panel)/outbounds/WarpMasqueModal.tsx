"use client";

import { useCallback, useEffect, useState } from "react";
import {
  addWarpMasqueOutboundAction,
  createWarpMasqueAccountAction,
  getWarpMasqueAction,
  removeWarpMasqueOutboundAction,
} from "@/app/warp-actions";
import { CopyButton, Icon, Modal, Spinner, timeAgo, useUI } from "@/components/ui";

export interface WarpStateView {
  account: { privateKey: string; publicKey: string; address: string[]; endpoint: string; createdAt: number } | null;
  outbound: boolean;
}

export default function WarpMasqueModal({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged?: () => void }) {
  const { toast, confirm } = useUI();
  const [st, setSt] = useState<WarpStateView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await getWarpMasqueAction();
      if (r.ok && r.data) setSt(r.data);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [open, load]);

  async function run(key: string, fn: () => Promise<{ ok: boolean; error?: string; data?: WarpStateView; msgs?: { level: string; text: string }[] }>, okText: string) {
    setBusy(key);
    try {
      const r = await fn();
      if (!r.ok) toast("error", r.error ?? "عملیات ناموفق بود");
      else toast("ok", okText);
      if (r.data) setSt(r.data);
      if (okText && r.ok) onChanged?.();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function createAccount() {
    if (st?.account) {
      const ok = await confirm({ title: "ساخت اکانت WARP جدید؟", body: "اکانت فعلی جایگزین می‌شود. اگر outbound WARP فعال باشد، با اکانت جدید به‌روزرسانی می‌شود.", okText: "ساخت اکانت جدید" });
      if (!ok) return;
    }
    await run("create", createWarpMasqueAccountAction, "اکانت WARP ساخته شد");
  }

  async function addOutbound() {
    await run("add", addWarpMasqueOutboundAction, "outbound WARP over MASQUE اضافه شد");
  }

  async function removeOutbound() {
    const ok = await confirm({ title: "حذف outbound WARP over MASQUE؟", body: "قوانین Routing که به آن اشاره می‌کنند دیگر اعتبار ندارند.", okText: "حذف", danger: true });
    if (ok) await run("remove", removeWarpMasqueOutboundAction, "outbound WARP حذف شد");
  }

  const acct = st?.account ?? null;
  return (
    <Modal open={open} onClose={onClose} title="Cloudflare WARP — MASQUE" wide>
      {!st ? (
        <div className="skeleton h-48" />
      ) : (
        <div className="space-y-4 text-sm">
          <button className="btn btn-primary" disabled={!!busy} onClick={() => void createAccount()}>
            {busy === "create" ? <Spinner size={15} /> : <Icon name="bolt" size={15} />}
            {acct ? "Create new WARP account" : "Create WARP account"}
          </button>

          {acct && (
            <div className="glass-flat space-y-2 rounded-xl p-3 text-xs">
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Tunnel address</span><span className="ltr" dir="ltr">{acct.address.join(" , ")}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Endpoint</span><span className="ltr" dir="ltr">{acct.endpoint}</span></div>
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Public key</span><span className="ltr max-w-[70%] truncate" dir="ltr">{acct.publicKey}</span><CopyButton text={acct.publicKey} label="کپی" /></div>
              <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Private key</span><span className="ltr max-w-[70%] truncate" dir="ltr">{acct.privateKey.split("\n").filter((x) => x && !x.startsWith("-----")).join("")}</span><CopyButton text={acct.privateKey} label="کپی" /></div>
              <div className="text-[0.65rem] text-slate-500">ساخته‌شده: {timeAgo(acct.createdAt)}</div>
            </div>
          )}

          <div className="flex items-center gap-3 text-xs text-slate-500"><div className="h-px flex-1 bg-white/10" />MASQUE<div className="h-px flex-1 bg-white/10" /></div>
          <div className="rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-6 text-slate-300">
            یک دستگاه WARP جداگانه برای MASQUE ثبت می‌شود؛ اکانت WireGuard دست‌نخورده می‌ماند. WARP over MASQUE از HTTP/3 و سرور consumer-masque.cloudflareclient.com استفاده می‌کند.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary" disabled={!acct || !!busy} onClick={() => void addOutbound()}>
              {busy === "add" ? <Spinner size={15} /> : <Icon name="plus" size={15} />} + Add WARP over MASQUE outbound
            </button>
            {st.outbound && (
              <button className="btn btn-danger" disabled={!!busy} onClick={() => void removeOutbound()}>حذف outbound WARP</button>
            )}
            {st.outbound && <span className="badge badge-ok">outbound warp-masque فعال است</span>}
          </div>
        </div>
      )}
    </Modal>
  );
}
