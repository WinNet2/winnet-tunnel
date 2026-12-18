"use server";

import { assertAdmin } from "@/lib/auth";
import { PANEL_SERVICE, getSslInfo, issueSsl, savePanelPath, savePanelPort, type SslInfo } from "@/lib/ssl";
import { addEvent } from "@/lib/store";
import { sh } from "@/lib/system";

type Res = { ok: boolean; error?: string; data?: SslInfo; log?: string };

function restartPanelSoon() {
  if (process.platform !== "linux") return;
  void sh(`setsid bash -c 'sleep 2; systemctl restart ${PANEL_SERVICE}' >/dev/null 2>&1 </dev/null &`, 5000);
}

/** ورودی خالی یا 0 = پورت تصادفی بین 20000 و 60000 */
export async function savePanelPortAction(port: number | string): Promise<Res> {
  await assertAdmin();
  const r = await savePanelPort(port);
  if (!r.ok) return { ok: false, error: r.error };
  await addEvent("info", "panel", `پورت پنل روی ${r.port} تنظیم شد`);
  return { ok: true, data: await getSslInfo() };
}

/** ورودی خالی = پچ تصادفی */
export async function savePanelPathAction(path: string): Promise<Res> {
  await assertAdmin();
  const r = savePanelPath(path);
  if (!r.ok) return { ok: false, error: r.error };
  await addEvent("info", "panel", "پچ ورود به پنل تغییر کرد");
  restartPanelSoon();
  return { ok: true, data: await getSslInfo() };
}

export async function randomPanelPathAction(): Promise<Res> {
  await assertAdmin();
  const r = savePanelPath("");
  if (!r.ok) return { ok: false, error: r.error };
  await addEvent("info", "panel", "پچ تصادفی جدید برای پنل ساخته شد");
  restartPanelSoon();
  return { ok: true, data: await getSslInfo() };
}

export async function issueSslAction(host: string): Promise<Res> {
  await assertAdmin();
  const r = await issueSsl(String(host ?? ""));
  if (!r.ok) {
    await addEvent("error", "panel", "صدور گواهی ناموفق بود");
    return { ok: false, error: r.error, log: r.log };
  }
  await addEvent("ok", "panel", "گواهی معتبر پنل صادر شد");
  restartPanelSoon();
  return { ok: true, log: r.log, data: await getSslInfo() };
}
