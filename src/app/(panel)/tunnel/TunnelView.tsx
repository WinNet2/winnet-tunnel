"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { disableCdnTunnelAction, saveTunnelAction, setRoleAction } from "@/app/actions";
import { Field, Icon, PageHeader, Spinner, Switch, useUI } from "@/components/ui";
import {
  CDNS,
  CDN_LABEL,
  CDN_PORTS,
  FINGERPRINTS,
  PROTOS,
  XHTTP_MODES,
  defaultConfig,
  randomPath,
  type Cdn,
  type Config,
  type Proto,
} from "@/lib/types";
import { activeProtos } from "@/lib/xray";
import { useEffect } from "react";
import BridgesPanel from "./BridgesPanel";

const PROTO_NAME: Record<Proto, string> = { ws: "WebSocket", httpupgrade: "HTTPUpgrade", xhttp: "XHTTP" };
const PROTO_HINT: Record<Proto, string> = {
  ws: "پایدارترین و سازگارترین گزینه با CDN",
  httpupgrade: "سبک‌تر از WebSocket؛ هدرهای کمتر",
  xhttp: "جدیدترین ترنسپورت؛ مناسب شبکه‌های سخت‌گیر",
};

function Card({
  title,
  icon,
  summary,
  children,
  open = true,
  onToggle,
}: {
  title: string;
  icon: string;
  summary: string;
  children: ReactNode;
  open?: boolean;
  onToggle?: () => void;
}) {
  const head = (
    <>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300">
        <Icon name={icon} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-bold">{title}</span>
        <span className="mt-1 block text-xs text-slate-500">{summary}</span>
      </span>
      {onToggle && <span className="shrink-0 text-slate-400">{open ? "▴" : "▾"}</span>}
    </>
  );
  return (
    <section className="glass overflow-hidden">
      {onToggle ? (
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-5 text-right sm:p-6">
          {head}
        </button>
      ) : (
        <div className="flex items-center gap-3 p-5 sm:p-6">{head}</div>
      )}
      {open && <div className="space-y-6 border-t border-white/[0.06] p-5 sm:p-6">{children}</div>}
    </section>
  );
}

