import { describe, expect, it } from "vitest";
import { isOutboundTrafficTag } from "@/lib/routing";

describe("outbound traffic tags", () => {
  it("tracks direct, exit, balancer, active, and WARP outbounds only", () => {
    expect(isOutboundTrafficTag("exit")).toBe(true);
    expect(isOutboundTrafficTag("exit-abcd1234")).toBe(true);
    expect(isOutboundTrafficTag("exit-bal-abcd1234")).toBe(true);
    expect(isOutboundTrafficTag("exit-active")).toBe(true);
    expect(isOutboundTrafficTag("warp-masque")).toBe(true);
    expect(isOutboundTrafficTag("block")).toBe(false);
    expect(isOutboundTrafficTag("out-abcd1234-cloudflare-ws")).toBe(false);
    expect(isOutboundTrafficTag("bridge-socks")).toBe(false);
  });
});
