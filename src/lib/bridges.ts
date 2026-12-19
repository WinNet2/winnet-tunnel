import { listBridges } from "./store";
import { getEffectiveCleanIps } from "./cleanips";
import { getBridgeQuota } from "./quota";
import type { Config } from "./types";
import type { BridgeView } from "./xray";

/** بریج‌های این سرور؛ اگر جدول خالی بود و بریج قدیمی در تنظیمات هست، همان استفاده می‌شود. */
export async function loadBridgeViews(cfg: Config): Promise<BridgeView[]> {
  const rows = await listBridges();
  if (rows.length) {
    const out: BridgeView[] = [];
    for (const b of rows) {
      const cleanIps = await getEffectiveCleanIps(b.id);
      const quota = await getBridgeQuota(b.id);
      out.push({ id: b.id, name: b.name, uuid: b.uuid, cdn: b.cdn, cleanIps, quotaBlocked: quota?.level === 2 });
    }
    return out;
  }
  if (cfg.bridge) {
    return [
      {
        id: cfg.bridge.nodeId.slice(0, 8),
        name: cfg.bridge.name,
        uuid: cfg.bridge.uuid,
        cdn: {
          providers: cfg.cdn.providers,
          protocols: cfg.cdn.protocols,
          fingerprint: cfg.cdn.fingerprint,
          xhttpMode: cfg.cdn.xhttpMode,
        },
      },
    ];
  }
  return [];
}
