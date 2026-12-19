/** ثابت‌ها و تایپ‌های مشترک Routing/Outbounds/تست پینگ. بدون وابستگی به DB تا در کلاینت هم import شود. */
export const BRIDGE_SOCKS_TAG = "bridge-socks";
export const BRIDGE_SOCKS_PORT = 10800;
export const DIRECT_VALUE = "direct";
/** اوتباند مستقیم همین سرور */
export const DEFAULT_OUT_TAG = "exit";
/** مقدار مقصد برای «خروجی فعال مانیتور» */
export const ACTIVE_VALUE = "exit:active";
export const ACTIVE_OUT_TAG = "exit-active";
export const WARP_MASQUE_TAG = "warp-masque";
export const WARP_MASQUE_VALUE = "warp-masque";

export const exitValue = (id: string) => `exit:${id}`;
export const exitOutTag = (id: string) => `exit-${id}`;

/** تگ‌های اوتباندی که آمار عبور واقعی‌شان در Xray ثبت می‌شود. */
export function isOutboundTrafficTag(tag: string): boolean {
  return tag === DEFAULT_OUT_TAG || tag === ACTIVE_OUT_TAG || tag === WARP_MASQUE_TAG || tag.startsWith("exit-");
}

export const PING_MODES = ["tcp", "http", "real"] as const;
export type PingMode = (typeof PING_MODES)[number];
export const PING_LABEL: Record<PingMode, string> = {
  tcp: "TCP",
  http: "HTTP",
  real: "Real delay",
};

/** استراتژی‌های بالانسر؛ مقدارها همان نام‌های Xray هستند. */
export const STRATEGIES = ["random", "roundRobin", "leastPing", "leastLoad"] as const;
export type Strategy = (typeof STRATEGIES)[number];
export const STRATEGY_LABEL: Record<Strategy, string> = {
  random: "Random",
  roundRobin: "Round robin",
  leastPing: "Least ping",
  leastLoad: "Least load",
};

export interface RoutingRule {
  id: string;
  name: string;
  /** تگ‌های اینباند: تگ‌های ریورس بریج یا BRIDGE_SOCKS_TAG. خالی = همه‌ی اینباندهای بریج */
  inbound: string[];
  /** "direct" | "exit:active" | "exit:<id>" | "exit:bal-<balancerId>" | "warp-masque" */
  outbound: string;
  enabled?: boolean;
  sourceIP?: string;
  sourcePort?: string;
  vlessRoute?: string;
  network?: string;
  protocol?: string;
  attrs?: string;
  ip?: string;
  domain?: string;
  user?: string;
  port?: string;
}

export interface ExitOutbound {
  id: string;
  socksPort: number;
  /** اگر false باشد، در routing به آن ارجاع داده نمی‌شود (فقط outbound در کانفیگ می‌ماند برای observatory) */
  enabled: boolean;
}

export interface BridgeExtras {
  exits: ExitOutbound[];
  routing: RoutingRule[];
  /** پورت SOCKS خروجی فعال مانیتور؛ null یعنی هیچ خروجی سالمی انتخاب نشده */
  activeSocksPort: number | null;
  /** WARP over MASQUE outbound (from warp-masque account) when added. */
  warpMasque?: Record<string, unknown> | null;
}

/** مقدار اوتباند را به تگ واقعی Xray تبدیل می‌کند. */
export function outTagOf(value: string): string | null {
  if (value === DIRECT_VALUE) return DEFAULT_OUT_TAG;
  if (value === ACTIVE_VALUE) return ACTIVE_OUT_TAG;
  if (value === WARP_MASQUE_VALUE) return WARP_MASQUE_TAG;
  if (value.startsWith("exit:")) return exitOutTag(value.slice(5));
  return null;
}
