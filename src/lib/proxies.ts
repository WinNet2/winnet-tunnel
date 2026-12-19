import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { exits } from "@/db/schema";
import { addEvent, deleteSetting, ensureSchema, getSetting, listNodes, setSetting } from "./store";
import { dropHealth, loadBal, normalizeBalancers, saveBal } from "./balancer";
import { isLive, listeners, sh } from "./system";
import { STATS_API_PORT } from "./types";
import { PSI_REGION_CODES, TOR_REGION_CODES } from "./regions";

export const EXIT_KINDS = ["psiphon", "tor"] as const;
export type ExitKind = (typeof EXIT_KINDS)[number];

export interface ExitRow {
  id: string;
  kind: ExitKind;
  name: string;
  /** کد کشور؛ خالی = هر کشور */
  region: string;
  socksPort: number;
  enabled: boolean;
}

export interface ExitStatus {
  id: string;
  active: boolean;
  listening: boolean;
}

export interface ExitResult {
  ok: boolean;
  error?: string;
  row?: ExitRow;
}

export const PSI_BIN = process.env.WINNET_PSIPHON_BIN || "/opt/winnet-psiphon/ConsoleClient";
export const TOR_BIN = process.env.WINNET_TOR_BIN || "/usr/bin/tor";
const PSI_ETC = "/etc/winnet-tunnel/exits";
const PSI_VAR = "/var/lib/winnet-tunnel/exits";
const TOR_ETC = "/etc/winnet-tunnel/tor";
const TOR_VAR = "/var/lib/winnet-tunnel/tor";
const UNIT_DIR = "/etc/systemd/system";
/** شروع پورت SOCKS خروجی‌ها؛ با پورت لوکیشن‌ها (10810+) و آمار Xray تداخل ندارد */
const EXIT_SOCKS_BASE = 10950;

const fail = (error: string): ExitResult => ({ ok: false, error });

/** بررسی وجود فایل؛ مسیر پویا است و با turbopackIgnore از trace بیلد جدا می‌شود. */
export function fileExists(p: string): boolean {
  return fs.existsSync(/*turbopackIgnore: true*/ p);
}

// ───── Psiphon config (JSON) ─────

export async function getPsiphonConfig(): Promise<string> {
  const r = await getSetting<{ json?: string }>("psiphonConfig", {});
  return r.json ?? "";
}

export function parsePsiphonConfig(text: string): { ok: true; obj: Record<string, unknown> } | { ok: false; error: string } {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, error: "JSON معتبر نیست." };
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: "کانفیگ باید یک شیء JSON باشد." };
  const o = v as Record<string, unknown>;
  for (const k of ["PropagationChannelId", "SponsorId"]) {
    if (typeof o[k] !== "string" || !o[k]) return { ok: false, error: `کلید «${k}» در کانفیگ وجود ندارد یا خالی است.` };
  }
  return { ok: true, obj: o };
}

export async function savePsiphonConfig(text: string): Promise<string | null> {
  const p = parsePsiphonConfig(String(text ?? "").trim());
  if (!p.ok) return p.error;
  await setSetting("psiphonConfig", { json: JSON.stringify(p.obj, null, 2) });
  await addEvent("info", "exit", "کانفیگ Psiphon ذخیره شد");
  return null;
}

// ───── Exits CRUD ─────

export async function listExits(): Promise<ExitRow[]> {
  await ensureSchema();
  const r = await db.select().from(exits).orderBy(asc(exits.createdAt));
  return r.map((e) => ({
    id: e.id,
    kind: e.kind as ExitKind,
    name: e.name,
    region: e.region,
    socksPort: e.socksPort,
    enabled: e.enabled,
  }));
}

async function nextExitPort(): Promise<number> {
  const used = new Set<number>([
    STATS_API_PORT,
    ...(await listExits()).map((e) => e.socksPort),
    ...(await listNodes()).map((n) => n.socksPort),
  ]);
  let p = EXIT_SOCKS_BASE;
  while (used.has(p)) p++;
  return p;
}

