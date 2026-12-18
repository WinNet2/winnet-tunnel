import { addEvent, getSetting, listNodes, setSetting, trafficTotals } from "./store";

const GB = 1024 ** 3;

export type QuotaLevel = 0 | 1 | 2;

/** 0 = below 80%, 1 = warning, 2 = limit reached. limitGb <= 0 means unlimited. */
export function quotaLevel(used: number, limitGb: number): QuotaLevel {
  if (!limitGb || limitGb <= 0) return 0;
  const limit = limitGb * GB;
  if (used >= limit) return 2;
  if (used >= limit * 0.8) return 1;
  return 0;
}

export function formatQuotaBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 2 : 0)} ${units[i]}`;
}

export async function resetQuotaState(id: string): Promise<void> {
  const st = await getSetting<Record<string, number>>("quotaState", {});
  if (id in st) {
    const next = { ...st };
    delete next[id];
    await setSetting("quotaState", next);
  }
}

/** Compare total traffic (up+down) with each location's cap and raise a one-shot alert. */
export async function checkQuotas(): Promise<void> {
  const [nodes, tr, stored] = await Promise.all([listNodes(), trafficTotals(), getSetting<Record<string, number>>("quotaState", {})]);
  const st: Record<string, number> = { ...(stored && typeof stored === "object" ? stored : {}) };
  let changed = false;
  const ids = new Set(nodes.map((n) => n.id));
  for (const k of Object.keys(st)) {
    if (!ids.has(k)) {
      delete st[k];
      changed = true;
    }
  }
  for (const n of nodes) {
    const limitGb = Number(n.trafficLimitGb) || 0;
    if (limitGb <= 0) {
      if (st[n.id]) {
        delete st[n.id];
        changed = true;
      }
      continue;
    }
    const t = tr[n.id] ?? { up: 0, down: 0 };
    const used = (Number(t.up) || 0) + (Number(t.down) || 0);
    const lvl = quotaLevel(used, limitGb);
    const prev = Number(st[n.id] ?? 0);
    if (lvl > prev) {
      const human = `${formatQuotaBytes(used)} / ${limitGb} GB`;
      if (lvl === 1) {
        await addEvent("warn", "quota", `لوکیشن «${n.name}» به ۸۰٪ سقف ترافیک رسید (${human}).`);
      } else {
        await addEvent("warn", "quota", `سقف ترافیک لوکیشن «${n.name}» پر شد (${human}). برای ادامه، سقف را افزایش دهید یا شمارنده را صفر کنید.`);
      }
    }
    if (lvl !== prev) {
      st[n.id] = lvl;
      changed = true;
    }
  }
  if (changed) await setSetting("quotaState", st);
}
