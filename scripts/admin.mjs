// Create or reset the panel admin:  node scripts/admin.mjs set <username> <password>
import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

function loadEnv() {
  try {
    for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch {
    /* no .env */
  }
}
loadEnv();

const [, , cmd, username, password] = process.argv;
if (cmd !== "set" || !username || !password) {
  console.error("usage: node scripts/admin.mjs set <username> <password>");
  process.exit(1);
}
if (password.length < 8) {
  console.error("password must be at least 8 characters");
  process.exit(1);
}

const salt = randomBytes(16).toString("hex");
const hash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(
  "create table if not exists wn_admins (id serial primary key, username text not null unique, password_hash text not null, created_at timestamp not null default now())",
);
await client.query("delete from wn_admins where username <> $1", [username]);
await client.query(
  "insert into wn_admins (username, password_hash) values ($1, $2) on conflict (username) do update set password_hash = excluded.password_hash",
  [username, hash],
);
await client.end();
console.log(`admin "${username}" is ready`);
