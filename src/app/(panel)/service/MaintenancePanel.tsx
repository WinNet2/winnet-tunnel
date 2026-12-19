"use client";
import { i18nT, i18nTV } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { useCallback, useEffect, useRef, useState } from "react";
import { deleteBackupAction, getMaintenanceAction, getRestoreJobAction, runBackupAction, runCleanupAction, saveBackupAction, saveRetentionAction, saveNotifAction, saveNotifPolicyAction, saveTelegramAction, startRestoreAction, testNotifCategoryAction, testTelegramAction, } from "@/app/maintenance-actions";
import type { RestoreJob } from "@/lib/backup";
import { Field, Icon, Spinner, Switch, fmtBytes, timeAgo, useUI } from "@/components/ui";
import { EVERY, EVERY_LABEL, WEEKDAYS, type BackupCfg, type Every, type MaintData, type RetentionCfg, } from "@/lib/maintenance-types";
import { NOTIF_HINT, NOTIF_KEYS, NOTIF_LABEL, NOTIF_SAMPLE, type NotifKey, type NotifPolicy, type NotifPrefs } from "@/lib/notif-types";
const input = "w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none transition focus:border-cyan-400/50";
const HOURS = Array.from({ length: 24 }, (_, i) => i);
interface TgForm {
    enabled: boolean;
    token: string;
    chatId: string;
    proxy: string;
}
type Sched = {
    every: Every;
    hour: number;
    weekday: number;
    keepDays?: number;
};
function Card({ title, icon, children, footer }: {
    title: string;
    icon: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
}) {
    return (<div className="glass flex flex-col p-5">
      <div className="mb-4 flex items-center gap-2 font-bold">
        <Icon name={icon} size={18} className="text-cyan-300"/> {title}
      </div>
      <div className="grid flex-1 gap-4">{children}</div>
      {footer && <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] pt-4">{footer}</div>}
    </div>);
}
function Row({ label, children }: {
    label: string;
    children: React.ReactNode;
}) {
    return (<div className="flex items-center justify-between gap-3">
      <span className="text-sm text-slate-300">{label}</span>
      {children}
    </div>);
}
function ScheduleFields({ v, set, keepDays }: {
    v: Sched;
    set: (p: Partial<Sched>) => void;
    keepDays?: boolean;
}) {
    return (<div className="grid gap-3 sm:grid-cols-2">
      <Field label={i18nT("\u062A\u0646\u0627\u0648\u0628")}>
        <select className={input} value={v.every} onChange={(e) => set({ every: e.target.value as Every })}>
          {EVERY.map((e) => (<option key={e} value={e}>{i18nT(EVERY_LABEL[e])}</option>))}
        </select>
      </Field>
      {v.every !== "hourly" && (<Field label={i18nT("\u0633\u0627\u0639\u062A \u0627\u062C\u0631\u0627 (\u0628\u0647 \u0645\u0646\u0637\u0642\u0647\u200C\u06CC \u0632\u0645\u0627\u0646\u06CC \u0628\u0627\u0644\u0627)")}>
          <select className={input} value={v.hour} onChange={(e) => set({ hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, i) => (<option key={i} value={i}>{String(i).padStart(2, "0")}:00</option>))}
          </select>
        </Field>)}
      {v.every === "weekly" && (<Field label={i18nT("\u0631\u0648\u0632 \u0647\u0641\u062A\u0647")}>
          <select className={input} value={v.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>
            {WEEKDAYS.map((w, i) => (<option key={i} value={i}>{i18nT(w)}</option>))}
          </select>
        </Field>)}
      {keepDays && (<Field label={i18nT("\u0646\u06AF\u0647\u200C\u062F\u0627\u0631\u06CC \u0644\u0627\u06AF (\u0631\u0648\u0632 \u0627\u062E\u06CC\u0631)")}>
          <select className={input} value={v.keepDays ?? 7} onChange={(e) => set({ keepDays: Number(e.target.value) })}>
            {[1, 3, 7, 14, 30, 60, 90].map((n) => (<option key={n} value={n}>{n}{" " + i18nT("\u0631\u0648\u0632")}</option>))}
          </select>
        </Field>)}
    </div>);
}
export default function MaintenancePanel() {
    const { notify, toast, confirm } = useUI();
    const [d, setD] = useState<MaintData | null>(null);
    const [tg, setTg] = useState<TgForm | null>(null);
    const [bk, setBk] = useState<BackupCfg | null>(null);
    const [rt, setRt] = useState<RetentionCfg | null>(null);
    const [notif, setNotif] = useState<NotifPrefs | null>(null);
    const [notifPolicy, setNotifPolicy] = useState<NotifPolicy | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [restoreJob, setRestoreJob] = useState<RestoreJob | null>(null);
    const [uploadPct, setUploadPct] = useState<number | null>(null);
    const fileRef = useRef<HTMLInputElement | null>(null);
    const load = useCallback(async () => {
        const r = await getMaintenanceAction();
        if (!r.ok || !r.data) {
            toast("error", r.error || i18nT("\u062F\u0631\u06CC\u0627\u0641\u062A \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
            return;
        }
        setD(r.data);
        setTg({ enabled: r.data.tg.enabled, token: "", chatId: r.data.tg.chatId, proxy: r.data.tg.proxy });
        setBk(r.data.backup);
        setRt(r.data.retention);
        setNotif(r.data.notif);
        setNotifPolicy(r.data.notifPolicy);
        const rj = await getRestoreJobAction();
        if (rj.ok && rj.data !== undefined)
            setRestoreJob(rj.data);
    }, [toast]);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);
    async function run(key: string, fn: () => Promise<{
        ok: boolean;
        error?: string;
    }>, okText: string) {
        setBusy(key);
        try {
            const r = await fn();
            notify({ ok: r.ok, error: r.error }, okText);
            await load();
        }
        catch {
            toast("error", i18nT("\u062E\u0637\u0627\u06CC \u063A\u06CC\u0631\u0645\u0646\u062A\u0638\u0631\u0647"));
        }
        finally {
            setBusy(null);
        }
    }
    async function testNotif(k: NotifKey) {
        const sample = `${i18nT("نمونه‌ی اعلان پنل:")} ${i18nT(NOTIF_SAMPLE[k])}`;
        toast("info", sample, 8000);
        if (k === "info" || busy)
            return;
        setBusy(`nt:${k}`);
        try {
            const r = await testNotifCategoryAction(k);
            if (r.ok)
                toast("ok", `${i18nT("پیام آزمایشی این دسته به تلگرام ارسال شد.")}\n${sample}`, 10000);
            else
                toast("error", `${runtimeT(r.error ?? i18nT("ارسال پیام آزمایشی ناموفق بود."))}\n${sample}`, 10000);
        }
        catch {
            toast("error", i18nT("ارتباط با سرور برقرار نشد."));
        }
        finally {
            setBusy(null);
        }
    }
    useEffect(() => {
        if (restoreJob?.status !== "running")
            return;
        let stop = false;
        const tick = async () => {
            const r = await getRestoreJobAction();
            if (stop || !r.ok)
                return;
            setRestoreJob(r.data ?? null);
            if (r.data?.status === "done") {
                toast("ok", i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F"));
                setTimeout(() => window.location.reload(), 900);
            }
            else if (r.data?.status === "error") {
                toast("error", r.data.error ?? i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F"));
            }
        };
        const t = setInterval(() => void tick(), 1000);
        return () => { stop = true; clearInterval(t); };
    }, [restoreJob?.status, toast]);
    async function beginRestore(name: string, source: "server" | "upload" = "server") {
        setBusy("restore");
        try {
            const r = await startRestoreAction(name, source);
            if (!r.ok) {
                toast("error", r.error ?? i18nT("\u0634\u0631\u0648\u0639 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F"));
                return;
            }
            const j = await getRestoreJobAction();
            if (j.ok)
                setRestoreJob(j.data ?? null);
        }
        catch {
            toast("error", i18nT("\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F."));
        }
        finally {
            setBusy(null);
        }
    }
    async function restoreFromServer(name: string) {
        const ok = await confirm({
            title: i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0627\u0632 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E\u061F"),
            body: i18nTV("\u0647\u0645\u0647\u200C\u06CC \u062F\u0627\u062F\u0647\u200C\u0647\u0627\u06CC \u0641\u0639\u0644\u06CC \u0628\u0627 \u0645\u062D\u062A\u0648\u0627\u06CC \u27E60\u27E7 \u062C\u0627\u06CC\u06AF\u0632\u06CC\u0646 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u0642\u0628\u0644 \u0627\u0632 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u06CC\u06A9 \u0628\u06A9\u0627\u067E \u0627\u06CC\u0645\u0646\u06CC \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F. \u0645\u0645\u06A9\u0646 \u0627\u0633\u062A \u0644\u0627\u0632\u0645 \u0628\u0627\u0634\u062F \u062F\u0648\u0628\u0627\u0631\u0647 \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.", name),
            okText: i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC"),
            danger: true,
        });
        if (ok)
            await beginRestore(name, "server");
    }
    async function uploadFile(file: File) {
        if (!/\.(sql\.gz|gz)$/i.test(file.name))
            return toast("error", i18nT("\u0641\u0627\u06CC\u0644 \u0628\u0627\u06CC\u062F .sql.gz \u0628\u0627\u0634\u062F."));
        if (file.size > 200 * 1024 * 1024)
            return toast("error", i18nT("\u062D\u062C\u0645 \u0641\u0627\u06CC\u0644 \u0628\u06CC\u0634\u062A\u0631 \u0627\u0632 \u06F2\u06F0\u06F0 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0627\u0633\u062A."));
        const ok = await confirm({
            title: i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0648 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E\u061F"),
            body: i18nTV("\u0641\u0627\u06CC\u0644 \u00AB\u27E60\u27E7\u00BB \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F \u0648 \u0633\u067E\u0633 \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633 \u0627\u0632 \u0622\u0646 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0645\u06CC\u200C\u0634\u0648\u062F. \u0642\u0628\u0644 \u0627\u0632 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0628\u06A9\u0627\u067E \u0627\u06CC\u0645\u0646\u06CC \u0633\u0627\u062E\u062A\u0647 \u0645\u06CC\u200C\u0634\u0648\u062F.", file.name),
            okText: i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0648 \u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC"),
            danger: true,
        });
        if (!ok)
            return;
        setUploadPct(0);
        await new Promise<void>((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", "/api/backup-upload");
            xhr.upload.onprogress = (e2) => {
                if (e2.lengthComputable)
                    setUploadPct(Math.min(100, Math.round((e2.loaded / e2.total) * 100)));
            };
            xhr.onload = async () => {
                try {
                    const j = JSON.parse(xhr.responseText) as {
                        ok: boolean;
                        name?: string;
                        error?: string;
                    };
                    if (j.ok && j.name) {
                        setUploadPct(100);
                        await beginRestore(j.name, "upload");
                    }
                    else {
                        toast("error", j.error ?? i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F"));
                    }
                }
                catch {
                    toast("error", i18nT("\u067E\u0627\u0633\u062E \u0633\u0631\u0648\u0631 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0628\u0648\u062F."));
                }
                setUploadPct(null);
                resolve();
            };
            xhr.onerror = () => {
                toast("error", i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0641\u0627\u06CC\u0644 \u0646\u0627\u0645\u0648\u0641\u0642 \u0628\u0648\u062F."));
                setUploadPct(null);
                resolve();
            };
            const fd = new FormData();
            fd.append("file", file);
            xhr.send(fd);
        });
    }
    if (!d || !tg || !bk || !rt || !notif || !notifPolicy)
        return <div className="skeleton h-64"/>;
    const restoreRunning = restoreJob?.status === "running";
    const stepDone = restoreJob ? restoreJob.steps.filter((s) => s.status === "ok").length : 0;
    const stepRunning = !!restoreJob?.steps.some((s) => s.status === "running");
    const restorePct = !restoreJob ? 0 : restoreJob.status === "done" ? 100 : Math.round(((stepDone + (stepRunning ? 0.35 : 0)) / Math.max(1, restoreJob.steps.length)) * 100);
    return (<div className="grid gap-4 lg:grid-cols-2">
      <Card title={i18nT("\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645")} icon="bolt" footer={<>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("test", testTelegramAction, i18nT("\u067E\u06CC\u0627\u0645 \u0622\u0632\u0645\u0627\u06CC\u0634\u06CC \u0627\u0631\u0633\u0627\u0644 \u0634\u062F"))}>
              {busy === "test" ? <Spinner size={14}/> : <Icon name="check" size={15}/>}{" " + i18nT("\u0627\u0631\u0633\u0627\u0644 \u062A\u0633\u062A") + " "}</button>
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("tg", () => saveTelegramAction(tg), i18nT("\u062A\u0644\u06AF\u0631\u0627\u0645 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"))}>
              {busy === "tg" && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647") + " "}</button>
          </>}>
        <Row label={i18nT("\u0627\u0631\u0633\u0627\u0644 \u0646\u0648\u062A\u06CC\u0641\u06CC\u06A9\u06CC\u0634\u0646\u200C\u0647\u0627 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645")}>
          <Switch checked={tg.enabled} onChange={(v) => setTg({ ...tg, enabled: v })} label={i18nT("\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645")}/>
        </Row>
        <Field label={i18nT("\u062A\u0648\u06A9\u0646 \u0631\u0628\u0627\u062A")} hint={d.tg.hasToken ? i18nT("\u062A\u0648\u06A9\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647 \u0627\u0633\u062A \u0648 \u0646\u0645\u0627\u06CC\u0634 \u062F\u0627\u062F\u0647 \u0646\u0645\u06CC\u200C\u0634\u0648\u062F. \u0628\u0631\u0627\u06CC \u062A\u063A\u06CC\u06CC\u0631\u060C \u0645\u0642\u062F\u0627\u0631 \u062C\u062F\u06CC\u062F \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.") : i18nT("\u062A\u0648\u06A9\u0646 \u0631\u0627 \u0627\u0632 BotFather \u0628\u06AF\u06CC\u0631\u06CC\u062F.")}>
          <input className={`${input} ltr`} dir="ltr" type="password" autoComplete="off" placeholder={d.tg.hasToken ? i18nT("\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (\u0630\u062E\u06CC\u0631\u0647 \u0634\u062F\u0647)") : "123456:ABC..."} value={tg.token} onChange={(e) => setTg({ ...tg, token: e.target.value })}/>
        </Field>
        <Field label={i18nT("\u0622\u06CC\u062F\u06CC \u0627\u062F\u0645\u06CC\u0646 \u062A\u0644\u06AF\u0631\u0627\u0645")} hint={i18nT("\u0641\u0642\u0637 \u0686\u062A \u062E\u0635\u0648\u0635\u06CC \u0627\u062F\u0645\u06CC\u0646: \u0622\u06CC\u062F\u06CC \u0639\u062F\u062F\u06CC (\u0645\u062B\u0644 123456789) \u06CC\u0627 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u0628\u0627 @ (\u0645\u062B\u0644 @myuser). \u06AF\u0631\u0648\u0647 \u0648 \u06A9\u0627\u0646\u0627\u0644 \u0642\u0628\u0648\u0644 \u0646\u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")}>
          <input className={`${input} ltr`} dir="ltr" placeholder={i18nT("123456789 \u06CC\u0627 @myuser")} value={tg.chatId} onChange={(e) => setTg({ ...tg, chatId: e.target.value })}/>
        </Field>
        <Field label={i18nT("\u067E\u0631\u0648\u06A9\u0633\u06CC (\u0627\u062E\u062A\u06CC\u0627\u0631\u06CC)")} hint={i18nT("\u0627\u06AF\u0631 \u0633\u0631\u0648\u0631 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0633\u062A\u0642\u06CC\u0645 \u0646\u062F\u0627\u0631\u062F. \u0645\u062B\u0627\u0644: socks5://127.0.0.1:1080 \u06CC\u0627 http://127.0.0.1:8080")}>
          <input className={`${input} ltr`} dir="ltr" placeholder="socks5://127.0.0.1:1080" value={tg.proxy} onChange={(e) => setTg({ ...tg, proxy: e.target.value })}/>
        </Field>
      </Card>

      <Card title={i18nT("نوع اعلان‌ها (پنل و تلگرام)")} icon="shield" footer={<button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("notif", async () => {
          const a = await saveNotifAction(notif);
          return a.ok ? saveNotifPolicyAction(notifPolicy) : a;
      }, i18nT("اعلان‌ها ذخیره شد"))}>
            {busy === "notif" && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647 \u0627\u0639\u0644\u0627\u0646\u200C\u0647\u0627") + " "}</button>}>
        <p className="text-xs leading-6 text-slate-500">{i18nT("هر دسته را جداگانه برای پنل و تلگرام کنترل کنید؛ رویدادهای اطلاعاتی فقط در پنل نمایش داده می‌شوند و به تلگرام فرستاده نمی‌شوند.")}</p>
        <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.06]">
          {NOTIF_KEYS.map((k) => (<div key={k} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1 basis-48">
                <div className="break-words text-sm text-slate-200">{i18nT(NOTIF_LABEL[k])}</div>
                <div className="break-words text-xs leading-5 text-slate-500">{i18nT(NOTIF_HINT[k])}</div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                <button type="button" className="btn btn-ghost btn-sm px-2 py-0.5 text-[0.68rem]" disabled={!!busy} onClick={() => void testNotif(k)} title={k === "info" ? i18nT("نمایش نمونه‌ی این دسته در پنل") : i18nT("تست این دسته: نمایش نمونه در پنل و ارسال به تلگرام")}>
                  {busy === `nt:${k}` && <Spinner size={12}/>}{" " + i18nT("تست") + " "}
                </button>
                <button type="button" aria-pressed={notif.panel[k]} title={i18nT("نمایش این دسته در پنل")} onClick={() => setNotif({ ...notif, panel: { ...notif.panel, [k]: !notif.panel[k] } })} className={`badge ${notif.panel[k] ? "badge-ok" : "badge-mute"}`}>{" " + i18nT("\u067E\u0646\u0644") + " "}</button>
                {k !== "info" && (<button type="button" aria-pressed={notif.telegram[k]} title={i18nT("ارسال این دسته به تلگرام")} onClick={() => setNotif({ ...notif, telegram: { ...notif.telegram, [k]: !notif.telegram[k] } })} className={`badge ${notif.telegram[k] ? "badge-ok" : "badge-mute"}`}>{" " + i18nT("\u062A\u0644\u06AF\u0631\u0627\u0645") + " "}</button>)}
              </div>
            </div>))}
        </div>
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-sm text-slate-200">{i18nT("سکوت شبانه تلگرام")}</div>
              <div className="break-words text-xs leading-5 text-slate-500">{i18nT("در بازه‌ی سکوت، اعلان‌های غیرحیاتی جمع می‌شوند و بعد از پایان بازه یک خلاصه ارسال می‌شود. قطع/برگشت اتصال و خطاهای سطح error همیشه فوری ارسال می‌شوند. اگر ساعت شروع و پایان یکی باشد، سکوت غیرفعال است. ساعت‌ها بر اساس منطقه‌ی زمانی پنل‌اند.")}</div>
            </div>
            <Switch checked={notifPolicy.quietEnabled} onChange={(v) => setNotifPolicy({ ...notifPolicy, quietEnabled: v })} label={i18nT("سکوت شبانه تلگرام")}/>
          </div>
          {notifPolicy.quietEnabled && (<div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className="mb-1 block text-xs text-slate-400">{i18nT("از ساعت")}</span>
                <select className="field h-9 w-full" value={notifPolicy.quietStart} onChange={(e) => setNotifPolicy({ ...notifPolicy, quietStart: Number(e.target.value) })}>
                  {HOURS.map((h) => (<option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>))}
                </select>
              </label>
              <label className="block min-w-0">
                <span className="mb-1 block text-xs text-slate-400">{i18nT("تا ساعت")}</span>
                <select className="field h-9 w-full" value={notifPolicy.quietEnd} onChange={(e) => setNotifPolicy({ ...notifPolicy, quietEnd: Number(e.target.value) })}>
                  {HOURS.map((h) => (<option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>))}
                </select>
              </label>
            </div>)}
        </div>
      </Card>

      <Card title={i18nT("\u0628\u06A9\u0627\u067E \u062F\u06CC\u062A\u0627\u0628\u06CC\u0633")} icon="nodes" footer={<>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("bkrun", runBackupAction, i18nT("\u0628\u06A9\u0627\u067E \u0633\u0627\u062E\u062A\u0647 \u0634\u062F"))}>
              {busy === "bkrun" ? <Spinner size={14}/> : <Icon name="bolt" size={15}/>}{" " + i18nT("\u0628\u06A9\u0627\u067E \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627") + " "}</button>
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("bk", () => saveBackupAction(bk), i18nT("\u0628\u06A9\u0627\u067E \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"))}>
              {busy === "bk" && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647") + " "}</button>
          </>}>
        <Row label={i18nT("\u0628\u06A9\u0627\u067E \u062E\u0648\u062F\u06A9\u0627\u0631")}>
          <Switch checked={bk.enabled} onChange={(v) => setBk({ ...bk, enabled: v })} label={i18nT("\u0628\u06A9\u0627\u067E \u062E\u0648\u062F\u06A9\u0627\u0631")}/>
        </Row>
        <ScheduleFields v={bk} set={(p) => setBk({ ...bk, ...p })}/>
        <Row label={i18nT("\u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645")}>
          <Switch checked={bk.sendTelegram} onChange={(v) => setBk({ ...bk, sendTelegram: v })} label={i18nT("\u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645")}/>
        </Row>
        <Field label={i18nT("\u062A\u0639\u062F\u0627\u062F \u0646\u0633\u062E\u0647 \u0646\u06AF\u0647\u200C\u062F\u0627\u0631\u06CC\u200C\u0634\u062F\u0647 \u0631\u0648\u06CC \u0633\u0631\u0648\u0631")} hint={i18nT("\u0646\u0633\u062E\u0647\u200C\u0647\u0627\u06CC \u0642\u062F\u06CC\u0645\u06CC\u200C\u062A\u0631 \u062E\u0648\u062F\u06A9\u0627\u0631 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F.")}>
          <input className={input} type="number" min={1} max={60} step={1} value={bk.keep} onChange={(e) => setBk({ ...bk, keep: Number(e.target.value) })}/>
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" disabled={!!busy || restoreRunning || uploadPct !== null} onClick={() => fileRef.current?.click()}>
            <Icon name="plus" size={14}/>{" " + i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0641\u0627\u06CC\u0644 \u0628\u06A9\u0627\u067E") + " "}</button>
          <input ref={fileRef} type="file" accept=".gz,application/gzip" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0];
            e.currentTarget.value = "";
            if (f)
                void uploadFile(f);
        }}/>
          <span className="text-xs text-slate-500">{i18nT("\u0641\u0627\u06CC\u0644 .sql.gz \u0631\u0627 \u0627\u06CC\u0646\u062C\u0627 \u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u06A9\u0646\u06CC\u062F.")}</span>
        </div>
        {uploadPct !== null && (<div>
            <div className="mb-1 flex justify-between text-xs text-slate-400"><span>{i18nT("\u0628\u0627\u0631\u06AF\u0630\u0627\u0631\u06CC \u0641\u0627\u06CC\u0644...")}</span><span>{uploadPct}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full bg-cyan-400 transition-all" style={{ width: `${uploadPct}%` }}/>
            </div>
          </div>)}
        {restoreJob && (<div className="glass-flat p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate font-semibold">{i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC:") + " "}{restoreJob.name}</span>
              <span className="tabular-nums text-slate-400">{restorePct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div className={`h-full transition-all ${restoreJob.status === "error" ? "bg-rose-400" : "bg-emerald-400"}`} style={{ width: `${restorePct}%` }}/>
            </div>
            <ul className="mt-2 space-y-1 text-xs">
              {restoreJob.steps.map((s) => (<li key={s.key} className={s.status === "pending" ? "text-slate-500" : s.status === "error" ? "text-rose-300" : "text-slate-300"}>
                  {s.status === "ok" ? "✓" : s.status === "error" ? "✕" : s.status === "running" ? "…" : "○"} {s.title}
                  {s.detail ? ` — ${s.detail}` : ""}
                </li>))}
            </ul>
            {restoreJob.status === "error" && <div className="mt-2 break-words text-xs text-rose-300">{restoreJob.error}</div>}
            {restoreJob.status === "done" && <div className="mt-2 text-xs text-emerald-300">{i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0628\u0627 \u0645\u0648\u0641\u0642\u06CC\u062A \u0627\u0646\u062C\u0627\u0645 \u0634\u062F.")}</div>}
          </div>)}
        <div className="glass-flat divide-y divide-white/[0.06] overflow-hidden">
          {d.backups.length === 0 && <div className="p-3 text-center text-xs text-slate-500">{i18nT("\u0646\u0633\u062E\u0647\u200C\u0627\u06CC \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.")}</div>}
          {d.backups.map((b) => (<div key={b.name} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
              <span className="ltr min-w-0 truncate" dir="ltr">{b.name}</span>
              <span className="shrink-0 text-slate-500">{fmtBytes(b.size)} · {timeAgo(b.at)}</span>
              <button className="btn btn-sm btn-ghost shrink-0" disabled={!!busy || restoreRunning} title={i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC \u0627\u0632 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E")} onClick={() => void restoreFromServer(b.name)}>
                {busy === "restore" ? <Spinner size={13}/> : <Icon name="refresh" size={14}/>}{" " + i18nT("\u0628\u0627\u0632\u06AF\u0631\u062F\u0627\u0646\u06CC") + " "}</button>
              <button className="btn btn-sm btn-ghost shrink-0" onClick={async () => {
                if (!(await confirm({ title: i18nT("\u062D\u0630\u0641 \u0627\u06CC\u0646 \u0628\u06A9\u0627\u067E\u061F"), body: b.name, okText: i18nT("\u062D\u0630\u0641"), danger: true })))
                    return;
                run("del", () => deleteBackupAction(b.name), i18nT("\u062D\u0630\u0641 \u0634\u062F"));
            }}>
                <Icon name="trash" size={14}/>
              </button>
            </div>))}
        </div>
      </Card>

      <Card title={i18nT("\u0632\u0645\u0627\u0646\u200C\u0628\u0646\u062F\u06CC \u062D\u0630\u0641 \u0644\u0627\u06AF")} icon="trash" footer={<>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => run("clean", runCleanupAction, i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0627\u0646\u062C\u0627\u0645 \u0634\u062F"))}>
              {busy === "clean" ? <Spinner size={14}/> : <Icon name="trash" size={15}/>}{" " + i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u0647\u0645\u06CC\u0646 \u062D\u0627\u0644\u0627") + " "}</button>
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("rt", () => saveRetentionAction(rt), i18nT("\u0632\u0645\u0627\u0646\u200C\u0628\u0646\u062F\u06CC \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F"))}>
              {busy === "rt" && <Spinner size={14}/>}{" " + i18nT("\u0630\u062E\u06CC\u0631\u0647") + " "}</button>
          </>}>
        <Row label={i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631 \u0644\u0627\u06AF")}>
          <Switch checked={rt.enabled} onChange={(v) => setRt({ ...rt, enabled: v })} label={i18nT("\u067E\u0627\u06A9\u200C\u0633\u0627\u0632\u06CC \u062E\u0648\u062F\u06A9\u0627\u0631")}/>
        </Row>
        <ScheduleFields v={rt} set={(p) => setRt({ ...rt, ...p })} keepDays/>
        <div className="text-xs leading-6 text-slate-500">{" " + i18nT("\u0631\u0648\u06CC\u062F\u0627\u062F\u0647\u0627 \u0648 \u067E\u0631\u0648\u0628\u200C\u0647\u0627\u06CC \u0642\u062F\u06CC\u0645\u06CC\u200C\u062A\u0631 \u0627\u0632 \u0645\u062F\u062A \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u0646\u062F. \u0622\u062E\u0631\u06CC\u0646 \u0627\u062C\u0631\u0627:") + " "}{d.sched.cleanup ? timeAgo(d.sched.cleanup) : i18nT("\u0647\u0646\u0648\u0632 \u0627\u062C\u0631\u0627 \u0646\u0634\u062F\u0647")}
        </div>
      </Card>
    </div>);
}
