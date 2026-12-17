"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  clearCleanIpsAction,
  deleteCleanIpAction,
  getCleanIpsAction,
  getScanProgressAction,
  startScanAction,
  type ScanProgressView,
} from "@/app/clean-ips-actions";
import { Empty, Icon, PageHeader, Spinner, useUI } from "@/components/ui";
import { CDNS, CDN_LABEL, PROTOS, PROTO_LABEL, type Cdn, type Proto } from "@/lib/types";

const COUNT_OPTS = [20, 50, 100, 200];

interface Item {
  ip: string;
  latencyMs: number | null;
  code: number | null;
  okAt: number;
}

export default function CleanIpsView() {
  const { toast, confirm } = useUI();
  const [role, setRole] = useState<"iran" | "kharej" | null>(null);
  const [bridges, setBridges] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [bridgeId, setBridgeId] = useState("");
  const [cdn, setCdn] = useState<Cdn>("cloudflare");
  const [proto, setProto] = useState<Proto>("ws");
  const [count, setCount] = useState<number>(50);
  const [jobId, setJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ScanProgressView | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const busy = !!progress?.running;

  const load = useCallback(
    async (keepBridge = false) => {
      const r = await getCleanIpsAction(cdn, proto);
      if (!r.ok || !r.data) {
        toast("error", r.error ?? "بارگذاری ناموفق بود.");
        return;
      }
      setRole(r.data.role);
      setBridges(r.data.bridges);
      setItems(r.data.items);
      setLoaded(true);
      if (r.data.bridges.length && (!keepBridge || !bridgeId)) {
        setBridgeId((prev) => (r.data!.bridges.some((b) => b.id === prev) ? prev : r.data!.bridges[0].id));
      }
    },
    [cdn, proto, bridgeId, toast],
  );

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cdn, proto]);

  useEffect(() => {
    if (!jobId) return;
    const tick = async () => {
      const r = await getScanProgressAction(jobId);
      if (!r.ok || !r.data) return;
      setProgress(r.data);
      if (r.data.done) {
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
        setJobId(null);
        if (r.data.error) toast("error", r.data.error);
        else toast("ok", `اسکن تمام شد؛ ${r.data.passed} آی‌پی تمیز پیدا و ثبت شد.`);
        await load(true);
      }
    };
    void tick();
    pollRef.current = setInterval(tick, 1500);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  async function start() {
    if (!bridgeId) {
      toast("error", "بریج را انتخاب کنید.");
      return;
    }
    const r = await startScanAction(bridgeId, cdn, proto, count);
    if (!r.ok || !r.jobId) {
      toast("error", r.error ?? "شروع اسکن ناموفق بود.");
      return;
    }
    setProgress(null);
    setJobId(r.jobId);
  }

  async function removeItem(ip: string) {
    const r = await deleteCleanIpAction(ip, cdn, proto);
    if (r.ok) {
      toast("ok", "IP حذف شد.", 2000);
      await load(true);
    } else {
      toast("error", "حذف ناموفق بود.");
    }
  }

  async function clearAll() {
    const ok = await confirm({
      title: "حذف همه‌ی آی‌پی‌های تمیز؟",
      body: `همه‌ی آی‌پی‌های ذخیره‌شده برای ${CDN_LABEL[cdn]} · ${PROTO_LABEL[proto]} حذف می‌شوند.`,
      okText: "حذف",
      danger: true,
    });
    if (!ok) return;
    const r = await clearCleanIpsAction(cdn, proto);
    if (r.ok) {
      toast("ok", "پاک شد.");
      await load(true);
    } else toast("error", "پاک‌سازی ناموفق بود.");
  }

  if (!loaded) return <div className="skeleton h-40" />;

  if (role !== "kharej") {
    return (
      <div>
        <PageHeader title="آی‌پی تمیز کلودفلر" />
        <Empty
          icon="shield"
          title="این بخش فقط روی سرور خارج (بریج) است"
          body="اسکنر باید از سمت بریج اجرا شود تا آی‌پی‌ها از همان نقطه‌ی خروجی تست شوند."
        />
      </div>
    );
  }

  if (!bridges.length) {
    return (
      <div>
        <PageHeader title="آی‌پی تمیز کلودفلر" />
        <Empty
          icon="shield"
          title="هیچ بریجی روی این سرور پیدا نشد"
          body="ابتدا از صفحه‌ی «اتصال بریج» یک Bundle وارد کنید."
        />
      </div>
    );
  }

  const percent = progress ? Math.min(100, Math.round((progress.tested / Math.max(1, progress.count)) * 100)) : 0;

  return (
    <div>
      <PageHeader
        title="آی‌پی تمیز کلودفلر"
        subtitle="از بازه‌های رسمی IP کلودفلر و آروان نمونه‌گیری می‌شود و هر آی‌پی با تست واقعی از روی همین سرور بریج بررسی می‌شود؛ فقط آی‌پی‌های واقعاً سالم ثبت می‌شوند."
      />

      <div className="space-y-4">
        <section className="glass p-4 sm:p-5">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto]">
            <Field label="بریج">
              <select
                className="field h-10 w-full"
                value={bridgeId}
                onChange={(e) => setBridgeId(e.target.value)}
                disabled={busy}
              >
                {bridges.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="CDN">
              <select
                className="field h-10 w-full"
                value={cdn}
                onChange={(e) => setCdn(e.target.value as Cdn)}
                disabled={busy}
              >
                {CDNS.map((c) => (
                  <option key={c} value={c}>
                    {CDN_LABEL[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="پروتکل">
              <select
                className="field h-10 w-full"
                value={proto}
                onChange={(e) => setProto(e.target.value as Proto)}
                disabled={busy}
              >
                {PROTOS.map((p) => (
                  <option key={p} value={p}>
                    {PROTO_LABEL[p]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="تعداد آی‌پی">
              <select
                className="field h-10 w-full"
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                disabled={busy}
              >
                {COUNT_OPTS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <div>
              <button className="btn btn-primary h-10 w-full" disabled={busy || !bridgeId} onClick={start}>
                {busy ? <Spinner size={14} /> : <Icon name="shield" size={14} />}
                {busy ? "در حال اسکن..." : "شروع اسکن"}
              </button>
            </div>
          </div>

          {progress && (
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between text-xs text-slate-400">
                <span>
                  تست {progress.tested} / {progress.count}
                </span>
                <span className={progress.passed > 0 ? "text-emerald-300" : "text-slate-500"}>
                  {progress.passed} آی‌پی تمیز پیدا شد
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-cyan-400 to-indigo-400 transition-all duration-300"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </div>
          )}
        </section>

        <section className="glass p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold"> تعداد آی‌پی تمیز ذخیره‌ شده  :  {items.length} عدد </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500">
                {CDN_LABEL[cdn]} · {PROTO_LABEL[proto]}
              </span>
              {items.length > 0 && (
                <button className="btn btn-sm btn-danger" onClick={clearAll} disabled={busy}>
                  <Icon name="trash" size={13} /> حذف همه
                </button>
              )}
            </div>
          </div>

          {items.length === 0 ? (
            <p className="text-sm text-slate-500">هنوز آی‌پی تمیزی برای این ترکیب ثبت نشده است.</p>
          ) : (
            <div className="overflow-x-auto" dir="rtl">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-500">
                    <th className="p-2 text-center font-medium">IP</th>
                    <th className="p-2 text-center font-medium">Real Delay</th>
                    <th className="p-2 text-center font-medium">کد</th>
                    <th className="p-2 text-center font-medium">زمان تست</th>
                    <th className="w-12 p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={it.ip} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                      <td className="p-2 text-center whitespace-nowrap font-mono text-xs">
                        <span dir="ltr">{it.ip}</span>
                      </td>
                      <td className="p-2 text-center whitespace-nowrap text-xs">
                        {it.latencyMs != null ? (
                          <span
                            dir="ltr"
                            className={
                              it.latencyMs < 300
                                ? "text-emerald-300"
                                : it.latencyMs < 800
                                  ? "text-amber-300"
                                  : "text-rose-300"
                            }
                          >
                            {it.latencyMs} ms
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="p-2 text-center whitespace-nowrap font-mono text-xs text-slate-400">
                        <span dir="ltr">{it.code ?? "—"}</span>
                      </td>
                      <td className="p-2 text-center whitespace-nowrap text-xs text-slate-400">
                        <span>{new Date(it.okAt).toLocaleString("fa-IR")}</span>
                      </td>
                      <td className="p-2 text-center">
                        <button
                          className="btn btn-ghost btn-sm text-slate-500 hover:text-rose-300"
                          title="حذف"
                          onClick={() => removeItem(it.ip)}
                          disabled={busy}
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[0.72rem] font-medium text-slate-400">{label}</span>
      {children}
    </label>
  );
}
