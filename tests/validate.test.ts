import { describe, expect, it } from "vitest";
import { validate } from "@/lib/apply";
import { defaultConfig, type ForwardRow, type NodeRow } from "@/lib/types";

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

function base() {
  const c = defaultConfig();
  c.cdn.providers.cloudflare.domain = "tun.example.com";
  return c;
}

const errors = (r: { level: string; text: string }[]) => r.filter((x) => x.level === "error").map((x) => x.text).join("\n");

describe("validate", () => {
  it("accepts a default Iran config with a node", () => {
    expect(validate(base(), [makeNode()], []).filter((x) => x.level === "error")).toEqual([]);
  });

  it("rejects duplicate protocol ports", () => {
    const c = base();
    c.cdn.protocols.httpupgrade.enabled = true;
    c.cdn.protocols.httpupgrade.port = c.cdn.protocols.ws.port;
    expect(errors(validate(c, [makeNode()], []))).toContain("پورت");
  });

  it("reserves port 10085 for the Xray stats API (protocol, socks and forward)", () => {
    const c = base();
    c.cdn.protocols.ws.port = 10085;
    expect(errors(validate(c, [makeNode()], []))).toContain("10085");

    const c2 = base();
    expect(errors(validate(c2, [makeNode({ socksPort: 10085 })], []))).toContain("10085");

    const fw: ForwardRow = { id: 1, name: "f", nodeId: "n1", localPort: 10085, targetHost: "example.com", targetPort: 443, network: "tcp", enabled: true };
    expect(errors(validate(base(), [makeNode()], [fw]))).toContain("10085");
  });

  it("rejects a bridge with no bundle", () => {
    const c = base();
    c.role = "kharej";
    expect(errors(validate(c, [], [], []))).toContain("Bundle");
  });

  it("warns (not errors) when no node is enabled on the portal", () => {
    const r = validate(base(), [makeNode({ enabled: false })], []);
    expect(r.some((x) => x.level === "error")).toBe(false);
    expect(r.some((x) => x.level === "warn")).toBe(true);
  });
});
