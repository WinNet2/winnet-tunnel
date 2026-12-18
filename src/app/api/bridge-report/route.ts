import { getConfig, listNodes } from "@/lib/store";
import { desiredFor, saveReport, tokenOk } from "@/lib/bridgereport";
import type { BridgeMonView } from "@/lib/bridgeview";

export const dynamic = "force-dynamic";

const MAX_BYTES = 256 * 1024;

/** دریافت گزارش وضعیت از بریج‌ها و پاسخ با تنظیم مطلوب همان بریج. احراز هویت با uuid نود؛ بدون نشست مدیر. */
export async function POST(req: Request) {
  try {
    const cfg = await getConfig();
    if (cfg.role !== "iran") return Response.json({ ok: false }, { status: 404 });

    const text = await req.text();
    if (text.length > MAX_BYTES) return Response.json({ ok: false }, { status: 413 });

    const j = JSON.parse(text) as { nodeId?: unknown; token?: unknown; bridges?: unknown };
    const nodeId = typeof j.nodeId === "string" ? j.nodeId : "";
    const token = typeof j.token === "string" ? j.token : "";
    const node = (await listNodes()).find((n) => n.id === nodeId);
    if (!node || !tokenOk(node.uuid, token)) return Response.json({ ok: false }, { status: 403 });

    if (!Array.isArray(j.bridges) || j.bridges.length > 4) return Response.json({ ok: false }, { status: 400 });
    const bridges = j.bridges
      .filter((b): b is BridgeMonView => !!b && typeof b === "object" && typeof (b as BridgeMonView).id === "string")
      .slice(0, 4);

    saveReport(nodeId, bridges);
    const desired = await desiredFor(nodeId);
    return Response.json({ ok: true, desired });
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
}
