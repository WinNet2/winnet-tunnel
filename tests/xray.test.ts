import { describe, expect, it } from "vitest";
import { buildXrayConfig, bridgeTag, type BridgeView } from "@/lib/xray";
import { defaultConfig, type Config, type ForwardRow, type NodeRow } from "@/lib/types";

interface InboundShape {
  tag: string;
  listen?: string;
  port?: number;
  protocol?: string;
  settings?: { clients?: { id: string; email: string }[] };
}
interface Shape {
  inbounds: InboundShape[];
  outbounds: { tag: string; protocol?: string; settings?: { address?: string } }[];
  routing: { rules: Record<string, unknown>[]; balancers?: Record<string, unknown>[] };
}

function makeNode(patch: Partial<NodeRow> = {}): NodeRow {
  return {
    id: "n1",
    name: "Germany",
    ip: "1.2.3.4",
    uuid: "11111111-1111-4111-8111-111111111111",
    socksPort: 10810,
    enabled: true,
    note: "",
    trafficLimitGb: 0,
    ...patch,
  };
}

function iranCfg(): Config {
  const c = defaultConfig();
  c.cdn.providers.cloudflare.domain = "tun.example.com";
  return c;
}

describe("buildXrayConfig — portal (Iran)", () => {
  it("creates the tunnel inbound, a localhost SOCKS inbound and routes it to the reverse portal tag", () => {
    const out = buildXrayConfig(iranCfg(), [makeNode()], [], "/etc/winnet-tunnel") as unknown as Shape;
    const tags = out.inbounds.map((i) => i.tag);
    expect(tags).toContain("tunnel-ws");
    expect(tags).toContain("loc-n1");
    const loc = out.inbounds.find((i) => i.tag === "loc-n1")!;
    expect(loc.listen).toBe("127.0.0.1");
    expect(loc.port).toBe(10810);
    expect(loc.protocol).toBe("socks");
    const tunnel = out.inbounds.find((i) => i.tag === "tunnel-ws")!;
    expect(tunnel.settings?.clients?.[0]).toMatchObject({ id: makeNode().uuid, email: "n1" });
    expect(out.routing.rules).toContainEqual({ type: "field", inboundTag: ["loc-n1"], outboundTag: "portal-n1" });
    expect(out.outbounds[0].tag).toBe("block");
  });

  it("keeps the client for a disabled node but removes its SOCKS inbound and routing rule", () => {
    const out = buildXrayConfig(iranCfg(), [makeNode({ enabled: false })], [], "/etc/winnet-tunnel") as unknown as Shape;
    expect(out.inbounds.some((i) => i.tag === "loc-n1")).toBe(false);
    expect(out.inbounds.find((i) => i.tag === "tunnel-ws")?.settings?.clients?.length).toBe(1);
    expect(out.routing.rules.some((r) => JSON.stringify(r).includes("loc-n1"))).toBe(false);
  });

  it("adds a dokodemo-door forward bound to the node's portal tag", () => {
    const fw: ForwardRow = { id: 7, name: "fwd", nodeId: "n1", localPort: 20400, targetHost: "example.com", targetPort: 443, network: "tcp", enabled: true };
    const out = buildXrayConfig(iranCfg(), [makeNode()], [fw], "/etc/winnet-tunnel") as unknown as Shape;
    expect(out.inbounds.find((i) => i.tag === "fwd-7")?.protocol).toBe("dokodemo-door");
    expect(out.routing.rules).toContainEqual({ type: "field", inboundTag: ["fwd-7"], outboundTag: "portal-n1" });
  });
});

