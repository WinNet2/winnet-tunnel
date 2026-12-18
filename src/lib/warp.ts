import { generateKeyPairSync } from "node:crypto";
import os from "node:os";
import { addEvent, getSetting, setSetting } from "./store";
import { WARP_MASQUE_TAG } from "./routing";

export interface WarpMasqueAccount {
  privateKey: string;
  publicKey: string;
  address: string[];
  endpoint: string;
  createdAt: number;
}

export interface WarpMasqueState {
  account: WarpMasqueAccount | null;
  outbound: boolean;
}

const KEY = "warpMasque";
const API = "https://api.cloudflareclient.com/v0a4471";
const CLIENT_VER = "a-6.35-4471";
const SERVER_NAME = "consumer-masque.cloudflareclient.com";

export async function getWarpMasqueState(): Promise<WarpMasqueState> {
  const raw = await getSetting<Partial<WarpMasqueState>>(KEY, {});
  return { account: raw.account ?? null, outbound: !!raw.outbound };
}

async function saveWarpMasqueState(s: WarpMasqueState): Promise<void> {
  await setSetting(KEY, s);
}

export function warpMasqueOutbound(account: WarpMasqueAccount): Record<string, unknown> {
  return {
    tag: WARP_MASQUE_TAG,
    protocol: "masque",
    settings: { address: account.endpoint, port: 443 },
    streamSettings: {
      network: "masque",
      security: "tls",
      tlsSettings: { serverName: SERVER_NAME, alpn: ["h3"] },
      masqueSettings: {
        warp: { privateKey: account.privateKey, publicKey: account.publicKey, address: account.address },
      },
    },
  };
}

/** The outbound object for the Xray config, or null when it was not added. */
export async function getWarpMasqueOutboundConfig(): Promise<Record<string, unknown> | null> {
  const s = await getWarpMasqueState();
  return s.outbound && s.account ? warpMasqueOutbound(s.account) : null;
}

async function cfJson(url: string, init: RequestInit, token?: string): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = {
    "CF-Client-Version": CLIENT_VER,
    "User-Agent": "WARP for Android",
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(30000), cache: "no-store" });
  const text = await res.text();
  let j: Record<string, unknown> = {};
  try {
    j = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) {
    const errs = (j.errors as { message?: string }[] | undefined) ?? [];
    throw new Error(errs[0]?.message || `Cloudflare HTTP ${res.status}`);
  }
  return j;
}

/** Register a separate WARP device and enroll its ECDSA P-256 key for MASQUE. */
export async function createWarpMasqueAccount(): Promise<{ ok: boolean; error?: string; account?: WarpMasqueAccount }> {
  try {
    const state = await getWarpMasqueState();
    // 1) Registration of a fresh device needs only a WireGuard public key.
    const wg = generateKeyPairSync("x25519");
    const jwk = wg.publicKey.export({ format: "jwk" }) as { x?: string };
    if (!jwk.x) throw new Error("key generation failed");
    const wgPublicKey = Buffer.from(jwk.x, "base64url").toString("base64");
    const hostname = os.hostname() || "winnet";
    const reg = await cfJson(`${API}/reg`, {
      method: "POST",
      body: JSON.stringify({ key: wgPublicKey, tos: new Date().toISOString(), type: "PC", model: "x-ui", name: hostname }),
    });
    const id = String(reg.id ?? "");
    const token = String(reg.token ?? "");
    if (!id || !token) throw new Error("پاسخ ثبت‌نام WARP ناقص است.");

    // 2) Enroll the MASQUE (secp256r1) key on that device.
    const ec = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const publicDer = ec.publicKey.export({ type: "spki", format: "der" }).toString("base64");
    const privateKey = String(ec.privateKey.export({ type: "pkcs8", format: "pem" }));
    const enrolled = await cfJson(`${API}/reg/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ key: publicDer, key_type: "secp256r1", tunnel_type: "masque", name: hostname }),
    }, token);
    const cfg = (enrolled.config ?? {}) as {
      interface?: { addresses?: { v4?: string; v6?: string } };
      peers?: { public_key?: string; endpoint?: { v4?: string; v6?: string } }[];
    };
    const peer = cfg.peers?.[0];
    const address = [cfg.interface?.addresses?.v4, cfg.interface?.addresses?.v6].filter((x): x is string => !!x);
    const endpointRaw = peer?.endpoint?.v4 ?? peer?.endpoint?.v6 ?? "";
    const endpoint = endpointRaw.replace(/^\[/, "").replace(/\]:\d+$/, "").replace(/:\d+$/, "");
    if (!peer?.public_key || !endpoint || !address.length) throw new Error("پاسخ ثبت کلید MASQUE ناقص است.");
    const account: WarpMasqueAccount = { privateKey, publicKey: peer.public_key, address, endpoint, createdAt: Date.now() };
    await saveWarpMasqueState({ ...state, account });
    await addEvent("info", "warp", `اکانت WARP over MASQUE ساخته شد (${address.join("، ")})`);
    if (state.outbound) {
      try {
        const { applyConfig } = await import("./apply");
        await applyConfig();
      } catch {
        /* main action will surface errors */
      }
    }
    return { ok: true, account };
  } catch (e) {
    return { ok: false, error: "ساخت اکانت WARP ناموفق بود: " + ((e as Error).message || String(e)).slice(0, 300) };
  }
}

export async function addWarpMasqueOutbound(): Promise<{ ok: boolean; error?: string; msgs?: { level: string; text: string }[] }> {
  const s = await getWarpMasqueState();
  if (!s.account) return { ok: false, error: "اول اکانت WARP را بسازید." };
  const prev = s.outbound;
  if (!prev) await saveWarpMasqueState({ ...s, outbound: true });
  try {
    const { applyConfig } = await import("./apply");
    const r = await applyConfig();
    if (!r.ok) {
      if (!prev) await saveWarpMasqueState({ ...s, outbound: false });
      return { ok: false, error: r.msgs.filter((m) => m.level === "error").map((m) => m.text).join("\n") || "اعمال کانفیگ ناموفق بود", msgs: r.msgs };
    }
    if (!prev) await addEvent("ok", "warp", "outbound «warp-masque» اضافه و اعمال شد");
    return { ok: true, msgs: r.msgs };
  } catch (e) {
    if (!prev) await saveWarpMasqueState({ ...s, outbound: false });
    return { ok: false, error: (e as Error).message };
  }
}

export async function removeWarpMasqueOutbound(): Promise<{ ok: boolean; error?: string; msgs?: { level: string; text: string }[] }> {
  const s = await getWarpMasqueState();
  if (!s.outbound) return { ok: true };
  await saveWarpMasqueState({ ...s, outbound: false });
  try {
    const { applyConfig } = await import("./apply");
    const r = await applyConfig();
    if (!r.ok) {
      await saveWarpMasqueState(s);
      return { ok: false, error: "اعمال کانفیگ ناموفق بود", msgs: r.msgs };
    }
    await addEvent("info", "warp", "outbound «warp-masque» حذف شد");
    return { ok: true, msgs: r.msgs };
  } catch (e) {
    await saveWarpMasqueState(s);
    return { ok: false, error: (e as Error).message };
  }
}
