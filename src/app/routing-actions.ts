"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { applyConfig, type Msg } from "@/lib/apply";
import { getConfig, listBridges, outTrafficTotals } from "@/lib/store";
import { getOutboundRate } from "@/lib/monitor";
import { getRouting, saveRouting } from "@/lib/routing-store";
import { listExits, type ExitRow } from "@/lib/proxies";
import { loadBal, normalizeBalancers, xrayBalancers, balTag } from "@/lib/balancer";
import { DIRECT_VALUE, STRATEGY_LABEL, WARP_MASQUE_TAG, WARP_MASQUE_VALUE, exitOutTag, exitValue, type RoutingRule } from "@/lib/routing";
import { getWarpMasqueState } from "@/lib/warp";
import { bridgeTag, bridgeProviders, bridgeProtos } from "@/lib/xray";
import { CDNS } from "@/lib/types";

type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: Msg[] };
const fail = (error: string): Res<never> => ({ ok: false, error });

export interface InboundGroup {
  key: string;
  label: string;
  tags: string[];
}

export interface RoutingData {
  role: "iran" | "kharej";
  inboundGroups: InboundGroup[];
  outbounds: { value: string; label: string; enabled: boolean }[];
  rules: RoutingRule[];
}

export interface OutboundsData {
  role: "iran" | "kharej";
  bridgeOutbounds: {
    tag: string;
    label: string;
    detail: string;
    enabled: boolean;
    traffic: OutboundTraffic;
  }[];
}

export interface OutboundTraffic {
  up: number;
  down: number;
  rateUp: number;
  rateDown: number;
  /** برای بالانسرها: جمع ترافیک اعضا (ترافیک مشترک ممکن است در دو بالانسر شمرده شود). */
  aggregated?: boolean;
}

const kindLabel = (e: ExitRow) => `${e.kind === "tor" ? "Tor" : "Psiphon"} · ${e.name}${e.region ? ` (${e.region})` : ""}`;

/** بالانسرها و مجموعه‌ی بالانسرهایی که حداقل یک عضو فعال دارند (قابل استفاده در Xray). */
async function balancerState() {
  const [exits, store] = await Promise.all([listExits(), loadBal()]);
  const bals = normalizeBalancers(store.list, exits);
  const usable = new Set(xrayBalancers(bals, exits).map((x) => x.tag));
  return { exits, bals, usable };
}

/** هر بریج یک گروه ورودی؛ نام گروه = نام واقعی بریج. */
async function groupsOf(cfg: Awaited<ReturnType<typeof getConfig>>): Promise<InboundGroup[]> {
  if (cfg.role !== "kharej") return [];
  const rows = await listBridges();
  return rows
    .map((b) => {
      const tags = CDNS.flatMap((c) =>
        bridgeProviders(b.cdn).includes(c) ? bridgeProtos(b.cdn).map((p) => bridgeTag(b.id, c, p)) : [],
      );
      return { key: b.id, label: b.name, tags };
    })
    .filter((g) => g.tags.length > 0);
}

async function routingData(): Promise<RoutingData> {
  const [cfg, rules, st, warp] = await Promise.all([getConfig(), getRouting(), balancerState(), getWarpMasqueState()]);
  return {
    role: cfg.role,
    inboundGroups: await groupsOf(cfg),
    outbounds: [
      { value: DIRECT_VALUE, label: "Direct · خروجی همین سرور", enabled: true },
      ...st.bals.map((b) => ({
        value: exitValue(`bal-${b.id}`),
        label: `بالانسر · ${b.name} (${STRATEGY_LABEL[b.strategy]})`,
        enabled: st.usable.has(balTag(b.id)),
      })),
      ...st.exits.map((e) => ({ value: exitValue(e.id), label: kindLabel(e), enabled: e.enabled })),
      ...(warp.outbound ? [{ value: WARP_MASQUE_VALUE, label: "WARP over MASQUE", enabled: true }] : []),
    ],
    rules,
  };
}

export async function getRoutingAction(): Promise<Res<RoutingData>> {
  await assertAdmin();
  return { ok: true, data: await routingData() };
}

export type RoutingRuleInput = {
  name: string;
  inbound: string[];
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
};

