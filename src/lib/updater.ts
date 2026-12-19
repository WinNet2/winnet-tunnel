import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { addEvent, deleteSetting, getSetting, setSetting } from "./store";
import { CONFIG_PATH, XRAY_BIN, isLive, sh, sleep, serviceInfo } from "./system";

export type UpdateKind = "panel" | "xray";
export type StepStatus = "pending" | "running" | "ok" | "error";
export interface UpdateStep {
  key: string;
  title: string;
  status: StepStatus;
  detail?: string;
}
export interface UpdateJob {
  id: string;
  kind: UpdateKind;
  status: "running" | "restarting" | "done" | "error";
  fromVersion: string;
  toVersion: string;
  steps: UpdateStep[];
  startedAt: number;
  finishedAt?: number;
  error?: string;
}
export interface UpdateInfo {
  panel: { current: string; latest: string | null; hasUpdate: boolean; url: string | null; error: string | null };
  xray: { current: string; latest: string | null; hasUpdate: boolean; url: string | null; error: string | null };
  checkedAt: number;
  busy: boolean;
  live: boolean;
}

interface UpdateCache {
  checkedAt: number;
  xrayCurrent?: string;
  xrayCheckedAt?: number;
  panelLatest?: string;
  panelUrl?: string;
  panelError?: string;
  xrayLatest?: string;
  xrayUrl?: string;
  xrayAsset?: string;
  xrayDigest?: string;
  xrayError?: string;
}

const JOB_KEY = "updateJob";
const CACHE_KEY = "updateCache";
const NOTIFIED_KEY = "updateNotified";
const CHECK_MS = 6 * 60 * 60_000;
const XRAY_VERSION_MS = 5 * 60_000;
const PANEL_RAW = "https://raw.githubusercontent.com/WinNet2/winnet-tunnel/main/package.json";
const PANEL_REPO_URL = "https://github.com/WinNet2/winnet-tunnel";
const XRAY_RELEASE_API = "https://api.github.com/repos/XTLS/Xray-core/releases/latest";
const XRAY_ASSET_BASE = "https://github.com/XTLS/Xray-core/releases/download/";

const G = globalThis as typeof globalThis & {
  __winnetUpdateBusy?: boolean;
  __winnetUpdateChecking?: boolean;
};

const APP_DIR = process.env.WINNET_APP_DIR || process.cwd();

export function readPanelVersion(): string {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(APP_DIR, "package.json"), "utf8")) as { version?: unknown };
    return String(p.version ?? "0.0.0");
  } catch {
    return "0.0.0";
  }
}

