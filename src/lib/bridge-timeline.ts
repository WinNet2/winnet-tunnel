import { notifCategory, type NotifKey } from "./notif-types";

type EventLike = { id: number; level: string; scope: string; message: string; createdAt: Date | string };

export interface BridgeTimelineEvent {
  id: number;
  level: string;
  scope: string;
  message: string;
  at: string;
  category: NotifKey;
}

/** فقط رخدادهای مانیتور/سوئیچ/گزارش بریج، در یک ترتیب زمانی واحد. */
const TIMELINE_SCOPES = new Set(["cdn", "proto", "cleanip", "monitor", "report", "bridge"]);

/**
 * رخدادهای چند بخش را بر اساس نام بریج در یک خط زمانی جمع می‌کند.
 * رویدادهای قدیمی‌تر از تغییر نام بریج قابل اتصال نیستند؛ نام فعلی ملاک است.
 */
export function buildBridgeTimeline(events: EventLike[], bridgeName: string, limit = 40): BridgeTimelineEvent[] {
  if (!bridgeName) return [];
  const needle = `«${bridgeName}»`;
  return events
    .filter((e) => TIMELINE_SCOPES.has(e.scope) && typeof e.message === "string" && e.message.includes(needle))
    .sort((a, b) => b.id - a.id)
    .slice(0, Math.max(0, limit))
    .map((e) => ({
      id: e.id,
      level: e.level,
      scope: e.scope,
      message: e.message,
      at: typeof e.createdAt === "string" ? e.createdAt : e.createdAt.toISOString(),
      category: notifCategory(e.level, e.scope, e.message),
    }));
}
