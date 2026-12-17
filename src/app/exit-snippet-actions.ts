"use server";

import { assertAdmin } from "@/lib/auth";
import { getConfig } from "@/lib/store";
import { listExits } from "@/lib/proxies";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T };

/** JSON اوتباند SOCKS برای استفاده در پنل‌های دیگر روی همین سرور (مثل 3x-ui) */
export async function exitSnippetAction(id: string): Promise<Res<{ json: string }>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: false, error: "این بخش فقط روی سرور خارج (بریج) است." };
  const row = (await listExits()).find((e) => e.id === id);
  if (!row) return { ok: false, error: "خروجی پیدا نشد." };
  const tag = `exit-${row.name.replace(/[^a-zA-Z0-9_-]/g, "") || row.id}`;
  const json = JSON.stringify(
    {
      tag,
      protocol: "socks",
      settings: { servers: [{ address: "127.0.0.1", port: row.socksPort }] },
    },
    null,
    2,
  );
  return { ok: true, data: { json } };
}
