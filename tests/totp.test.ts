import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, newTotpSecret, otpauthUrl, totpCode, verifyTotp } from "@/lib/totp";

describe("TOTP (RFC 6238)", () => {
  // Test secret from RFC 6238 appendix B: ASCII "12345678901234567890"
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

  it("base32 encodes and decodes the RFC secret", () => {
    expect(base32Encode(Buffer.from("12345678901234567890"))).toBe(secret);
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });

  it("matches RFC 6238 SHA-1 vector for T=59s (8 digits)", () => {
    expect(totpCode(secret, 59_000, 30, 8)).toBe("94287082");
    expect(totpCode(secret, 59_000)).toBe("287082");
  });

  it("accepts the current code within a ±1 step window and rejects bad codes", () => {
    const now = 1_700_000_000_000;
    const code = totpCode(secret, now);
    expect(verifyTotp(secret, code, now)).toBe(true);
    expect(verifyTotp(secret, code, now + 30_000)).toBe(true);
    expect(verifyTotp(secret, code, now + 120_000)).toBe(false);
    expect(verifyTotp(secret, "000000", now)).toBe(false);
    expect(verifyTotp(secret, "abcdef", now)).toBe(false);
  });

  it("generates usable random secrets and an otpauth URL", () => {
    const s = newTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(verifyTotp(s, totpCode(s))).toBe(true);
    const url = otpauthUrl(s, "admin");
    expect(url.startsWith("otpauth://totp/")).toBe(true);
    expect(url).toContain(`secret=${s}`);
  });
});