describe("buildXrayConfig — bridge (kharej)", () => {
  const cfg = (() => {
    const c = defaultConfig();
    c.role = "kharej";
    c.cdn.providers.cloudflare.domain = "tun.example.com";
    return c;
  })();
  const b: BridgeView = {
    id: "b1",
    name: "DE",
    uuid: "22222222-2222-4222-8222-222222222222",
    cdn: { providers: cfg.cdn.providers, protocols: cfg.cdn.protocols, fingerprint: cfg.cdn.fingerprint, xhttpMode: cfg.cdn.xhttpMode },
  };

  it("builds a reverse VLESS outbound and routes its inbound tag to direct by default", () => {
    const out = buildXrayConfig(cfg, [], [], "/etc/winnet-tunnel", { exits: [], routing: [], activeSocksPort: null }, [b]) as unknown as Shape;
    const o = out.outbounds.find((x) => x.tag === "out-b1-cloudflare-ws");
    expect(o?.protocol).toBe("vless");
    // The last rule is the default: all bridge inbound tags → direct (exit).
    const rule = out.routing.rules[out.routing.rules.length - 1];
    expect(rule).toMatchObject({ outboundTag: "exit" });
    expect(rule.inboundTag).toContain(bridgeTag("b1", "cloudflare", "ws"));
    expect(rule.inboundTag).toContain("bridge-socks");
    expect(out.outbounds.some((x) => x.tag === "exit")).toBe(true);
    expect(out.outbounds.some((x) => x.tag === "exit-active")).toBe(true);
  });

  it("uses each CDN's own clean IP for all three protocols of that CDN only", () => {
    const c = defaultConfig();
    c.role = "kharej";
    c.cdn.providers.cloudflare.domain = "cf.example.com";
    c.cdn.providers.arvan.domain = "arvan.example.com";
    c.cdn.providers.cloudflare.enabled = true;
    c.cdn.providers.arvan.enabled = true;
    c.cdn.protocols.ws.enabled = true;
    c.cdn.protocols.httpupgrade.enabled = true;
    c.cdn.protocols.xhttp.enabled = true;
    const both: BridgeView = {
      ...b,
      cdn: { providers: c.cdn.providers, protocols: c.cdn.protocols, fingerprint: c.cdn.fingerprint, xhttpMode: c.cdn.xhttpMode },
      cleanIps: { cloudflare: "104.16.1.10", arvan: "185.143.232.10" },
    };
    const out = buildXrayConfig(c, [], [], "/etc/winnet-tunnel", { exits: [], routing: [], activeSocksPort: null }, [both]) as unknown as Shape;
    for (const proto of ["ws", "httpupgrade", "xhttp"] as const) {
      expect(out.outbounds.find((x) => x.tag === `out-b1-cloudflare-${proto}`)?.settings?.address).toBe("104.16.1.10");
      expect(out.outbounds.find((x) => x.tag === `out-b1-arvan-${proto}`)?.settings?.address).toBe("185.143.232.10");
    }
  });

  it("removes reverse outbounds for a bridge whose traffic quota is exhausted", () => {
    const blocked: BridgeView = { ...b, quotaBlocked: true };
    const out = buildXrayConfig(cfg, [], [], "/etc/winnet-tunnel", { exits: [], routing: [], activeSocksPort: null }, [blocked]) as unknown as Shape;
    expect(out.outbounds.some((x) => x.tag.startsWith("out-b1-"))).toBe(false);
    expect(out.routing.rules.some((r) => JSON.stringify(r).includes(bridgeTag("b1", "cloudflare", "ws")))).toBe(false);
    expect(out.outbounds.some((x) => x.tag === "exit")).toBe(true);
  });

  it("inserts explicit routing rules before the default direct rule", () => {
    const out = buildXrayConfig(
      cfg,
      [],
      [],
      "/etc/winnet-tunnel",
      {
        exits: [],
        routing: [{ id: "r1", name: "r", inbound: [bridgeTag("b1", "cloudflare", "ws")], outbound: "exit:active" }],
        activeSocksPort: null,
      },
      [b],
    ) as unknown as Shape;
    const rule = out.routing.rules.find((r) => r.balancerTag === undefined && r.outboundTag === "exit-active");
    expect(rule).toBeTruthy();
    expect(out.routing.rules[out.routing.rules.length - 1].outboundTag).toBe("exit");
  });
});
