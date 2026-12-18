import os from "node:os";
import type { HeaderUptime } from "./header-status";
import { serviceInfo } from "./system";

/** Uptime of Xray service and OS for the app header and dashboard. */
export async function getHeaderUptime(): Promise<HeaderUptime> {
  const osSec = Math.max(0, Math.floor(os.uptime()));
  try {
    const info = await serviceInfo();
    const xraySec = info.live && info.active && info.startedAt
      ? Math.max(0, Math.floor((Date.now() - info.startedAt) / 1000))
      : null;
    return { xraySec, osSec };
  }
  catch {
    return { xraySec: null, osSec };
  }
}
