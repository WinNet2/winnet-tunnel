import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pipeline } from "node:stream/promises";
import { addEvent, getConfig, getSetting, setSetting } from "./store";
import { sendBackupFile } from "./telegram";
import { DIR } from "./system";
import type { BackupFile } from "./maintenance-types";
import { randomUUID } from "node:crypto";
import { jalaliDateTime } from "./jalali";

export const BACKUP_DIR = `${DIR}/backups`;
const TG_MAX = 49 * 1024 * 1024;
// New names are <IP>-<date>-<time>.sql.gz. Keep accepting the legacy
// winnet-db-* names so already existing backups remain restorable.
const NAME_RE = /^(?:winnet-db-)?[0-9A-Za-z._-]+\.sql\.gz$/;

export function isBackupFileName(name: string): boolean {
  return NAME_RE.test(name);
}

/** Server IP label for backup file names (cached for a day). */
async function backupIpLabel(): Promise<string> {
  try {
    const c = await getSetting<{ ip?: string; at?: number }>("serverIp", {});
    if (c.ip && c.at && Date.now() - c.at < 24 * 3600_000) return c.ip;
  } catch {
    /* ignore */
  }
  let ip = "";
  try {
    const r = await fetch("https://api.ipify.org", { signal: AbortSignal.timeout(3000), cache: "no-store" });
    if (r.ok) ip = (await r.text()).trim();
  } catch {
    /* fall back to a local interface */
  }
  if (!/^[0-9a-fA-F:.]+$/.test(ip)) {
    const os = await import("node:os");
    for (const list of Object.values(os.networkInterfaces())) {
      const x = (list ?? []).find((i) => i.family === "IPv4" && !i.internal);
      if (x) {
        ip = x.address;
        break;
      }
    }
  }
  const label = (ip || "server").replace(/[^0-9A-Za-z._-]/g, "-");
  try {
    await setSetting("serverIp", { ip: label, at: Date.now() });
  } catch {
    /* ignore */
  }
  return label;
}

export function listBackups(): BackupFile[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => NAME_RE.test(f))
    .map((name) => {
      const st = fs.statSync(path.join(BACKUP_DIR, name));
      return { name, size: st.size, at: st.mtimeMs };
    })
    .sort((a, b) => b.at - a.at);
}

export function pruneBackups(keep: number) {
  for (const b of listBackups().slice(Math.max(1, keep))) fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true });
}

export function deleteBackup(name: string) {
  if (!NAME_RE.test(name)) throw new Error("نام فایل نامعتبر است.");
  fs.rmSync(path.join(BACKUP_DIR, name), { force: true });
}

