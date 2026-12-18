import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import fs from "node:fs";
import { DIR } from "./system";

const KEY_PATH = `${DIR}/secret.key`;

function key(): Buffer {
  if (!fs.existsSync(KEY_PATH)) {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(KEY_PATH, randomBytes(32), { mode: 0o600 });
  }
  return fs.readFileSync(KEY_PATH);
}

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function decryptSecret(s: string): string {
  if (!s) return "";
  const [v, iv, tag, data] = s.split(":");
  if (v !== "v1" || !iv || !tag || !data) return "";
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return "";
  }
}
