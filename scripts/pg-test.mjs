import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL kosong");
  process.exit(1);
}
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
try {
  await c.connect();
  const r = await c.query("select version(), current_database() as db");
  console.log("OK:", r.rows[0].db, "|", r.rows[0].version.split(",")[0]);
  const t = await c.query("select count(*)::int as n from information_schema.tables where table_schema='public'");
  console.log("tabel public:", t.rows[0].n);
} catch (e) {
  console.error("GAGAL:", e.message);
  process.exitCode = 1;
} finally {
  await c.end().catch(() => {});
}
