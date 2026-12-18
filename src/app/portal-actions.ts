"use server";

import { assertAdmin } from "@/lib/auth";
import { getConfig } from "@/lib/store";
import { activeProtos, connectAddress, sniOf } from "@/lib/xray";
import { probeEndpoint } from "@/lib/netmon";
import { getTunnelUse } from "@/lib/monitor";
import { CDNS, CDN_LABEL, PROTOS, type Cdn, type Proto } from "@/lib/types";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T };

export interface PortalCdnRow {
  cdn: Cdn;
  label: string;
  enabled: boolean;
  addr: string;
  sni: string;
  ok: boolean | null;
  down: boolean;
  blocked: boolean;
  code: number;
  latencyMs: number | null;
  checkedAt: number | null;
}

export interface PortalProtoRow {
  proto: Proto;
  port: number;
  enabled: boolean;
  inUse: boolean;
  ok: boolean | null;
  blocked: boolean;
  code: number;
  latencyMs: number | null;
  checkedAt: number | null;
}

export interface PortalData {
  live: boolean;
  role: "iran" | "kharej";
  cdn: PortalCdnRow[];
  proto: PortalProtoRow[];
  note: string;
}

interface CdnSt {
  ok: boolean | null;
  down: boolean;
  blocked: boolean;
  code: number;
  latencyMs: number | null;
  fails: number;
  oks: number;
  checkedAt: number;
}
interface ProtoSt {
  ok: boolean | null;
  blocked: boolean;
  code: number;
  latencyMs: number | null;
  checkedAt: number;
}

const FAIL_TO_DOWN = 2;
const OK_TO_UP = 3;
const TTL = 20_000;

const G = globalThis as typeof globalThis & {
  __winnetPortalMon?: { cdn: Map<Cdn, CdnSt>; proto: Map<Proto, ProtoSt>; at: number; busy: boolean; note: string };
};
const S = (G.__winnetPortalMon ??= { cdn: new Map(), proto: new Map(), at: 0, busy: false, note: "" });

const names = (list: Cdn[]) => list.map((c) => CDN_LABEL[c]).join("، ");

/** ارزیابی پورتال: فقط تست و ثبت وضعیت، هیچ سوئیچ یا تغییر تنظیمی انجام نمی‌شود. */
async function measure() {
  const cfg = await getConfig();
  if (cfg.role !== "iran") return;
  if (S.busy || Date.now() - S.at < TTL) return;
  S.busy = true;
  try {
    const protos = activeProtos(cfg);
    const provs = CDNS.filter((c) => cfg.cdn.providers[c].enabled && !!connectAddress(cfg.cdn.providers[c]) && !!sniOf(cfg.cdn.providers[c]));
    const p0 = protos[0];

    if (p0) {
      const { port, path } = cfg.cdn.protocols[p0];
      await Promise.all(
        provs.map(async (c) => {
          const r = await probeEndpoint(cfg.cdn.providers[c], p0, port, path);
          const prev = S.cdn.get(c);
          if (r.blocked) {
            S.cdn.set(c, { ok: null, down: prev?.down ?? false, blocked: true, code: r.code, latencyMs: null, fails: prev?.fails ?? 0, oks: prev?.oks ?? 0, checkedAt: Date.now() });
            return;
          }
          const fails = r.ok ? 0 : (prev?.fails ?? 0) + 1;
          const oks = r.ok ? (prev?.oks ?? 0) + 1 : 0;
          let down = prev?.down ?? false;
          if (!down && fails >= FAIL_TO_DOWN) down = true;
          else if (down && oks >= OK_TO_UP) down = false;
          S.cdn.set(c, { ok: r.ok, down, blocked: false, code: r.code, latencyMs: r.ms, fails, oks, checkedAt: Date.now() });
        }),
      );
    }

    const c0 = provs.find((c) => !S.cdn.get(c)?.down) ?? provs[0];
    if (c0) {
      await Promise.all(
        protos.map(async (p) => {
          const { port, path } = cfg.cdn.protocols[p];
          const r = await probeEndpoint(cfg.cdn.providers[c0], p, port, path);
          S.proto.set(p, { ok: r.blocked ? null : r.ok, blocked: r.blocked, code: r.code, latencyMs: r.blocked ? null : r.ms, checkedAt: Date.now() });
        }),
      );
    }

    const downCdn = provs.filter((c) => S.cdn.get(c)?.down);
    const blockedCdn = provs.filter((c) => S.cdn.get(c)?.blocked);
    S.note = blockedCdn.length
      ? `${names(blockedCdn)} به تست‌ها چالش امنیتی (cf-mitigated) می‌دهد؛ وضعیت واقعی قابل تشخیص نیست.`
      : downCdn.length
        ? `${names(downCdn)} قطع است؛ ${provs.length - downCdn.length} CDN سالم باقی مانده است.`
        : provs.length
          ? `همه‌ی CDNهای فعال (${names(provs)}) سالم‌اند.`
          : "CDN فعالی با دامنه و Address ندارید.";
    S.at = Date.now();
  } catch {
    /* next request */
  } finally {
    S.busy = false;
  }
}

export async function getPortalAction(): Promise<Res<PortalData>> {
  await assertAdmin();
  await measure();
  const cfg = await getConfig();
  const inUse = getTunnelUse();
  const enabledProtos = activeProtos(cfg);

  return {
    ok: true,
    data: {
      live: cfg.role === "iran",
      role: cfg.role,
      cdn: CDNS.map((c: Cdn) => {
        const d = cfg.cdn.providers[c];
        const s = S.cdn.get(c);
        return {
          cdn: c,
          label: CDN_LABEL[c],
          enabled: d.enabled && !!connectAddress(d),
          addr: connectAddress(d) || "—",
          sni: sniOf(d) || "—",
          ok: s?.ok ?? null,
          down: !!s?.down,
          blocked: !!s?.blocked,
          code: s?.code ?? 0,
          latencyMs: s?.latencyMs ?? null,
          checkedAt: s?.checkedAt ?? null,
        };
      }),
      proto: PROTOS.filter((p: Proto) => enabledProtos.includes(p)).map((p: Proto) => {
        const s = S.proto.get(p);
        return {
          proto: p,
          port: cfg.cdn.protocols[p].port,
          enabled: true,
          inUse: inUse.includes(p),
          ok: s?.ok ?? null,
          blocked: !!s?.blocked,
          code: s?.code ?? 0,
          latencyMs: s?.latencyMs ?? null,
          checkedAt: s?.checkedAt ?? null,
        };
      }),
      note: S.note,
    },
  };
}