export default function TunnelView({ initial }: { initial: Config }) {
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

  const setProv = (c: Cdn, patch: Partial<Config["cdn"]["providers"][Cdn]>) =>
    setCfg((s) => ({ ...s, cdn: { ...s.cdn, providers: { ...s.cdn.providers, [c]: { ...s.cdn.providers[c], ...patch } } } }));
  const setProto = (p: Proto, patch: Partial<Config["cdn"]["protocols"][Proto]>) =>
    setCfg((s) => ({ ...s, cdn: { ...s.cdn, protocols: { ...s.cdn.protocols, [p]: { ...s.cdn.protocols[p], ...patch } } } }));

  async function run<T>(key: string, fn: () => Promise<T>) {
    setBusy(key);
    try {
      return await fn();
    } catch {
      toast("error", "ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(null);
    }
  }

  async function save(apply: boolean) {
    await run(apply ? "apply" : "save", async () => {
      const r = await saveTunnelAction(cfg, apply);
      notify(r, apply ? "ذخیره و اعمال شد" : "ذخیره شد");
      if (r.ok) router.refresh();
    });
  }

  async function switchRole(role: Config["role"]) {
    if (role === cfg.role) return;
    const ok = await confirm({
      title: role === "iran" ? "تبدیل به سرور ایران (مستر)؟" : "تبدیل به سرور خارج (بریج)؟",
      body: role === "iran" ? "این سرور پورتال می‌شود." : "این سرور بریج می‌شود.",
      okText: "تغییر نقش",
    });
    if (!ok) return;
    await run("role", async () => {
      const r = await setRoleAction(role);
      if (!r.ok) return notify(r);
      setCfg((s) => ({ ...s, role }));
      router.refresh();
      toast("ok", "نقش تغییر کرد");
    });
  }

  async function clearProvider(c: Cdn) {
    const ok = await confirm({ title: `پاک‌سازی ${CDN_LABEL[c]}؟`, body: "دامنه، Host و SNI پاک و این CDN غیرفعال می‌شود.", okText: "پاک‌سازی", danger: true });
    if (ok) setProv(c, { enabled: false, domain: "", address: "", host: "", sni: "" });
  }

  async function disableTunnel() {
    const ok = await confirm({
      title: "حذف تانل CDN؟",
      body: "همه پروتکل‌ها خاموش می‌شوند، Xray متوقف می‌شود و دامنه‌ها پاک می‌شوند.",
      okText: "حذف تانل",
      danger: true,
    });
    if (!ok) return;
    await run("disable", async () => {
      const r = await disableCdnTunnelAction();
      notify(r, "تانل CDN حذف شد");
      if (r.ok) router.refresh();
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

  const roleSwitch = (
    <div className="glass-flat inline-flex p-1 text-sm" role="tablist">
      {(["iran", "kharej"] as const).map((r) => (
        <button
          key={r}
          role="tab"
          aria-selected={cfg.role === r}
          disabled={busy === "role"}
          onClick={() => switchRole(r)}
          className={`rounded-[10px] px-4 py-1.5 transition ${cfg.role === r ? "bg-gradient-to-l from-cyan-400/25 to-indigo-400/25 font-bold text-white" : "text-slate-400 hover:text-slate-200"}`}
        >
          {r === "iran" ? "ایران · مستر" : "خارج · بریج"}
        </button>
      ))}
    </div>
  );

  if (!iran) {
    return (
      <div>
        <PageHeader title="تانل‌ها" subtitle="بریج‌های این سرور خارج؛ هر بریج سوئیچ CDN و پروتکل مستقل دارد." actions={roleSwitch} />
        <Card title="تانل" icon="globe" summary="اتصال به یک یا چند پورتال">
          <BridgesPanel />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="تانل‌ها" subtitle="مدیریت تانل CDN و پروتکل‌ها." actions={roleSwitch} />

      <div className="space-y-4">
        <Card
          title="تانل CDN"
          icon="globe"
          summary={protoCount ? `${protoCount} پروتکل فعال · ${provCount} CDN فعال` : "تانل CDN غیرفعال است"}
          open={cdnOpen}
          onToggle={() => setCdnOpen(!cdnOpen)}
        >
          {/* ── Protocols ── */}
          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
              <div className="font-semibold">پروتکل‌ها و پورت‌ها</div>
              {(protoCount > 0 || hasProviderData) && (
                <button className="btn btn-danger btn-sm" disabled={!!busy} onClick={disableTunnel}>
                  {busy === "disable" ? <Spinner size={14} /> : <Icon name="trash" size={15} />} حذف تانل CDN
                </button>
              )}
            </div>
            <p className="mb-4 text-xs leading-6 text-slate-500">
              هر پروتکل روی یک پورت جدا از این سرور تانل می‌شود. هرکدام را خاموش کنید از مدار خارج می‌شود.
            </p>
            <div className="grid gap-4 lg:grid-cols-3">
              {PROTOS.map((p) => {
                const s = cfg.cdn.protocols[p];
                const isDup = s.enabled && dup.includes(s.port);
                return (
                  <div key={p} className={`rounded-2xl border p-4 transition ${s.enabled ? "border-cyan-400/25 bg-cyan-400/[0.04]" : "border-white/10 bg-white/[0.02]"}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-bold">{PROTO_NAME[p]}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{PROTO_HINT[p]}</div>
                      </div>
                      <Switch checked={s.enabled} onChange={(v) => setProto(p, { enabled: v })} label={`فعال‌سازی ${PROTO_NAME[p]}`} />
                    </div>
                    <div className={`mt-4 space-y-3 ${s.enabled ? "" : "pointer-events-none opacity-40"}`}>
                      <Field label="پورت تانل">
                        <input className={`field ltr ${isDup ? "!border-rose-400/70" : ""}`} dir="ltr" inputMode="numeric" value={s.port || ""} onChange={(e) => setProto(p, { port: Number(e.target.value.replace(/\D/g, "")) })} />
                      </Field>
                      <div className="flex flex-wrap gap-1.5">
                        {CDN_PORTS.map((n) => (
                          <button key={n} type="button" onClick={() => setProto(p, { port: n })} className={`rounded-lg border px-2 py-1 text-[0.72rem] ltr transition ${s.port === n ? "border-cyan-400/60 bg-cyan-400/15 text-cyan-100" : "border-white/10 text-slate-400 hover:border-white/25"}`}>{n}</button>
                        ))}
                      </div>
                      {isDup && <div className="text-xs text-rose-300">این پورت با پروتکل دیگری یکی است.</div>}
                      <Field label="مسیر (Path)">
                        <div className="flex gap-2">
                          <input className="field ltr" dir="ltr" value={s.path} onChange={(e) => setProto(p, { path: e.target.value })} />
                          <button type="button" className="btn" onClick={() => setProto(p, { path: randomPath() })} title="مسیر تصادفی"><Icon name="dice" size={16} /></button>
                        </div>
                      </Field>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-4 py-3 text-xs text-slate-400">
              <Icon name="info" size={15} className="text-cyan-300" />
              پورت‌های باز برای تانل:
              {ports.length ? ports.map((x) => <span key={x.p} className="ltr rounded-md bg-white/[0.06] px-2 py-0.5 text-slate-200" dir="ltr">{x.port}/tcp</span>) : <b className="text-amber-300">هیچ‌کدام</b>}
            </div>
          </div>

          {/* ── CDN providers ── */}
          <div>
            <div className="mb-1 font-semibold">دامنه و CDN</div>
            <p className="mb-4 text-xs leading-6 text-slate-500">دامنه با پروکسی روشن (ابر نارنجی) به IP همین سرور اشاره کند و SSL روی Full باشد.</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {CDNS.map((c) => {
                const d = cfg.cdn.providers[c];
                return (
                  <div key={c} className={`rounded-2xl border p-4 ${d.enabled ? "border-cyan-400/25 bg-cyan-400/[0.03]" : "border-white/10 bg-white/[0.02]"}`}>
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className={`badge ${d.enabled ? "badge-ok" : "badge-mute"}`}>{d.enabled ? "فعال" : "خاموش"}</span>
                        <span className="font-bold">{CDN_LABEL[c]}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300" onClick={() => clearProvider(c)} title="پاک‌سازی"><Icon name="trash" size={16} /></button>
                        <Switch checked={d.enabled} onChange={(v) => setProv(c, { enabled: v })} label={`فعال‌سازی ${CDN_LABEL[c]}`} />
                      </div>
                    </div>
                    <div className={`grid gap-3 sm:grid-cols-3 ${d.enabled ? "" : "pointer-events-none opacity-40"}`}>
                      <Field label="دامنه"><input className="field ltr" dir="ltr" value={d.domain} onChange={(e) => setProv(c, { domain: e.target.value })} placeholder="tun.example.com" /></Field>
                      <Field label="Host"><input className="field ltr" dir="ltr" value={d.host} onChange={(e) => setProv(c, { host: e.target.value })} placeholder="پیش‌فرض: دامنه" /></Field>
                      <Field label="SNI"><input className="field ltr" dir="ltr" value={d.sni} onChange={(e) => setProv(c, { sni: e.target.value })} placeholder="پیش‌فرض: دامنه" /></Field>
                    </div>
                    <p className="mt-3 text-xs leading-6 text-slate-500">
                      آی‌پی تمیز (Address) از سمت بریج انتخاب می‌شود؛ در صفحه‌ی «اتصال بریج» روی سرور خارج، برای هر CDN و هر پروتکل یک منوی کشویی از آی‌پی‌های اسکن‌شده وجود دارد.
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── Advanced ── */}
          <div>
            <div className="mb-3 font-semibold">امنیت و پیشرفته</div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Fingerprint (uTLS)" hint="شبیه‌سازی مرورگر در TLS بریج">
                <select className="field" value={cfg.cdn.fingerprint} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, fingerprint: e.target.value } })}>
                  {FINGERPRINTS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </Field>
              <Field label="حالت XHTTP">
                <select className="field" value={cfg.cdn.xhttpMode} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, xhttpMode: e.target.value } })}>
                  {XHTTP_MODES.map((f) => <option key={f}>{f}</option>)}
                </select>
              </Field>
              <Field label="گواهی TLS سرور" hint={cfg.cdn.tls.mode === "self" ? "خودامضا؛ برای CDN با SSL حالت Full کافی است." : undefined}>
                <select className="field" value={cfg.cdn.tls.mode} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, tls: { ...cfg.cdn.tls, mode: e.target.value as "self" | "custom" } } })}>
                  <option value="self">خودامضا (خودکار)</option>
                  <option value="custom">گواهی دلخواه</option>
                </select>
              </Field>
              {cfg.cdn.tls.mode === "custom" && (
                <>
                  <Field label="مسیر فایل گواهی"><input className="field ltr" dir="ltr" value={cfg.cdn.tls.certPath} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, tls: { ...cfg.cdn.tls, certPath: e.target.value } } })} placeholder="/etc/ssl/fullchain.pem" /></Field>
                  <Field label="مسیر فایل کلید"><input className="field ltr" dir="ltr" value={cfg.cdn.tls.keyPath} onChange={(e) => setCfg({ ...cfg, cdn: { ...cfg.cdn, tls: { ...cfg.cdn.tls, keyPath: e.target.value } } })} placeholder="/etc/ssl/privkey.pem" /></Field>
                </>
              )}
            </div>
          </div>

          <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0a1020]/90 p-3 backdrop-blur-xl">
            <span className="px-2 text-xs text-slate-400">تغییرات تا «ذخیره و اعمال» روی تانل اثر نمی‌گذارد.</span>
            <div className="flex gap-2">
              <button className="btn" disabled={!!busy} onClick={() => save(false)}>{busy === "save" && <Spinner />} فقط ذخیره</button>
              <button className="btn btn-primary" disabled={!!busy} onClick={() => save(true)}>{busy === "apply" ? <Spinner /> : <Icon name="bolt" size={16} />} ذخیره و اعمال</button>
            </div>
          </div>
        </Card>

        <Card title="بریج‌ها و مانیتور" icon="link" summary="وضعیت CDN و پروتکل هر بریج؛ سوئیچ و کنترل فقط از همین پورتال">
          <BridgesPanel />
        </Card>
      </div>
    </div>
  );
}