/** pg_dump → gzip → file. رمز دیتابیس با PGPASSWORD داده می‌شود و در argv نمی‌آید. */
export async function createBackupFile(): Promise<string> {
  const url = new URL(process.env.DATABASE_URL || "");
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const ipLabel = await backupIpLabel();
  const file = path.join(BACKUP_DIR, `${ipLabel}-${stamp}.sql.gz`);

  const child = spawn(
    "pg_dump",
    [
      "-h", url.hostname,
      "-p", url.port || "5432",
      "-U", decodeURIComponent(url.username),
      "-d", url.pathname.slice(1),
      "--no-owner",
      "--no-privileges",
      "--clean",
      "--if-exists",
    ],
    {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let err = "";
  child.stderr.on("data", (d: Buffer) => {
    if (err.length < 4000) err += d.toString();
  });
  const exit = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });

  try {
    const [code] = await Promise.all([
      exit,
      pipeline(child.stdout, zlib.createGzip({ level: 6 }), fs.createWriteStream(file, { mode: 0o600 })),
    ]);
    if (code !== 0) throw new Error(err.trim().split("\n").slice(-3).join(" ") || `pg_dump exit ${code}`);
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
  return file;
}

export async function runBackup(opt: { sendTelegram: boolean; keep: number; reason: string }) {
  const file = await createBackupFile();
  const size = fs.statSync(file).size;
  pruneBackups(opt.keep);

  const name = path.basename(file);
  const mb = (size / 1024 / 1024).toFixed(2);
  let note = "";
  if (opt.sendTelegram) {
    if (size > TG_MAX) {
      note = " (بزرگ‌تر از ۵۰ مگابایت؛ فقط روی سرور ذخیره شد)";
    } else {
      const role = (await getConfig()).role;
      const panel = role === "iran" ? "پورتال" : "بریج";
      const jd = jalaliDateTime(new Date());
      const caption = `بکاپ دیتابیس WinNet - ${panel}\nساعت ${jd.time} - تاریخ ${jd.date}`;
      const r = await sendBackupFile(file, caption);
      note = r.ok ? " و به تلگرام ارسال شد" : ` (ارسال به تلگرام ناموفق: ${r.desc})`;
    }
  }
  // The Telegram file itself is the notification; log the report for the panel only.
  await addEvent("ok", "backup", `بکاپ دیتابیس ساخته شد (${name}, ${mb} MB)${note}`, { telegram: false });
  return { name, size };
}

/**
 * Restore a pg_dump backup file from BACKUP_DIR.
 * A fresh safety backup is taken first; the restored dump must use ON_ERROR_STOP.
 * Caller should re-run schema bootstrap (done here) and apply the Xray config.
 */
export async function restoreBackupFile(name: string, opts?: { safety?: boolean }): Promise<{ safety: string }> {
  if (!NAME_RE.test(name)) throw new Error("نام فایل بکاپ نامعتبر است.");
  const file = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(file)) throw new Error("فایل بکاپ پیدا نشد.");
  const url = new URL(process.env.DATABASE_URL || "");
  // Safety snapshot before touching the live database.
  let safety = "";
  if (opts?.safety !== false) safety = path.basename(await createBackupFile());

  const args = [
    "-h", url.hostname,
    "-p", url.port || "5432",
    "-U", decodeURIComponent(url.username),
    "-d", url.pathname.slice(1),
    "-v", "ON_ERROR_STOP=1",
    "--quiet",
    "--no-psqlrc",
  ];
  const child = spawn("psql", args, {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
    stdio: ["pipe", "ignore", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (d: Buffer) => {
    if (err.length < 4000) err += d.toString();
  });
  const exit = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  try {
    await pipeline(fs.createReadStream(file), zlib.createGunzip(), child.stdin);
  } catch {
    /* psql may close its stdin early on SQL error; exit code/stderr below is authoritative */
  }
  const code = await exit;
  if (code !== 0) {
    throw new Error((err.trim().split("\n").slice(-4).join(" ") || `psql exit ${code}`).slice(0, 500));
  }
  // Restoring an older dump may predate new columns/tables: run idempotent bootstrap again.
  const store = await import("./store");
  store.invalidateSchemaCache();
  await store.ensureSchema();
  return { safety };
}

// ───────────── Restore job (file-based state: the settings table is replaced during restore) ─────────────

export interface RestoreStep {
  key: string;
  title: string;
  status: "pending" | "running" | "ok" | "error";
  detail?: string;
}

export interface RestoreJob {
  id: string;
  name: string;
  source: "server" | "upload";
  status: "running" | "done" | "error";
  steps: RestoreStep[];
  startedAt: number;
  finishedAt?: number;
  error?: string;
  safety?: string;
  admin?: { id: number; username: string; sid: string };
}

const RJOB = `${DIR}/restore-job.json`;
const RG = globalThis as typeof globalThis & { __winnetRestoreBusy?: boolean };

export function getRestoreJob(): RestoreJob | null {
  try {
    return JSON.parse(fs.readFileSync(RJOB, "utf8")) as RestoreJob;
  } catch {
    return null;
  }
}

function writeRestoreJob(job: RestoreJob): void {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(RJOB, JSON.stringify(job), { mode: 0o600 });
}

function setRestoreStep(job: RestoreJob, key: string, status: RestoreStep["status"], detail?: string): void {
  const s = job.steps.find((x) => x.key === key);
  if (s) {
    s.status = status;
    if (detail !== undefined) s.detail = detail.slice(0, 400);
  }
  writeRestoreJob(job);
}

async function runRestoreJob(job: RestoreJob): Promise<void> {
  try {
    setRestoreStep(job, "verify", "running");
    try {
      const file = path.join(BACKUP_DIR, job.name);
      if (!fs.existsSync(file) || fs.statSync(file).size < 16) throw new Error("فایل بکاپ وجود ندارد یا خالی است.");
      const fd = fs.openSync(file, "r");
      const head = Buffer.alloc(2);
      fs.readSync(fd, head, 0, 2, 0);
      fs.closeSync(fd);
      if (head[0] !== 0x1f || head[1] !== 0x8b) throw new Error("فایل بکاپ gzip معتبر نیست.");
      setRestoreStep(job, "verify", "ok", `${(fs.statSync(file).size / 1024 / 1024).toFixed(2)} MB`);
    } catch (e) {
      throw new Error("بررسی فایل: " + (e as Error).message);
    }

    setRestoreStep(job, "safety", "running");
    const safetyPath = await createBackupFile();
    job.safety = path.basename(safetyPath);
    setRestoreStep(job, "safety", "ok", job.safety);

    setRestoreStep(job, "restore", "running");
    await restoreBackupFile(job.name, { safety: false });

    // Keep the current admin session alive: the dump may contain an old wn_sessions table.
    if (job.admin) {
      try {
        const { pool } = await import("@/db");
        const a = await pool.query("select id from wn_admins where username = $1 order by id limit 1", [job.admin.username]);
        if (a.rows[0]) {
          await pool.query(
            `insert into wn_sessions (id, admin_id, ip, user_agent, expires_at) values ($1, $2, '', '', now() + interval '7 days')
             on conflict (id) do update set admin_id = excluded.admin_id, expires_at = excluded.expires_at`,
            [job.admin.sid, a.rows[0].id],
          );
        }
      } catch {
        /* the user can log in again if the admin differs in the restored dump */
      }
    }
    setRestoreStep(job, "restore", "ok");

    setRestoreStep(job, "apply", "running");
    let applyDetail = "";
    try {
      const { applyConfig } = await import("./apply");
      const r = await applyConfig();
      if (!r.ok) applyDetail = "اعمال کانفیگ Xray ناموفق بود؛ از صفحه‌ی سرویس دوباره اعمال کنید.";
    } catch (e) {
      applyDetail = "اعمال کانفیگ Xray ناموفق بود: " + (e as Error).message;
    }
    setRestoreStep(job, "apply", "ok", applyDetail || undefined);

    job.status = "done";
    job.finishedAt = Date.now();
    writeRestoreJob(job);
    await addEvent("warn", "backup", `دیتابیس از بکاپ «${job.name}» بازگردانی شد (بکاپ ایمنی: ${job.safety}).`);
  } catch (e) {
    const key = job.steps.find((s) => s.status === "running")?.key;
    if (key) setRestoreStep(job, key, "error", (e as Error).message);
    job.status = "error";
    job.error = (e as Error).message;
    job.finishedAt = Date.now();
    writeRestoreJob(job);
    await addEvent("error", "backup", "بازگردانی بکاپ ناموفق بود: " + job.error).catch(() => {});
  }
}

export async function startRestoreJob(
  name: string,
  admin?: { id: number; username: string; sid: string },
  source: "server" | "upload" = "server",
): Promise<{ ok: boolean; error?: string }> {
  if (!NAME_RE.test(name)) return { ok: false, error: "نام فایل بکاپ نامعتبر است." };
  if (!fs.existsSync(path.join(BACKUP_DIR, name))) return { ok: false, error: "فایل بکاپ پیدا نشد." };
  if (RG.__winnetRestoreBusy) return { ok: false, error: "یک بازگردانی دیگر در حال اجراست." };
  const prev = getRestoreJob();
  if (prev && prev.status === "running" && Date.now() - prev.startedAt < 15 * 60_000) {
    return { ok: false, error: "یک بازگردانی در حال اجراست؛ صبر کنید تا تمام شود." };
  }
  RG.__winnetRestoreBusy = true;
  const job: RestoreJob = {
    id: randomUUID().slice(0, 8),
    name,
    source,
    status: "running",
    steps: [
      { key: "verify", title: "بررسی فایل بکاپ", status: "pending" },
      { key: "safety", title: "ساخت بکاپ ایمنی از وضعیت فعلی", status: "pending" },
      { key: "restore", title: "بازگردانی دیتابیس", status: "pending" },
      { key: "apply", title: "اعمال کانفیگ Xray", status: "pending" },
    ],
    startedAt: Date.now(),
    admin,
  };
  writeRestoreJob(job);
  void runRestoreJob(job).finally(() => {
    RG.__winnetRestoreBusy = false;
  });
  return { ok: true };
}
