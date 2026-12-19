// Shared quota types and pure helpers (safe for both server and client).

export const QUOTA_GB = 1024 ** 3;
export type QuotaLevel = 0 | 1 | 2;

export interface QuotaView {
  name: string;
  usedBytes: number;
  limitGb: number;
  /** 0..100, or null when the location is unlimited. */
  pct: number | null;
  level: QuotaLevel;
}

/** 0 = below 80%, 1 = warning, 2 = limit reached. limitGb <= 0 means unlimited. */
export function quotaLevel(used: number, limitGb: number): QuotaLevel {
  if (!limitGb || limitGb <= 0) return 0;
  const limit = limitGb * QUOTA_GB;
  if (used >= limit) return 2;
  if (used >= limit * 0.8) return 1;
  return 0;
}

export function quotaPercent(used: number, limitGb: number): number | null {
  if (!limitGb || limitGb <= 0 || !Number.isFinite(used) || !Number.isFinite(limitGb)) return null;
  return Math.min(100, Math.max(0, (used / (limitGb * QUOTA_GB)) * 100));
}

export function formatQuotaBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 2 : 0)} ${units[i]}`;
}

export function makeQuotaView(name: string, usedBytes: number, limitGb: number): QuotaView {
  const used = Number.isFinite(Number(usedBytes)) ? Math.max(0, Number(usedBytes)) : 0;
  const limit = Number.isFinite(Number(limitGb)) ? Math.max(0, Math.round(Number(limitGb))) : 0;
  return {
    name: String(name ?? "").slice(0, 200),
    usedBytes: used,
    limitGb: limit,
    pct: quotaPercent(used, limit),
    level: quotaLevel(used, limit),
  };
}

export function normalizeQuotaView(raw: unknown): QuotaView | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const used = Number(o.usedBytes);
  const limit = Number(o.limitGb);
  if (!Number.isFinite(used) || !Number.isFinite(limit)) return null;
  return makeQuotaView(typeof o.name === "string" ? o.name : "", used, limit);
}

/** Threshold levels crossed when moving from one quota level to another. */
export function crossedQuotaLevels(from: number, to: number): (1 | 2)[] {
  const before = Math.max(0, Math.min(2, Math.floor(Number(from) || 0)));
  const after = Math.max(0, Math.min(2, Math.floor(Number(to) || 0)));
  const out: (1 | 2)[] = [];
  if (before < 1 && after >= 1) out.push(1);
  if (before < 2 && after >= 2) out.push(2);
  return out;
}

export function crossedQuotaLevelsBetween(prev: QuotaView | null | undefined, next: QuotaView | null | undefined): (1 | 2)[] {
  return crossedQuotaLevels(prev?.level ?? 0, next?.level ?? 0);
}