const unitOf = (row: ExitRow) => (row.kind === "tor" ? `winnet-tor-${row.id}` : `winnet-psi-${row.id}`);
const psiFile = (id: string) => `${PSI_ETC}/${id}.json`;
const torFile = (id: string) => `${TOR_ETC}/${id}.torrc`;

function psiConfigText(row: ExitRow, base: Record<string, unknown>): string {
  return JSON.stringify(
    {
      ...base,
      EgressRegion: row.region,
      LocalSocksProxyPort: row.socksPort,
      LocalHttpProxyPort: 0,
      ListenInterface: "lo",
      DataRootDirectory: `${PSI_VAR}/${row.id}`,
    },
    null,
    2,
  );
}

function torrc(row: ExitRow): string {
  const lines = [
    `SocksPort 127.0.0.1:${row.socksPort}`,
    `DataDirectory ${TOR_VAR}/${row.id}`,
    "Log notice stdout",
  ];
  if (row.region) {
    lines.push(`ExitNodes {${row.region.toLowerCase()}}`, "StrictNodes 1");
  }
  return lines.join("\n") + "\n";
}

function unitText(row: ExitRow): string {
  const exec =
    row.kind === "tor"
      ? `${TOR_BIN} -f ${torFile(row.id)}`
      : `${PSI_BIN} -config ${psiFile(row.id)}`;
  const desc = row.kind === "tor" ? `WinNet Tor exit ${row.name}` : `WinNet Psiphon exit ${row.name}`;
  return `[Unit]
Description=${desc}
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${exec}
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
`;
}

function writeFiles(row: ExitRow, base: Record<string, unknown>) {
  if (row.kind === "tor") {
    fs.mkdirSync(TOR_ETC, { recursive: true });
    fs.mkdirSync(`${TOR_VAR}/${row.id}`, { recursive: true, mode: 0o700 });
    fs.writeFileSync(torFile(row.id), torrc(row), { mode: 0o644 });
  } else {
    fs.mkdirSync(PSI_ETC, { recursive: true, mode: 0o700 });
    fs.mkdirSync(`${PSI_VAR}/${row.id}`, { recursive: true, mode: 0o700 });
    fs.writeFileSync(psiFile(row.id), psiConfigText(row, base), { mode: 0o600 });
  }
  // unit فقط روی سرور واقعی (systemd) نوشته می‌شود
  if (isLive()) fs.writeFileSync(`${UNIT_DIR}/${unitOf(row)}.service`, unitText(row), { mode: 0o644 });
}

