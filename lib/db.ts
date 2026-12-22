import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

let db: Database.Database | null = null;

function newDb() {
  const dir = path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  const d = new Database(path.join(dir, "pipbook.db"));
  d.pragma("journal_mode = WAL");

  d.exec(`
    CREATE TABLE IF NOT EXISTS trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket TEXT,
      account TEXT,
      symbol TEXT NOT NULL,
      direction TEXT NOT NULL,
      volume REAL NOT NULL DEFAULT 0,
      open_price REAL,
      close_price REAL,
      sl REAL,
      tp REAL,
      open_time TEXT,
      close_time TEXT NOT NULL,
      commission REAL NOT NULL DEFAULT 0,
      swap REAL NOT NULL DEFAULT 0,
      profit REAL NOT NULL DEFAULT 0,
      setup TEXT,
      session TEXT,
      rating INTEGER,
      plan_followed INTEGER,
      mistakes TEXT,
      notes TEXT,
      screenshot TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_trades_close ON trades(close_time);
    CREATE INDEX IF NOT EXISTS idx_trades_symbol ON trades(symbol);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS symbols (
      name TEXT PRIMARY KEY,
      digits INTEGER,
      tick_size REAL,
      tick_value REAL,
      contract_size REAL,
      volume_min REAL,
      volume_step REAL,
      currency_profit TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS bot_sessions (
      chat_id TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      data TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );
  `);

  // Kolom yang ditambahkan belakangan: jalankan sekali kalau belum ada.
  const cols = d.prepare("PRAGMA table_info(trades)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "emotion")) {
    d.exec("ALTER TABLE trades ADD COLUMN emotion TEXT");
  }
  return d;
}

export function getDb() {
  if (!db) db = newDb();
  return db;
}

export function getSetting(key: string, fallback = "") {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? fallback;
}

export function setSetting(key: string, value: string) {
  getDb()
    .prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value);
}
