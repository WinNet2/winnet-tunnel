import fs from "node:fs";
import path from "node:path";
import { currentAdmin } from "@/lib/auth";
import { BACKUP_DIR } from "@/lib/backup";

export const dynamic = "force-dynamic";

const MAX_BYTES = 200 * 1024 * 1024;

/** Admin-only chunk upload for a Telegram-saved backup file. Returns the stored backup name. */
export async function POST(req: Request) {
  const me = await currentAdmin();
  if (!me) return Response.json({ ok: false, error: "نشست نامعتبر است." }, { status: 401 });
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BYTES) return Response.json({ ok: false, error: "حجم فایل بیشتر از حد مجاز است." }, { status: 413 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ ok: false, error: "فایل ارسال نشد." }, { status: 400 });
    if (file.size <= 0) return Response.json({ ok: false, error: "فایل خالی است." }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ ok: false, error: "حجم فایل بیشتر از حد مجاز است." }, { status: 413 });
    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length < 16 || buf[0] !== 0x1f || buf[1] !== 0x8b) {
      return Response.json({ ok: false, error: "فایل باید بکاپ gzip دیتابیس (.sql.gz) باشد." }, { status: 400 });
    }
    fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
    let name = `winnet-db-upload-${stamp}.sql.gz`;
    for (let i = 1; fs.existsSync(path.join(BACKUP_DIR, name)); i++) name = `winnet-db-upload-${stamp}-${i}.sql.gz`;
    fs.writeFileSync(path.join(BACKUP_DIR, name), buf, { mode: 0o600 });
    return Response.json({ ok: true, name, size: buf.length });
  } catch (e) {
    return Response.json({ ok: false, error: "دریافت فایل ناموفق بود." }, { status: 400 });
  }
}