export async function saveRoutingAction(input: RoutingRuleInput[]): Promise<Res<RoutingData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return fail("این بخش فقط روی سرور خارج (بریج) است.");
  if (!Array.isArray(input) || input.length > 50) return fail("تعداد قانون‌ها معتبر نیست.");

  const inOk = new Set((await groupsOf(cfg)).flatMap((g) => g.tags));
  const st = await balancerState();
  const outOk = new Set<string>([
    DIRECT_VALUE,
    ...st.bals.filter((b) => st.usable.has(balTag(b.id))).map((b) => exitValue(`bal-${b.id}`)),
    ...st.exits.filter((e) => e.enabled).map((e) => exitValue(e.id)),
  ]);
  if ((await getWarpMasqueState()).outbound) outOk.add(WARP_MASQUE_VALUE);

  const rules: RoutingRule[] = [];
  const s = (v: unknown, max = 600) => String(v ?? "").trim().slice(0, max);
  for (let i = 0; i < input.length; i++) {
    const r = input[i];
    const inbound = (r.inbound ?? []).filter((t) => inOk.has(t));
    if (!outOk.has(r.outbound)) return fail(`قانون ${i + 1}: اوتباند انتخابی نامعتبر یا خاموش است.`);
    const network = s(r.network, 16).toLowerCase().replace(/\s+/g, "");
    if (network && !["tcp", "udp", "tcp,udp", "udp,tcp"].includes(network)) return fail(`قانون ${i + 1}: Network نامعتبر است.`);
    rules.push({
      id: randomUUID().slice(0, 8),
      name: s(r.name, 40) || `قانون ${i + 1}`,
      inbound,
      outbound: r.outbound,
      ...(r.enabled === false ? { enabled: false } : {}),
      sourceIP: s(r.sourceIP),
      sourcePort: s(r.sourcePort),
      vlessRoute: s(r.vlessRoute),
      network,
      protocol: s(r.protocol),
      attrs: s(r.attrs),
      ip: s(r.ip),
      domain: s(r.domain),
      user: s(r.user),
      port: s(r.port),
    });
  }

  await saveRouting(rules);
  const ap = await applyConfig();
  revalidatePath("/routing");
  return {
    ok: ap.ok,
    error: ap.ok ? undefined : "اعمال ناموفق",
    msgs: ap.msgs,
    data: await routingData(),
  };
}

export async function getOutboundsAction(): Promise<Res<OutboundsData>> {
  await assertAdmin();
  const cfg = await getConfig();
  if (cfg.role !== "kharej") return { ok: true, data: { role: cfg.role, bridgeOutbounds: [] } };
  const [st, warp, totals] = await Promise.all([balancerState(), getWarpMasqueState(), outTrafficTotals()]);
  const exactTraffic = (tag: string): OutboundTraffic => {
    const t = totals[tag] ?? { up: 0, down: 0 };
    const rate = getOutboundRate(tag);
    return { up: t.up, down: t.down, rateUp: rate.up, rateDown: rate.down };
  };
  const memberTraffic = (ids: string[]): OutboundTraffic => {
    const out: OutboundTraffic = { up: 0, down: 0, rateUp: 0, rateDown: 0, aggregated: true };
    for (const id of ids) {
      const t = exactTraffic(exitOutTag(id));
      out.up += t.up;
      out.down += t.down;
      out.rateUp += t.rateUp;
      out.rateDown += t.rateDown;
    }
    return out;
  };
  return {
    ok: true,
    data: {
      role: cfg.role,
      bridgeOutbounds: [
        { tag: "exit", label: "Direct", detail: "خروجی مستقیم همین سرور", enabled: true, traffic: exactTraffic("exit") },
        ...st.exits.map((e) => ({
          tag: `exit-${e.id}`,
          label: kindLabel(e),
          detail: `SOCKS 127.0.0.1:${e.socksPort}`,
          enabled: e.enabled,
          traffic: exactTraffic(exitOutTag(e.id)),
        })),
        ...st.bals.map((b) => ({
          tag: balTag(b.id),
          label: `بالانسر · ${b.name}`,
          detail: `${STRATEGY_LABEL[b.strategy]}${b.fallback ? " · با فالبک" : ""}`,
          enabled: st.usable.has(balTag(b.id)),
          traffic: memberTraffic(b.members),
        })),
        ...(warp.outbound ? [{ tag: WARP_MASQUE_TAG, label: "WARP over MASQUE", detail: "Cloudflare WARP · MASQUE (HTTP/3)", enabled: true, traffic: exactTraffic(WARP_MASQUE_TAG) }] : []),
      ],
    },
  };
}
