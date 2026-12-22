// Pindah data dari SQLite lama (data/pipbook.db) ke Postgres Supabase.
// Pakai: node --env-file=.env.local scripts/migrate-to-pg.mjs
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import Database from "better-sqlite3";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL kosong. Isi .env.local dulu.");
  process.exit(1);
}

const schema = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query(schema);
console.log("skema siap");

const sqlitePath = path.join(process.cwd(), "data", "pipbook.db");
if (fs.existsSync(sqlitePath)) {
  const sq = new Database(sqlitePath, { readonly: true });

  const trades = sq.prepare("SELECT * FROM trades ORDER BY id").all();
  const keys = [
    "id", "ticket", "account", "symbol", "direction", "volume", "open_price", "close_price",
    "sl", "tp", "open_time", "close_time", "commission", "swap", "profit", "setup", "session",
    "rating", "plan_followed", "mistakes", "notes", "screenshot", "emotion", "source", "created_at",
  ];
  const existing = await client.query("select count(*)::int as n from trades");
  if (existing.rows[0].n > 0) {
    console.log(`tabel trades sudah ada ${existing.rows[0].n} baris, lewati salin trade`);
  } else {
    let done = 0;
    for (let i = 0; i < trades.length; i += 200) {
      const chunk = trades.slice(i, i + 200);
      const values = [];
      const params = [];
      chunk.forEach((row, r) => {
        values.push("(" + keys.map((_, c) => `$${r * keys.length + c + 1}`).join(",") + ")");
        for (const k of keys) params.push(row[k] ?? null);
      });
      await client.query(
        `insert into trades (${keys.join(",")}) values ${values.join(",")} on conflict (id) do nothing`,
        params,
      );
      done += chunk.length;
    }
    await client.query("select setval('trades_id_seq', coalesce((select max(id) from trades), 1))");
    console.log(`trades disalin: ${done}`);
  }

  const settings = sq.prepare("SELECT key, value FROM settings").all();
  for (const s of settings) {
    await client.query(
      "insert into settings (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [s.key, String(s.value)],
    );
  }
  console.log(`settings disalin: ${settings.length}`);

  const symbols = sq.prepare("SELECT * FROM symbols").all();
  const symKeys = [
    "name", "digits", "tick_size", "tick_value", "contract_size", "volume_min", "volume_step",
    "currency_profit", "updated_at",
  ];
  for (const s of symbols) {
    await client.query(
      `insert into symbols (${symKeys.join(",")}) values (${symKeys.map((_, i) => `$${i + 1}`).join(",")})
       on conflict (name) do update set digits=excluded.digits, tick_size=excluded.tick_size,
       tick_value=excluded.tick_value, contract_size=excluded.contract_size,
       volume_min=excluded.volume_min, volume_step=excluded.volume_step,
       currency_profit=excluded.currency_profit, updated_at=excluded.updated_at`,
      symKeys.map((k) => s[k] ?? null),
    );
  }
  console.log(`symbols disalin: ${symbols.length}`);
  sq.close();
} else {
  console.log("tidak ada SQLite lama, lewati salin data");
}

const check = await client.query(`
  select (select count(*)::int from trades) as trades,
         (select count(*)::int from symbols) as symbols,
         (select count(*)::int from settings) as settings
`);
console.log("isi Postgres:", check.rows[0]);
await client.end();