export function parseVersion(v: string): number[] {
  const m = /(\d+(?:\.\d+)*)/.exec(String(v ?? ""));
  return (m ? m[1] : "0").split(".").map((x) => Number(x) || 0);
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function readXrayVersion(): Promise<string> {
  try {
    const r = await sh(`"${XRAY_BIN}" version 2>/dev/null | head -1`, 10000);
    const m = /Xray\s+v?([0-9][0-9A-Za-z.\-]*)/i.exec(r.stdout);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

function archSuffix(unameM: string): string | null {
  switch (unameM) {
    case "x86_64":
    case "amd64":
      return "64";
    case "aarch64":
    case "arm64":
      return "arm64-v8a";
    case "armv7l":
      return "arm32-v7a";
    case "armv6l":
      return "arm32-v6";
    case "armv5l":
      return "arm32-v5";
    case "i386":
    case "i686":
      return "32";
    case "loongarch64":
      return "loong64";
    default:
      return null;
  }
}

interface XrayRelease {
  version: string;
  url: string;
  assetUrl: string;
  digest: string;
}

async function fetchPanelLatest(): Promise<{ version: string; url: string }> {
  const res = await fetch(`${PANEL_RAW}?t=${Date.now()}`, {
    headers: { "user-agent": "winnet-tunnel-panel" },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const j = (await res.json()) as { version?: unknown };
  const version = String(j.version ?? "").trim();
  if (!/^\d+(\.\d+)+/.test(version)) throw new Error("نسخه‌ی پنل در GitHub پیدا نشد");
  return { version, url: PANEL_REPO_URL };
}

async function fetchXrayLatest(): Promise<XrayRelease> {
  const res = await fetch(`${XRAY_RELEASE_API}?t=${Date.now()}`, {
    headers: { "user-agent": "winnet-tunnel-panel", accept: "application/vnd.github+json" },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const j = (await res.json()) as {
    tag_name?: string;
    html_url?: string;
    assets?: { name?: string; browser_download_url?: string; digest?: string }[];
  };
  const version = String(j.tag_name ?? "").replace(/^v/i, "");
  if (!version) throw new Error("ریلیز Xray پیدا نشد");
  const m = await sh("uname -m");
  const suffix = archSuffix(m.stdout.trim());
  if (!suffix) throw new Error(`معماری ${m.stdout.trim()} برای آپدیت Xray پشتیبانی نمی‌شود.`);
  const name = `Xray-linux-${suffix}.zip`;
  const asset = (j.assets ?? []).find((a) => a.name === name);
  if (!asset?.browser_download_url) throw new Error(`فایل ${name} در ریلیز پیدا نشد`);
  return {
    version,
    url: j.html_url || `${PANEL_REPO_URL}`,
    assetUrl: asset.browser_download_url,
    digest: String(asset.digest ?? "").replace(/^sha256:/i, ""),
  };
}

function hasLiveJob(job: UpdateJob | null): boolean {
  return !!job && (job.status === "running" || job.status === "restarting") && Date.now() - job.startedAt < 30 * 60_000;
}

function buildInfo(cache: UpdateCache, busy: boolean): UpdateInfo {
  const current = readPanelVersion();
  const latest = cache.panelLatest ?? null;
  return {
    panel: {
      current,
      latest,
      hasUpdate: !!latest && isNewerVersion(latest, current),
      url: cache.panelUrl ?? null,
      error: cache.panelError ?? null,
    },
    xray: {
      current: cache.xrayCurrent ?? "",
      latest: cache.xrayLatest ?? null,
      hasUpdate: !!cache.xrayLatest && !!cache.xrayCurrent && isNewerVersion(cache.xrayLatest, cache.xrayCurrent),
      url: cache.xrayUrl ?? null,
      error: cache.xrayError ?? null,
    },
    checkedAt: cache.checkedAt || 0,
    busy,
    live: isLive(),
  };
}

async function currentCacheWithVersions(force = false): Promise<UpdateCache> {
  const c = await getSetting<UpdateCache>(CACHE_KEY, { checkedAt: 0 });
  if (force || !c.xrayCurrent || !c.xrayCheckedAt || Date.now() - c.xrayCheckedAt > XRAY_VERSION_MS) {
    c.xrayCurrent = await readXrayVersion();
    c.xrayCheckedAt = Date.now();
    await setSetting(CACHE_KEY, c);
  }
  return c;
}

export async function getUpdateInfo(): Promise<UpdateInfo> {
  const [cache, job] = await Promise.all([currentCacheWithVersions(), getUpdateJob()]);
  return buildInfo(cache, hasLiveJob(job) || !!G.__winnetUpdateBusy);
}

export async function getUpdateJob(): Promise<UpdateJob | null> {
  const job = await getSetting<UpdateJob | null>(JOB_KEY, null);
  if (!job) return null;
  // Finished jobs are intentionally not shown in the UI: the update result is
  // recorded as an event. Remove the persisted job so old failures (from
  // earlier versions) and completed progress cards disappear for good.
  if (job.status === "done" || job.status === "error") {
    await deleteSetting(JOB_KEY).catch(() => {});
    return null;
  }
  if (job.status === "running" && Date.now() - job.startedAt > 30 * 60_000) {
    await deleteSetting(JOB_KEY).catch(() => {});
    return null;
  }
  return job;
}

async function notifyNewVersions(info: UpdateInfo): Promise<void> {
  const notified = await getSetting<Record<string, string>>(NOTIFIED_KEY, {});
  let dirty = false;
  if (info.panel.hasUpdate && info.panel.latest && notified.panel !== info.panel.latest) {
    await addEvent("warn", "update", `نسخه‌ی جدید پنل موجود است: ${info.panel.latest} (نصب‌شده: ${info.panel.current}). از بخش «سرویس و لاگ» به‌روزرسانی کنید.`);
    notified.panel = info.panel.latest;
    dirty = true;
  }
  if (info.xray.hasUpdate && info.xray.latest && notified.xray !== info.xray.latest) {
    await addEvent("warn", "update", `نسخه‌ی جدید Xray Core موجود است: ${info.xray.latest} (نصب‌شده: ${info.xray.current || "نامشخص"}). از بخش «سرویس و لاگ» به‌روزرسانی کنید.`);
    notified.xray = info.xray.latest;
    dirty = true;
  }
  if (dirty) await setSetting(NOTIFIED_KEY, notified);
}

/** Check GitHub for a newer panel / Xray version. Throws never; errors are kept in cache. */
export async function checkUpdates(force = false): Promise<UpdateInfo> {
  if (G.__winnetUpdateChecking && !force) return getUpdateInfo();
  const cached = await getSetting<UpdateCache>(CACHE_KEY, { checkedAt: 0 });
  if (!force && cached.checkedAt && Date.now() - cached.checkedAt < CHECK_MS) return getUpdateInfo();
  G.__winnetUpdateChecking = true;
  try {
    const panelP = fetchPanelLatest().then((r) => ({ ok: true as const, r })).catch((e: Error) => ({ ok: false as const, e }));
    const xrayP = fetchXrayLatest().then((r) => ({ ok: true as const, r })).catch((e: Error) => ({ ok: false as const, e }));
    const [pRes, xRes] = await Promise.all([panelP, xrayP]);
    const next: UpdateCache = { ...cached, checkedAt: Date.now() };
    if (pRes.ok) {
      next.panelLatest = pRes.r.version;
      next.panelUrl = pRes.r.url;
      delete next.panelError;
    } else {
      next.panelError = pRes.e.message.slice(0, 200);
    }
    if (xRes.ok) {
      next.xrayLatest = xRes.r.version;
      next.xrayUrl = xRes.r.url;
      next.xrayAsset = xRes.r.assetUrl;
      next.xrayDigest = xRes.r.digest;
      delete next.xrayError;
    } else {
      next.xrayError = xRes.e.message.slice(0, 200);
    }
    // If both GitHub checks failed, retry after 30 minutes instead of six hours.
    if (!pRes.ok && !xRes.ok) next.checkedAt = Date.now() - CHECK_MS + 30 * 60_000;
    await setSetting(CACHE_KEY, next);
    const info = buildInfo(await currentCacheWithVersions(force), hasLiveJob(await getUpdateJob()) || !!G.__winnetUpdateBusy);
    await notifyNewVersions(info);
    return info;
  } finally {
    G.__winnetUpdateChecking = false;
  }
}

/** Called from the scheduler every minute; only performs the GitHub check every 6 hours. */
export async function updateCheckIfDue(): Promise<void> {
  if (G.__winnetUpdateChecking) return;
  if (!isLive()) return;
  const cached = await getSetting<UpdateCache>(CACHE_KEY, { checkedAt: 0 });
  if (cached.checkedAt && Date.now() - cached.checkedAt < CHECK_MS) return;
  await checkUpdates(false);
}

function setStep(job: UpdateJob, key: string, status: StepStatus, detail?: string) {
  const s = job.steps.find((x) => x.key === key);
  if (s) {
    s.status = status;
    if (detail !== undefined) s.detail = detail.slice(0, 2000);
  }
}

async function saveJob(job: UpdateJob) {
  await setSetting(JOB_KEY, job);
}

function errText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 2500);
}

async function runStep(job: UpdateJob, key: string, fn: () => Promise<string | void>): Promise<boolean> {
  setStep(job, key, "running");
  await saveJob(job);
  try {
    const detail = await fn();
    setStep(job, key, "ok", detail ?? undefined);
    await saveJob(job);
    return true;
  } catch (e) {
    const m = errText(e);
    setStep(job, key, "error", m);
    job.status = "error";
    job.error = m;
    job.finishedAt = Date.now();
    await saveJob(job);
    await addEvent("error", "update", `به‌روزرسانی ${job.kind === "panel" ? "پنل" : "Xray"} در مرحله‌ی «${key}» ناموفق بود: ${m}`).catch(() => {});
    return false;
  }
}

async function must(cmd: string, timeout: number, label: string, logFile?: string): Promise<string> {
  const r = await sh(cmd, timeout);
  if (r.code !== 0) {
    let out = (r.stdout + r.stderr).trim();
    if (logFile && fs.existsSync(logFile)) {
      // فرمان‌های npm خروجی را در فایل لاگ می‌نویسند؛ خط آخر لاگ دقیقاً علت خطا را می‌گوید.
      const tail = fs.readFileSync(logFile, "utf8").trim().split("\n").slice(-25).join("\n");
      if (tail) out = (out ? out + "\n" : "") + tail;
    }
    throw new Error(`${label} (exit ${r.code}):\n${out.slice(-1800) || "خروجی خطایی ثبت نشد"}`);
  }
  return r.stdout;
}

function panelSteps(): UpdateStep[] {
  return [
    { key: "download", title: "دریافت سورس جدید از گیت‌هاب", status: "pending" },
    { key: "apply", title: "جایگزینی فایل‌های پنل", status: "pending" },
    { key: "deps", title: "نصب وابستگی‌ها", status: "pending" },
    { key: "build", title: "بیلد پنل", status: "pending" },
    { key: "restart", title: "ری‌استارت پنل و بازگشت", status: "pending" },
  ];
}

function xraySteps(): UpdateStep[] {
  return [
    { key: "resolve", title: "دریافت اطلاعات آخرین ریلیز Xray", status: "pending" },
    { key: "download", title: "دانلود هسته‌ی Xray", status: "pending" },
    { key: "verify", title: "بررسی SHA-256 فایل", status: "pending" },
    { key: "extract", title: "استخراج باینری", status: "pending" },
    { key: "test", title: "تست کانفیگ با باینری جدید", status: "pending" },
    { key: "install", title: "جایگزینی باینری و ری‌استارت Xray", status: "pending" },
  ];
}

export async function startUpdate(kind: UpdateKind): Promise<{ ok: boolean; error?: string }> {
  if (!isLive()) return { ok: false, error: "به‌روزرسانی فقط روی سرور واقعی (Linux + systemd + Xray) فعال است." };
  if (G.__winnetUpdateBusy) return { ok: false, error: "یک به‌روزرسانی دیگر در حال اجراست." };
  const prev = await getUpdateJob();
  if (hasLiveJob(prev)) return { ok: false, error: "یک به‌روزرسانی در حال اجراست؛ صبر کنید تا تمام شود." };
  G.__winnetUpdateBusy = true;
  const fromVersion = kind === "panel" ? readPanelVersion() : await readXrayVersion();
  const job: UpdateJob = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    kind,
    status: "running",
    fromVersion,
    toVersion: "",
    steps: kind === "panel" ? panelSteps() : xraySteps(),
    startedAt: Date.now(),
  };
  await saveJob(job);
  await addEvent(
    "info",
    "update",
    kind === "panel"
      ? `به‌روزرسانی پنل آغاز شد (${fromVersion || "?"} → ${job.toVersion || "جدید"})`
      : `به‌روزرسانی Xray Core آغاز شد (${fromVersion || "?"} → ${job.toVersion || "جدید"})`,
  );
  void (kind === "panel" ? runPanelUpdate(job) : runXrayUpdate(job))
    .catch(async (e) => {
      job.status = "error";
      job.error = errText(e);
      job.finishedAt = Date.now();
      await saveJob(job).catch(() => {});
      await addEvent("error", "update", "به‌روزرسانی ناموفق بود: " + job.error).catch(() => {});
    })
    .finally(() => {
      if (kind !== "panel") G.__winnetUpdateBusy = false;
    });
  return { ok: true };
}

async function runPanelUpdate(job: UpdateJob): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "winnet-panel-update-"));
  const srcDir = path.join(tmp, "src");
  const archive = path.join(tmp, "src.tgz");
  const backup = path.join(tmp, "source-backup.tgz");
  const nextBackup = path.join(tmp, "next-backup");
  const app = APP_DIR;
  let sourceChanged = false;
  let nextSaved = false;
  try {
    fs.mkdirSync(srcDir, { recursive: true });
    const dl = await runStep(job, "download", async () => {
      await must(
        `curl -fsSL --max-time 180 ${JSON.stringify("https://codeload.github.com/WinNet2/winnet-tunnel/tar.gz/refs/heads/main")} -o ${JSON.stringify(archive)} && tar -xzf ${JSON.stringify(archive)} -C ${JSON.stringify(srcDir)} --strip-components=1`,
        240000,
        "دریافت سورس",
      );
      if (!fs.existsSync(path.join(srcDir, "package.json"))) throw new Error("آرشیو سورس معتبر نیست.");
      const v = String((JSON.parse(fs.readFileSync(path.join(srcDir, "package.json"), "utf8")) as { version?: unknown }).version ?? "");
      job.toVersion = v;
      return `نسخه ${v || "?"}`;
    });
    if (!dl) return;
    try {
      await must(
        `tar -C ${JSON.stringify(app)} --exclude=./node_modules --exclude=./.next --exclude=./.env --exclude=./.env.local -czf ${JSON.stringify(backup)} .`,
        60000,
        "پشتیبان‌گیری سورس",
      );
      if (fs.existsSync(path.join(app, ".next"))) {
        await must(`cp -a ${JSON.stringify(path.join(app, ".next"))} ${JSON.stringify(nextBackup)}`, 60000, "پشتیبان‌گیری بیلد");
        nextSaved = true;
      }
    } catch {
      /* backup is best-effort; update can still proceed */
    }
    const applied = await runStep(job, "apply", async () => {
      await must(`cp -a ${JSON.stringify(srcDir)}/. ${JSON.stringify(app)}/`, 60000, "جایگزینی فایل‌ها");
      sourceChanged = true;
      try {
        await sh(`install -m 755 ${JSON.stringify(path.join(app, "install.sh"))} /usr/local/share/winnet-tunnel/install.sh`, 10000);
      } catch {
        /* optional */
      }
      return "فایل‌ها جایگزین شد";
    });
    if (!applied) {
      await rollbackPanel(app, backup, nextBackup, nextSaved);
      return;
    }
    const deps = await runStep(job, "deps", async () => {
      // سرویس پنل با NODE_ENV=production اجرا می‌شود؛ بدون --include=dev و unset کردن آن،
      // npm وابستگی‌های بیلد (typescript/tailwind/eslint) را نصب نمی‌کند و بیلد با «next: not found» می‌شکند.
      const r = await must(
        `cd ${JSON.stringify(app)} && (env -u NODE_ENV npm ci --include=dev --no-audit --no-fund >/tmp/winnet-update-npm.log 2>&1 || env -u NODE_ENV npm install --include=dev --no-audit --no-fund >/tmp/winnet-update-npm.log 2>&1)`,
        300000,
        "نصب وابستگی‌ها",
        "/tmp/winnet-update-npm.log",
      );
      void r;
      return "وابستگی‌ها نصب شد";
    });
    if (!deps) {
      await rollbackPanel(app, backup, nextBackup, nextSaved);
      return;
    }
    const built = await runStep(job, "build", async () => {
      await must(`cd ${JSON.stringify(app)} && env -u NODE_ENV npm run build >/tmp/winnet-update-build.log 2>&1`, 420000, "بیلد پنل", "/tmp/winnet-update-build.log");
      return "بیلد با موفقیت انجام شد";
    });
    if (!built) {
      await rollbackPanel(app, backup, nextBackup, nextSaved);
      return;
    }
    setStep(job, "restart", "running", "در انتظار ری‌استارت پنل...");
    job.status = "restarting";
    await saveJob(job);
    await sh(`setsid bash -c 'sleep 2; systemctl restart winnet-panel' >/dev/null 2>&1 </dev/null &`, 5000);
  } catch (e) {
    job.status = "error";
    job.error = errText(e);
    job.finishedAt = Date.now();
    await saveJob(job).catch(() => {});
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

async function rollbackPanel(app: string, backup: string, nextBackup: string, nextSaved: boolean): Promise<void> {
  try {
    if (fs.existsSync(backup)) await sh(`tar -xzf ${JSON.stringify(backup)} -C ${JSON.stringify(app)}`, 60000);
    if (nextSaved && fs.existsSync(nextBackup)) {
      await sh(`rm -rf ${JSON.stringify(path.join(app, ".next"))} && cp -a ${JSON.stringify(nextBackup)} ${JSON.stringify(path.join(app, ".next"))}`, 60000);
    }
    await addEvent("warn", "update", "به‌روزرسانی پنل ناموفق بود؛ فایل‌های قبلی بازگردانی شدند.");
  } catch {
    /* ignore rollback errors */
  }
}

async function runXrayUpdate(job: UpdateJob): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "winnet-xray-update-"));
  const zip = path.join(tmp, "xray.zip");
  const dir = path.join(tmp, "xray");
  let rel: XrayRelease | null = null;
  try {
    const resolved = await runStep(job, "resolve", async () => {
      rel = await fetchXrayLatest();
      job.toVersion = rel.version;
      const current = await readXrayVersion();
      if (!isNewerVersion(rel.version, current)) return `نسخه‌ی ${rel.version} از نصب‌شده (${current || "?"}) جدیدتر نیست`;
      return `نسخه ${rel.version}`;
    });
    if (!resolved || !rel) return;
    const relInfo = rel as XrayRelease;
    const current = await readXrayVersion();
    if (!isNewerVersion(relInfo.version, current)) {
      setStep(job, "download", "ok", "نیازی به آپدیت نبود");
      setStep(job, "verify", "ok", "نیازی به آپدیت نبود");
      setStep(job, "extract", "ok", "نیازی به آپدیت نبود");
      setStep(job, "test", "ok", "نیازی به آپدیت نبود");
      setStep(job, "install", "ok", "نیازی به آپدیت نبود");
      job.status = "done";
      job.finishedAt = Date.now();
      await saveJob(job);
      return;
    }
    const downloaded = await runStep(job, "download", async () => {
      await must(`curl -fsSL --max-time 240 ${JSON.stringify(relInfo.assetUrl)} -o ${JSON.stringify(zip)}`, 300000, "دانلود Xray");
      return `${(fs.statSync(zip).size / 1024 / 1024).toFixed(1)} MB`;
    });
    if (!downloaded) return;
    const verified = await runStep(job, "verify", async () => {
      if (!relInfo.digest) return "دیجست از GitHub دریافت نشد";
      const got = createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
      if (got !== relInfo.digest.toLowerCase()) throw new Error("SHA-256 دانلود مطابقت ندارد");
      return "SHA-256 معتبر";
    });
    if (!verified) return;
    const extracted = await runStep(job, "extract", async () => {
      fs.mkdirSync(dir, { recursive: true });
      const hasUnzip = (await sh("command -v unzip >/dev/null 2>&1")).code === 0;
      if (hasUnzip) {
        await must(`unzip -o -q ${JSON.stringify(zip)} -d ${JSON.stringify(dir)}`, 60000, "استخراج zip");
      } else {
        const hasPy = (await sh("command -v python3 >/dev/null 2>&1")).code === 0;
        if (hasPy) {
          await must(`python3 -m zipfile -e ${JSON.stringify(zip)} ${JSON.stringify(dir)}`, 60000, "استخراج zip");
        } else {
          await must("DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unzip >/dev/null 2>&1", 180000, "نصب unzip");
          await must(`unzip -o -q ${JSON.stringify(zip)} -d ${JSON.stringify(dir)}`, 60000, "استخراج zip");
        }
      }
      const bin = path.join(dir, "xray");
      if (!fs.existsSync(bin)) throw new Error("باینری xray در آرشیو پیدا نشد");
      fs.chmodSync(bin, 0o755);
      return "باینری استخراج شد";
    });
    if (!extracted) return;
    const bin = path.join(dir, "xray");
    const tested = await runStep(job, "test", async () => {
      const v = await sh(`${JSON.stringify(bin)} version 2>&1 | head -1`, 20000);
      if (v.code !== 0) throw new Error("اجرای باینری جدید ناموفق بود");
      if (fs.existsSync(CONFIG_PATH)) {
        const t = await sh(`${JSON.stringify(bin)} run -test -c ${JSON.stringify(CONFIG_PATH)} 2>&1`, 30000);
        if (t.code !== 0) {
          const out = (t.stdout + t.stderr).trim().split("\n").slice(-3).join(" | ");
          throw new Error(`کانفیگ فعلی با باینری جدید تست نشد: ${out.slice(0, 250)}`);
        }
      }
      return "تست کانفیگ موفق بود";
    });
    if (!tested) return;
    const installed = await runStep(job, "install", async () => {
      const bak = `${XRAY_BIN}.bak`;
      fs.copyFileSync(XRAY_BIN, bak);
      await must(`install -m 755 ${JSON.stringify(bin)} ${JSON.stringify(`${XRAY_BIN}.new`)} && mv -f ${JSON.stringify(`${XRAY_BIN}.new`)} ${JSON.stringify(XRAY_BIN)}`, 30000, "جایگزینی باینری");
      await sh("systemctl restart winnet-xray", 30000);
      await sleep(2000);
      const info = await serviceInfo();
      if (!info.active) {
        await sh(`cp -f ${JSON.stringify(bak)} ${JSON.stringify(XRAY_BIN)} && systemctl restart winnet-xray`, 30000);
        throw new Error("Xray بعد از آپدیت بالا نیامد؛ نسخه‌ی قبلی بازگردانی شد");
      }
      const cache = await getSetting<UpdateCache>(CACHE_KEY, { checkedAt: 0 });
      cache.xrayCurrent = relInfo.version;
      cache.xrayCheckedAt = Date.now();
      await setSetting(CACHE_KEY, cache);
      job.status = "done";
      job.finishedAt = Date.now();
      await saveJob(job);
      await addEvent("ok", "update", `هسته‌ی Xray به نسخه‌ی ${relInfo.version} به‌روزرسانی شد`);
      return `Xray ${relInfo.version} فعال است`;
    });
    if (!installed) return;
  } catch (e) {
    job.status = "error";
    job.error = errText(e);
    job.finishedAt = Date.now();
    await saveJob(job).catch(() => {});
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/** Run once at boot: complete a panel job whose restart just finished. */
export async function finalizeUpdateOnBoot(): Promise<void> {
  const job = await getSetting<UpdateJob | null>(JOB_KEY, null);
  if (!job) return;
  if (job.status === "restarting") {
    setStep(job, "restart", "ok", "پنل با نسخه‌ی جدید بالا آمد");
    job.status = "done";
    job.finishedAt = Date.now();
    await saveJob(job);
    await addEvent("ok", "update", `پنل به نسخه‌ی ${readPanelVersion()} به‌روزرسانی و ری‌استارت شد`);
  } else if (job.status === "running" && Date.now() - job.startedAt > 30 * 60_000) {
    job.status = "error";
    job.error = "فرایند به‌روزرسانی نیمه‌کاره ماند.";
    job.finishedAt = Date.now();
    await saveJob(job);
  }
}

export function clearUpdateJobOnBootForXray(): void {
  /* placeholder for future boot hooks */
}
