"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { disableCdnTunnelAction, saveTunnelAction, setRoleAction } from "@/app/actions";
import { Field, Icon, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import { CDNS, CDN_LABEL, CDN_PORTS, FINGERPRINTS, PROTOS, XHTTP_MODES, defaultConfig, randomPath, type Cdn, type Config, type Proto, } from "@/lib/types";
import { activeProtos } from "@/lib/xray";
import { useEffect } from "react";
import BridgesPanel from "./BridgesPanel";
const PROTO_NAME: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const PROTO_HINT: Record<Proto, string> = {
    ws: "\u067E\u0627\u06CC\u062F\u0627\u0631\u062A\u0631\u06CC\u0646 \u0648 \u0633\u0627\u0632\u06AF\u0627\u0631\u062A\u0631\u06CC\u0646 \u06AF\u0632\u06CC\u0646\u0647 \u0628\u0627 CDN",
    httpupgrade: "\u0633\u0628\u06A9\u200C\u062A\u0631 \u0627\u0632 WebSocket\u061B \u0647\u062F\u0631\u0647\u0627\u06CC \u06A9\u0645\u062A\u0631",
    xhttp: "\u062C\u062F\u06CC\u062F\u062A\u0631\u06CC\u0646 \u062A\u0631\u0646\u0633\u067E\u0648\u0631\u062A\u061B \u0645\u0646\u0627\u0633\u0628 \u0634\u0628\u06A9\u0647\u200C\u0647\u0627\u06CC \u0633\u062E\u062A\u200C\u06AF\u06CC\u0631",
};
function Card({ title, icon, summary, children, open = true, onToggle, }: {
    title: string;
    icon: string;
    summary: string;
    children: ReactNode;
    open?: boolean;
    onToggle?: () => void;
}) {
    const head = (<>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300">
        <Icon name={icon} size={20}/>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-bold">{title}</span>
        <span className="mt-1 block text-xs text-slate-500">{summary}</span>
      </span>
      {onToggle && (<span className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.025] px-2.5 py-1 text-[0.68rem] text-slate-400"><span className="hidden sm:inline">{open ? i18nT("بستن") : i18nT("باز کردن")}</span><span aria-hidden>{open ? "▴" : "▾"}</span></span>)}
    </>);
    return (<section className="glass overflow-hidden">
      {onToggle ? (<button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 p-5 text-start transition hover:bg-white/[0.025] sm:p-6">
          {head}
        </button>) : (<div className="flex items-center gap-3 p-5 sm:p-6">{head}</div>)}
      {open && <div className="space-y-6 border-t border-white/[0.06] p-5 sm:p-6">{children}</div>}
    </section>);
}
export default function TunnelView({ initial }: {
    initial: Config;
}) {
    const router = useRouter();
    const { notify, confirm, toast } = useUI();
    const [cfg, setCfg] = useState<Config>(initial);
    const [prevInitial, setPrevInitial] = useState<Config>(initial);
    const [busy, setBusy] = useState<string | null>(null);
    const [cdnOpen, setCdnOpen] = useState(false);
    const iran = cfg.role === "iran";
    if (initial !== prevInitial) {
        setPrevInitial(initial);
        setCfg(initial);
    }
    useEffect(() => {
        void 0;
    }, []);
    const setProv = (c: Cdn, patch: Partial<Config["cdn"]["providers"][Cdn]>) => setCfg((s) => ({ ...s, cdn: { ...s.cdn, providers: { ...s.cdn.providers, [c]: { ...s.cdn.providers[c], ...patch } } } }));
    const setProto = (p: Proto, patch: Partial<Config["cdn"]["protocols"][Proto]>) => setCfg((s) => ({ ...s, cdn: { ...s.cdn, protocols: { ...s.cdn.protocols, [p]: { ...s.cdn.protocols[p], ...patch } } } }));
    async function run<T>(key: string, fn: () => Promise<T>) {
        setBusy(key);
        try {
            return await fn();
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function save(apply: boolean) {
        await run(apply ? "apply" : "save", async () => {
            const r = await saveTunnelAction(cfg, apply);
            notify(r, apply ? i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644 \u0634\u062F") : i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"));
            if (r.ok)
                router.refresh();
        });
    }
    async function switchRole(role: Config["role"]) {
        if (role === cfg.role)
            return;
        const ok = await confirm({
            title: role === "iran" ? i18nT("\u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u0627\u06CC\u0631\u0627\u0646 (\u0645\u0633\u062A\u0631)\u061F") : i18nT("\u062A\u0628\u062F\u06CC\u0644 \u0628\u0647 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C (\u0628\u0631\u06CC\u062C)\u061F"),
            body: role === "iran" ? i18nT("\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u067E\u0648\u0631\u062A\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F.") : i18nT("\u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0628\u0631\u06CC\u062C \u0645\u06CC\u200C\u0634\u0648\u062F."),
            okText: i18nT("\u062A\u063A\u06CC\u06CC\u0631 \u0646\u0642\u0634"),
        });
        if (!ok)
            return;
        await run("role", async () => {
            const r = await setRoleAction(role);
            if (!r.ok)
                return notify(r);
            setCfg((s) => ({ ...s, role }));
            router.refresh();
            toast("ok", i18nT("\u0646\u0642\u0634 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F"));
        });
    }
    async function clearProvider(c: Cdn) {
        const ok = await confirm({ title: i18nTV("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u27E60\u27E7\u061F", CDN_LABEL[c]), body: i18nT("\u062F\u0627\u0645\u0646\u0647\u060C Host \u0648 SNI \u067E\u0627\u06A9 \u0648 \u0627\u06CC\u0646 CDN \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F."), okText: i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC"), danger: true });
        if (ok)
            setProv(c, { enabled: false, domain: "", address: "", host: "", sni: "" });
    }
    async function disableTunnel() {
        const ok = await confirm({
            title: i18nT("\u062D\u0630\u0641 \u062A\u0627\u0646\u0644 CDN\u061F"),
            body: i18nT("\u0647\u0645\u0647 \u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627 \u062E\u0627\u0645\u0648\u0634 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F\u060C Xray \u0645\u062A\u0648\u0642\u0641 \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u062F\u0627\u0645\u0646\u0647\u200C\u0647\u0627 \u067E\u0627\u06A9 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F."),
            okText: i18nT("\u062D\u0630\u0641 \u062A\u0627\u0646\u0644"),
            danger: true,
        });
        if (!ok)
            return;
        await run("disable", async () => {
            const r = await disableCdnTunnelAction();
            notify(r, i18nT("\u062A\u0627\u0646\u0644 CDN \u062D\u0630\u0641 \u0634\u062F"));
            if (r.ok)
                router.refresh();
        });
    }
    const ports = PROTOS.filter((p) => cfg.cdn.protocols[p].enabled).map((p) => ({ p, port: cfg.cdn.protocols[p].port }));
    const dup = ports.filter((x, i) => ports.findIndex((y) => y.port === x.port) !== i).map((x) => x.port);
    const provCount = CDNS.filter((c) => cfg.cdn.providers[c].enabled).length;
    const protoCount = activeProtos(cfg).length;
    const hasProviderData = CDNS.some((c) => {
        const d = cfg.cdn.providers[c];
        return d.enabled || !!(d.domain || d.address || d.host || d.sni);
    });
    const roleSwitch = (<div className="seg-tabs" role="tablist">
      {(["iran", "kharej"] as const).map((r) => (<button key={r} role="tab" aria-selected={cfg.role === r} data-on={cfg.role === r} disabled={busy === "role"} onClick={() => switchRole(r)} className="seg-tab">
          {r === "iran" ? i18nT("\u0627\u06CC\u0631\u0627\u0646 \u00B7 \u0645\u0633\u062A\u0631") : i18nT("\u062E\u0627\u0631\u062C \u00B7 \u0628\u0631\u06CC\u062C")}
        </button>))}
    </div>);
    if (!iran) {
        return (<div>
        <PageHeader title={i18nT("\u062A\u0627\u0646\u0644\u200C\u0647\u0627")} subtitle={i18nT("\u0628\u0631\u06CC\u062C\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C\u061B \u0647\u0631 \u0628\u0631\u06CC\u062C \u0633\u0648\u0626\u06CC\u0686 CDN \u0648 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0645\u0633\u062A\u0642\u0644 \u062F\u0627\u0631\u062F.")} actions={roleSwitch}/>
        <Card title={i18nT("\u062A\u0627\u0646\u0644")} icon="globe" summary={i18nT("\u0627\u062A\u0635\u0627\u0644 \u0628\u0647 \u06CC\u06A9 \u06CC\u0627 \u0686\u0646\u062F \u067E\u0648\u0631\u062A\u0627\u0644")}>
          <BridgesPanel />
        </Card>
      </div>);
    }
    return (<div>
      <PageHeader title={i18nT("\u062A\u0627\u0646\u0644\u200C\u0647\u0627")} subtitle={i18nT("\u0645\u062F\u06CC\u0631\u06CC\u062A \u062A\u0627\u0646\u0644 CDN \u0648 \u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627.")} actions={roleSwitch}/>

      <div className="space-y-4">
        <Card title={i18nT("\u062A\u0627\u0646\u0644 CDN")} icon="globe" summary={protoCount ? i18nTV("\u27E60\u27E7 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0641\u0639\u0627\u0644 \u00B7 \u27E61\u27E7 CDN \u0641\u0639\u0627\u0644", protoCount, provCount) : i18nT("\u062A\u0627\u0646\u0644 CDN \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A")} open={cdnOpen} onToggle={() => setCdnOpen(!cdnOpen)}>
          {/* ── Protocols ── */}
          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
              <div className="font-semibold">{i18nT("\u067E\u0631\u0648\u062A\u06A9\u0644\u200C\u0647\u0627 \u0648 \u067E\u0648\u0631\u062A\u200C\u0647\u0627")}</div>
              {(protoCount > 0 || hasProviderData) && (<button className="btn btn-danger btn-sm" disabled={!!busy} onClick={disableTunnel}>
                  {busy === "disable" ? <Spinner size={14}/> : <Icon name="trash" size={15}/>}{" " + i18nT("\u062D\u0630\u0641 \u062A\u0627\u0646\u0644 CDN") + " "}</button>)}
            </div>
            <p className="mb-4 text-xs leading-6 text-slate-500">{" " + i18nT("\u0647\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0631\u0648\u06CC \u06CC\u06A9 \u067E\u0648\u0631\u062A \u062C\u062F\u0627 \u0627\u0632 \u0627\u06CC\u0646 \u0633\u0631\u0648\u0631 \u062A\u0627\u0646\u0644 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0647\u0631\u06A9\u062F\u0627\u0645 \u0631\u0627 \u062E\u0627\u0645\u0648\u0634 \u06A9\u0646\u06CC\u062F \u0627\u0632 \u0645\u062F\u0627\u0631 \u062E\u0627\u0631\u062C \u0645\u06CC\u200C\u0634\u0648\u062F.") + " "}</p>
            <div className="grid gap-4 lg:grid-cols-3">
              {PROTOS.map((p) => {
            const s = cfg.cdn.protocols[p];
            const isDup = s.enabled && dup.includes(s.port);
            return (<div key={p} className={`rounded-2xl border p-4 transition ${s.enabled ? "border-cyan-400/25 bg-cyan-400/[0.04]" : "border-white/10 bg-white/[0.02]"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-bold">{PROTO_NAME[p]}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{i18nT(PROTO_HINT[p])}</div>
                      </div>
                      <Switch checked={s.enabled} onChange={(v) => setProto(p, { enabled: v })} label={i18nTV("\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u27E60\u27E7", PROTO_NAME[p])}/>
                    </div>
                    <div className={`mt-4 space-y-3 ${s.enabled ? "" : "pointer-events-none opacity-40"}`}>
                      <Field label={i18nT("\u067E\u0648\u0631\u062A \u062A\u0627\u0646\u0644")}>
                        <input className={`field ltr ${isDup ? "!border-rose-400/70" : ""}`} dir="ltr" type="number" min={1} max={65535} step={1} value={s.port || ""} onChange={(e) => setProto(p, { port: Number(e.target.value.replace(/\D/g, "")) })}/>
                      </Field>
                      <div className="flex flex-wrap gap-1.5">
                        {CDN_PORTS.map((n) => (<button key={n} type="button" onClick={() => setProto(p, { port: n })} className={`rounded-lg border px-2 py-1 text-[0.72rem] ltr transition ${s.port === n ? "border-cyan-400/60 bg-cyan-400/15 text-cyan-100" : "border-white/10 text-slate-400 hover:border-white/25"}`}>{n}</button>))}
                      </div>
                      {isDup && <div className="text-xs text-rose-300">{i18nT("\u0627\u06CC\u0646 \u067E\u0648\u0631\u062A \u0628\u0627 \u067E\u0631\u0648\u062A\u06A9\u0644 \u062F\u06CC\u06AF\u0631\u06CC \u06CC\u06A9\u06CC \u0627\u0633\u062A.")}</div>}
                      <Field label={i18nT("\u0645\u0633\u06CC\u0631 (Path)")}>
                        <div className="flex gap-2">
                          <input className="field ltr" dir="ltr" value={s.path} onChange={(e) => setProto(p, { path: e.target.value })}/>
                          <button type="button" className="btn" onClick={() => setProto(p, { path: randomPath() })} title={i18nT("\u0645\u0633\u06CC\u0631 \u062A\u0635\u0627\u062F\u0641\u06CC")}><Icon name="dice" size={16}/></button>
                        </div>
                      </Field>
                    </div>
                  </div>);
        })}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3 text-xs text-slate-400">
              <Icon name="info" size={15} className="text-cyan-300"/>{" " + i18nT("\u067E\u0648\u0631\u062A\u200C\u0647\u0627\u06CC \u0628\u0627\u0632 \u0628\u0631\u0627\u06CC \u062A\u0627\u0646\u0644:") + " "}{ports.length ? ports.map((x) => <span key={x.p} className="ltr rounded-md bg-white/[0.06] px-2 py-0.5 text-slate-200" dir="ltr">{x.port}/tcp</span>) : <b className="text-amber-300">{i18nT("\u0647\u06CC\u0686\u200C\u06A9\u062F\u0627\u0645")}</b>}
            </div>
          </div>

          {/* ── CDN providers ── */}
          <div>
            <div className="mb-1 font-semibold">{i18nT("\u062F\u0627\u0645\u0646\u0647 \u0648 CDN")}</div>
            <p className="mb-4 text-xs leading-6 text-slate-500">{i18nT("\u062F\u0627\u0645\u0646\u0647 \u0628\u0627 \u067E\u0631\u0648\u06A9\u0633\u06CC \u0631\u0648\u0634\u0646 (\u0627\u0628\u0631 \u0646\u0627\u0631\u0646\u062C\u06CC) \u0628\u0647 IP \u0647\u0645\u06CC\u0646 \u0633\u0631\u0648\u0631 \u0627\u0634\u0627\u0631\u0647 \u06A9\u0646\u062F \u0648 SSL \u0631\u0648\u06CC Full \u0628\u0627\u0634\u062F.")}</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {CDNS.map((c) => {
            const d = cfg.cdn.providers[c];
            return (<div key={c} className={`rounded-2xl border p-4 ${d.enabled ? "border-cyan-400/25 bg-cyan-400/[0.03]" : "border-white/10 bg-white/[0.02]"}`}>
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className={`badge ${d.enabled ? "badge-ok" : "badge-mute"}`}>{d.enabled ? i18nT("\u0641\u0639\u0627\u0644") : i18nT("\u062E\u0627\u0645\u0648\u0634")}</span>
                        <span className="font-bold">{CDN_LABEL[c]}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" onClick={() => clearProvider(c)} title={i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC")}><Icon name="trash" size={16}/></button>
                        <Switch checked={d.enabled} onChange={(v) => setProv(c, { enabled: v })} label={i18nTV("\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u27E60\u27E7", CDN_LABEL[c])}/>
                      </div>
                    </div>
                    <div className={`grid gap-3 sm:grid-cols-3 ${d.enabled ? "" : "pointer-events-none opacity-40"}`}>
                      <Field label={i18nT("\u062F\u0627\u0645\u0646\u0647")}><input className="field ltr" dir="ltr" value={d.domain} onChange={(e) => setProv(c, { domain: e.target.value })} placeholder="tun.example.com"/></Field>
                      <Field label="Host"><input className="field ltr" dir="ltr" value={d.host} onChange={(e) => setProv(c, { host: e.target.value })} placeholder={i18nT("\u067E\u06CC\u0634\u200C\u0641\u0631\u0636: \u062F\u0627\u0645\u0646\u0647")}/></Field>
                      <Field label="SNI"><input className="field ltr" dir="ltr" value={d.sni} onChange={(e) => setProv(c, { sni: e.target.value })} placeholder={i18nT("\u067E\u06CC\u0634\u200C\u0641\u0631\u0636: \u062F\u0627\u0645\u0646\u0647")}/></Field>
                    </div>
                    <p className="mt-3 text-xs leading-6 text-slate-500">{" " + i18nT("\u0622\u06CC\u200C\u067E\u06CC \u062A\u0645\u06CC\u0632 (Address) \u0627\u0632 \u0633\u0645\u062A \u0628\u0631\u06CC\u062C \u0627\u0646\u062A\u062E\u0627\u0628 \u0645\u06CC\u200C\u0634\u0648\u062F\u061B \u062F\u0631 \u0635\u0641\u062D\u0647\u200C\u06CC \u00AB\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u06CC\u062C\u00BB \u0631\u0648\u06CC \u0633\u0631\u0648\u0631 \u062E\u0627\u0631\u062C\u060C \u0628\u0631\u0627\u06CC \u0647\u0631 CDN \u0648 \u0647\u0631 \u067E\u0631\u0648\u062A\u06A9\u0644 \u06CC\u06A9 \u0645\u0646\u0648\u06CC \u06A9\u0634\u0648\u06CC\u06CC \u0627\u0632 \u0622\u06CC\u200C\u067E\u06CC\u200C\u0647\u0627\u06CC \u0627\u0633\u06A9\u0646\u200C\u0634\u062F\u0647 \u0648\u062C\u0648\u062F \u062F\u0627\u0631\u062F.") + " "}</p>
                  </div>);
        })}
            </div>
          </div>

          {/* ── Advanced ── */}
          <div>
            <div className="mb-3 font-semibold">{i18nT("\u0627\u0645\u0646\u06CC\u062A \u0648 \u067E\u06CC\u0634\u0631\u0641\u062A\u0647")}</div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Fingerprint (uTLS)" hint={i18nT("\u0634\u0628\u06CC\u0647\u200C\u0633\u0627\u0632\u06CC \u0645\u0631\u0648\u0631\u06AF\u0631 \u062F\u0631 TLS \u0628\u0631\u06CC\u062C")}>
                <select className="field" value={cfg.cdn.fingerprint} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, fingerprint: e.target.value } })}>
                  {FINGERPRINTS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </Field>
              <Field label={i18nT("\u062D\u0627\u0644\u062A XHTTP")}>
                <select className="field" value={cfg.cdn.xhttpMode} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, xhttpMode: e.target.value } })}>
                  {XHTTP_MODES.map((f) => <option key={f}>{f}</option>)}
                </select>
              </Field>
              <Field label={i18nT("\u06AF\u0648\u0627\u0647\u06CC TLS \u0633\u0631\u0648\u0631")} hint={cfg.cdn.tls.mode === "self" ? i18nT("\u062E\u0648\u062F\u0627\u0645\u0636\u0627\u061B \u0628\u0631\u0627\u06CC CDN \u0628\u0627 SSL \u062D\u0627\u0644\u062A Full \u06A9\u0627\u0641\u06CC \u0627\u0633\u062A.") : undefined}>
                <select className="field" value={cfg.cdn.tls.mode} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, tls: { ...cfg.cdn.tls, mode: e.target.value as "self" | "custom" } } })}>
                  <option value="self">{i18nT("\u062E\u0648\u062F\u0627\u0645\u0636\u0627 (\u062E\u0648\u062F\u06A9\u0627\u0631)")}</option>
                  <option value="custom">{i18nT("\u06AF\u0648\u0627\u0647\u06CC \u062F\u0644\u062E\u0648\u0627\u0647")}</option>
                </select>
              </Field>
              {cfg.cdn.tls.mode === "custom" && (<>
                  <Field label={i18nT("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u06AF\u0648\u0627\u0647\u06CC")}><input className="field ltr" dir="ltr" value={cfg.cdn.tls.certPath} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, tls: { ...cfg.cdn.tls, certPath: e.target.value } } })} placeholder="/etc/ssl/fullchain.pem"/></Field>
                  <Field label={i18nT("\u0645\u0633\u06CC\u0631 \u0641\u0627\u06CC\u0644 \u06A9\u0644\u06CC\u062F")}><input className="field ltr" dir="ltr" value={cfg.cdn.tls.keyPath} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, tls: { ...cfg.cdn.tls, keyPath: e.target.value } } })} placeholder="/etc/ssl/privkey.pem"/></Field>
                </>)}
            </div>
          </div>

          <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0a1020]/90 p-3 backdrop-blur-xl">
            <span className="px-2 text-xs text-slate-400">{i18nT("\u062A\u063A\u06CC\u06CC\u0631\u0627\u062A \u062A\u0627 \u00AB\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644\u00BB \u0631\u0648\u06CC \u062A\u0627\u0646\u0644 \u0627\u062B\u0631 \u0646\u0645\u06CC\u200C\u06AF\u0630\u0627\u0631\u062F.")}</span>
            <div className="flex gap-2">
              <button className="btn" disabled={!!busy} onClick={() => save(false)}>{busy === "save" && <Spinner />}{" " + i18nT("\u0641\u0642\u0637 \u0630\u062E\u06CC\u0631\u0647")}</button>
              <button className="btn btn-primary" disabled={!!busy} onClick={() => save(true)}>{busy === "apply" ? <Spinner /> : <Icon name="bolt" size={16}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0648 \u0627\u0639\u0645\u0627\u0644")}</button>
            </div>
          </div>
        </Card>

        <Card title={i18nT("\u0628\u0631\u06CC\u062C\u200C\u0647\u0627 \u0648 \u0645\u0627\u0646\u06CC\u062A\u0648\u0631")} icon="link" summary={i18nT("\u0648\u0636\u0639\u06CC\u062A CDN \u0648 \u067E\u0631\u0648\u062A\u06A9\u0644 \u0647\u0631 \u0628\u0631\u06CC\u062C\u061B \u0633\u0648\u0626\u06CC\u0686 \u0648 \u06A9\u0646\u062A\u0631\u0644 \u0641\u0642\u0637 \u0627\u0632 \u0647\u0645\u06CC\u0646 \u067E\u0648\u0631\u062A\u0627\u0644")}>
          <BridgesPanel />
        </Card>
      </div>
    </div>);
}
