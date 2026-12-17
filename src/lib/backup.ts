import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pipeline } from "node:stream/promises";
import { addEvent } from "./store";
import { sendBackupFile } from "./telegram";
import { DIR } from "./system";
import type { BackupFile } from "./maintenance-types";

export const BACKUP_DIR = `${DIR}/backups`;
const PREFIX = "winnet-db-";
const TG_MAX = 49 * 1024 * 1024;
const NAME_RE = /^winnet-db-[0-9T-]+\.sql\.gz$/;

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
  const file = path.join(BACKUP_DIR, `${PREFIX}${stamp}.sql.gz`);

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
      const r = await sendBackupFile(file, `بکاپ دیتابیس WinNet · ${opt.reason}\n${name}\n${mb} MB`);
      note = r.ok ? " و به تلگرام ارسال شد" : ` (ارسال به تلگرام ناموفق: ${r.desc})`;
    }
  }
  await addEvent("ok", "backup", `بکاپ دیتابیس ساخته شد (${name}, ${mb} MB)${note}`);
  return { name, size };
}
