// Sync sekali: baca MT5 lewat Python, tulis hasilnya ke Postgres Supabase.
// Pakai: npm run sync  (butuh .env.local berisi DATABASE_URL)
import { spawnSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL kosong. Isi .env.local dulu.");
  process.exit(1);
}

const days = process.argv[2] ?? "365";
const py = path.join(process.cwd(), ".venv", "Scripts", "python.exe");
const script = path.join(process.cwd(), "scripts", "mt5_sync.py");

console.log("membaca MT5... (terminal harus terbuka dan sudah login)");
const run = spawnSync(py, [script, "--days", days], { encoding: "utf8", timeout: 600000 });

const out = (run.stdout ?? "").trim();
if (!out) {
  console.error("tidak ada output dari Python:", (run.stderr ?? "").trim().slice(-500));
  process.exit(1);
}
let payload;
try {
  payload = JSON.parse(out.split("\n").filter(Boolean).pop());
} catch {
  console.error("output Python tidak terbaca:", out.slice(0, 300));
  process.exit(1);
}
if (!payload.ok) {
  console.error("sync gagal:", payload.error);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

const positions = payload.positions ?? [];
let added = 0;
let updated = 0;
for (const p of positions) {
  const found = await client.query("select id, source from trades where ticket = $1", [p.ticket]);
  if (found.rows.length === 0) {
    await client.query(
      `insert into trades (ticket, account, symbol, direction, volume, open_price, close_price,
        sl, tp, open_time, close_time, commission, swap, profit, source, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'sync',$15)`,
      [
        p.ticket, payload.account, p.symbol, p.direction, p.volume, p.open_price, p.close_price,
        p.sl, p.tp, p.open_time, p.close_time, p.commission, p.swap, p.profit,
        new Date().toISOString().slice(0, 19),
      ],
    );
    added++;
  } else if (found.rows[0].source === "sync") {
    await client.query(
      `update trades set symbol=$1, direction=$2, volume=$3, open_price=$4, close_price=$5,
        sl=$6, tp=$7, open_time=$8, close_time=$9, commission=$10, swap=$11, profit=$12,
        account=coalesce(account, $13) where id=$14`,
      [
        p.symbol, p.direction, p.volume, p.open_price, p.close_price, p.sl, p.tp, p.open_time,
        p.close_time, p.commission, p.swap, p.profit, payload.account, found.rows[0].id,
      ],
    );
    updated++;
  }
}

let symbols = 0;
for (const s of payload.symbols ?? []) {
  await client.query(
    `insert into symbols (name, digits, tick_size, tick_value, contract_size, volume_min,
       volume_step, currency_profit, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (name) do update set digits=excluded.digits, tick_size=excluded.tick_size,
       tick_value=excluded.tick_value, contract_size=excluded.contract_size,
       volume_min=excluded.volume_min, volume_step=excluded.volume_step,
       currency_profit=excluded.currency_profit, updated_at=excluded.updated_at`,
    [
      s.name, s.digits, s.tick_size, s.tick_value, s.contract_size, s.volume_min,
      s.volume_step, s.currency_profit, s.updated_at,
    ],
  );
  symbols++;
}

const settings = {
  last_sync: payload.synced_at,
  sync_done: payload.synced_at,
  account: payload.account ?? "",
  currency: payload.currency ?? "USD",
  account_label: `${payload.company ?? ""} ${payload.account ?? ""}`.trim(),
};
if (payload.balance) settings.initial_balance = String(payload.balance);
for (const [key, value] of Object.entries(settings)) {
  await client.query(
    `insert into settings (key, value) values ($1,$2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
}

const total = await client.query("select count(*)::int as n from trades");
await client.end();

console.log(
  `selesai: akun ${payload.account} · ${added} trade baru, ${updated} diperbarui, ` +
    `${symbols} simbol · total ${total.rows[0].n} trade di database`,
);
