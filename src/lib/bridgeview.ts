import { bridgeLive } from "./monitor";
import { getBridgeMon } from "./bridgemon";
import { getReportLink, isPortalRevoked } from "./bridgemon";
import { cdnViewOf, getCdnSettings, type CdnSettings } from "./netmon";
import { getProtoSettings, protoViewOf, type ProtoSettings } from "./protomon";
import { getBridgeCleanState, getEffectiveCleanIps, type BridgeCleanState } from "./cleanips";
import { cleanStatesOf, getCleanSwitchInfo, type CleanIpHealth, type CleanSwitchInfo } from "./cleanmon";
import { getConfig, listBridges } from "./store";
import { getBridgeQuota, getNodeQuotaViews } from "./quota";
import type { QuotaView } from "./quota-view";
import { CDNS, CDN_LABEL, PROTOS, type Cdn, type Proto } from "./types";

export interface BridgeProviderView {
  cdn: Cdn;
  label: string;
  enabled: boolean;
  ready: boolean;
  domain: string;
  address: string;
  host: string;
  sni: string;
}

/** وضعیت مانیتور آی‌پی تمیز (فقط روی بریج، برای داشبورد). */
export interface BridgeCleanMonView {
  state: BridgeCleanState;
  health: CleanIpHealth[];
  switchInfo: Partial<Record<Cdn, CleanSwitchInfo>>;
}

export interface BridgeMonView {
  id: string;
  name: string;
  nodeId: string;
  importedAt: string;
  paths: number;
  cdn: {
    autoSwitch: boolean;
    priority: Cdn[];
    override: Cdn[];
    providers: BridgeProviderView[];
    states: ReturnType<typeof cdnViewOf>["states"];
    note: string;
    settings: CdnSettings;
  };
  proto: {
    autoSwitch: boolean;
    active: Proto | null;
    suggest: Proto | null;
    enabled: Proto[];
    /** وضعیت روشن/خاموش همه‌ی پروتکل‌ها برای این بریج */
    flags: Record<Proto, boolean>;
    states: ReturnType<typeof protoViewOf>["states"];
    note: string;
    settings: ProtoSettings;
  };
  /** آی‌پی تمیز فعال هر CDN (برای هر سه پروتکل همان CDN). */
  cleanIps: Record<Cdn, string>;
  /** وضعیت سلامت و سوئیچ مانیتور آی‌پی تمیز؛ فقط در پاسخ خام getBridgesAction روی بریج پر می‌شود. */
  clean?: BridgeCleanMonView;
  /** مصرف و سقف ترافیک این تانل (روی پورتال از آمار لوکیشن، روی بریج از آخرین وضعیت دریافتی از پورتال). */
  quota: QuotaView | null;
  live: boolean;
  /** روی بریج: پورتال گزارش این بریج را رد کرده (لوکیشن حذف شده یا UUID چرخیده). */
  portalRevoked?: boolean;
  portalMessage?: string;
  /** زمان آخرین وضعیت (ms). روی بریج = الان، روی پورتال = زمان دریافت گزارش. */
  reportedAt: number;
}

/** وضعیت همه‌ی بریج‌های این سرور (فقط روی سرور خارج معنی دارد). */
export async function buildBridgeViews(): Promise<BridgeMonView[]> {
  const rows = await listBridges();
  const cfg = await getConfig();
  const portalQuotas = cfg.role === "iran" ? await getNodeQuotaViews(rows.map((b) => b.id)) : {};
  const views: BridgeMonView[] = [];
  for (const b of rows) {
    const m = await getBridgeMon(b.id);
    const cv = cdnViewOf(b.id);
    const pv = protoViewOf(b.id);
    const enabledP = PROTOS.filter((p) => b.cdn.protocols[p].enabled);
    const enabledC = CDNS.filter((c) => b.cdn.providers[c].enabled && !!(b.cdn.providers[c].address || b.cdn.providers[c].domain));
    const flags = Object.fromEntries(PROTOS.map((p) => [p, !!b.cdn.protocols[p].enabled])) as Record<Proto, boolean>;
    const link = getReportLink(b.id);
    const revoked = isPortalRevoked(b.id);
    views.push({
      id: b.id,
      name: b.name,
      nodeId: b.nodeId,
      importedAt: b.importedAt,
      paths: enabledP.length * enabledC.length,
      cdn: {
        autoSwitch: m.cdnAuto,
        priority: m.cdnPriority,
        override: m.cdnOverride,
        providers: CDNS.map((c) => {
          const d = b.cdn.providers[c];
          return {
            cdn: c,
            label: CDN_LABEL[c],
            enabled: d.enabled,
            ready: !!(d.address || d.domain),
            domain: d.domain,
            address: d.address,
            host: d.host,
            sni: d.sni,
          };
        }),
        states: cv.states,
        note: cv.note,
        settings: await getCdnSettings(b.id),
      },
      proto: {
        autoSwitch: m.protoAuto,
        active: m.protoActive,
        suggest: m.protoSuggest,
        enabled: enabledP,
        flags,
        states: pv.states,
        note: pv.note,
        settings: await getProtoSettings(b.id),
      },
      cleanIps: await getEffectiveCleanIps(b.id),
      quota: cfg.role === "iran" ? portalQuotas[b.id] ?? null : await getBridgeQuota(b.id),
      live: !!bridgeLive(b.id) && !revoked,
      portalRevoked: revoked,
      portalMessage: revoked ? link?.message : undefined,
      reportedAt: Date.now(),
    });
  }
  return views;
}