function removeFiles(row: ExitRow) {
  const rm = (p: string) => {
    try {
      fs.rmSync(p, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  };
  rm(`${UNIT_DIR}/${unitOf(row)}.service`);
  if (row.kind === "tor") {
    rm(torFile(row.id));
    rm(`${TOR_VAR}/${row.id}`);
  } else {
    rm(psiFile(row.id));
    rm(`${PSI_VAR}/${row.id}`);
  }
}

/** روشن‌کردن یک سرویس؛ خروجی null یعنی موفق. */
async function startUnit(unit: string): Promise<string | null> {
  if (!isLive()) return null;
  const r = await sh(`systemctl daemon-reload && systemctl enable --now ${unit} 2>&1`, 30000);
  if (r.code === 0) return null;
  const log = await sh(`journalctl -u ${unit} -n 8 --no-pager -o cat 2>&1`);
  return (r.stdout + r.stderr).trim().slice(-300) + "\n" + log.stdout.trim();
}

async function stopUnit(unit: string) {
  if (!isLive()) return;
  await sh(`systemctl disable --now ${unit} >/dev/null 2>&1; true`);
}

export async function createExit(input: { kind: ExitKind; name: string; region: string }): Promise<ExitResult> {
  if (!EXIT_KINDS.includes(input.kind)) return fail("نوع خروجی نامعتبر است.");
  const name = String(input.name ?? "").trim().slice(0, 40);
  const region = String(input.region ?? "").trim().toUpperCase();
  if (!name) return fail("نام خروجی را وارد کنید.");

  const all = await listExits();
  if (all.some((e) => e.name === name)) return fail("خروجی با این نام وجود دارد.");

  let base: Record<string, unknown> = {};
  if (input.kind === "tor") {
    if (region && !TOR_REGION_CODES.includes(region)) return fail("کشور Tor معتبر نیست.");
    if (isLive() && !fileExists(TOR_BIN)) return fail(`باینری Tor پیدا نشد (${TOR_BIN}).`);
  } else {
    if (region && !PSI_REGION_CODES.includes(region)) return fail("کشور Psiphon معتبر نیست.");
    const parsed = parsePsiphonConfig(await getPsiphonConfig());
    if (!parsed.ok) return fail("ابتدا کانفیگ JSON سایفون را ذخیره کنید.");
    base = parsed.obj;
    if (isLive() && !fileExists(PSI_BIN)) return fail(`باینری Psiphon پیدا نشد (${PSI_BIN}).`);
  }

  const row: ExitRow = {
    id: randomUUID().replace(/-/g, "").slice(0, 8),
    kind: input.kind,
    name,
    region,
    socksPort: await nextExitPort(),
    enabled: true,
  };

  writeFiles(row, base);
  const err = await startUnit(unitOf(row));
  if (err) {
    await stopUnit(unitOf(row));
    removeFiles(row);
    await sh("systemctl daemon-reload >/dev/null 2>&1; true");
    return fail("سرویس اجرا نشد:\n" + err);
  }

  await db.insert(exits).values(row);
  await addEvent("ok", "exit", `خروجی «${name}» (${row.kind === "tor" ? "Tor" : "Psiphon"}) روی پورت ${row.socksPort} ساخته شد`);
  return { ok: true, row };
}

/**
 * روشن/خاموش‌کردن یک خروجی.
 * silent=true یعنی event ساخته نشود (برای عملیات انبوه که یک پیام خلاصه دارد).
 */
export async function setExitEnabled(id: string, enabled: boolean, silent = false): Promise<ExitResult> {
  await ensureSchema();
  const row = (await listExits()).find((e) => e.id === id);
  if (!row) return fail("خروجی پیدا نشد.");

  if (enabled) {
    const err = await startUnit(unitOf(row));
    if (err) return fail("سرویس اجرا نشد:\n" + err);
  } else {
    await stopUnit(unitOf(row));
  }
  await db.update(exits).set({ enabled }).where(eq(exits.id, id));
  if (!silent) await addEvent("info", "exit", `خروجی «${row.name}» ${enabled ? "روشن" : "خاموش"} شد`);
  return { ok: true, row: { ...row, enabled } };
}

export async function deleteExit(id: string, silent = false): Promise<ExitResult> {
  await ensureSchema();
  const row = (await listExits()).find((e) => e.id === id);
  if (!row) return fail("خروجی پیدا نشد.");
  await stopUnit(unitOf(row));
  removeFiles(row);
  await sh("systemctl daemon-reload >/dev/null 2>&1; true");
  await db.delete(exits).where(eq(exits.id, id));

  // پاک‌سازی ارجاع‌های ذخیره‌شده به این خروجی در دیتابیس و حافظه
  const active = await getSetting<{ id: string | null }>("exitActive", { id: null });
  if (active.id === id) await deleteSetting("exitActive");
  dropHealth(id);
  const remaining = await listExits();
  const store = await loadBal();
  const list = normalizeBalancers(store.list, remaining);
  await saveBal({ list });

  if (!silent) await addEvent("warn", "exit", `خروجی «${row.name}» حذف شد`);
  return { ok: true };
}

export async function exitStatuses(): Promise<ExitStatus[]> {
  const rows = await listExits();
  if (!isLive()) return rows.map((r) => ({ id: r.id, active: false, listening: false }));
  if (!rows.length) return [];
  // یک فرمان systemctl برای همه‌ی خروجی‌ها، به‌جای یک پروسه‌ی جدا برای هر خروجی.
  const [a, ls] = await Promise.all([
    sh(`systemctl is-active ${rows.map(unitOf).join(" ")}`),
    listeners(),
  ]);
  const states = a.stdout.trim().split(/\r?\n/);
  return rows.map((r, i) => ({
    id: r.id,
    active: states[i] === "active",
    listening: ls.some((l) => l.port === r.socksPort),
  }));
}
