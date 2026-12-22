import { unstable_cache } from "next/cache";
import { Pool } from "pg";

const globalForPg = globalThis as unknown as { __pgPool?: Pool };

function pool() {
  if (!globalForPg.__pgPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL belum diisi");
    globalForPg.__pgPool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 8000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      connectionTimeoutMillis: 15000,
    });
    // Koneksi diam bisa diputus Supabase; jangan sampai proses mati.
    globalForPg.__pgPool.on("error", (e) => console.error("pg pool:", e.message));
  }
  return globalForPg.__pgPool;
}

/** Jalankan query dan kembalikan barisnya. */
export async function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  try {
    const res = await pool().query(sql, params);
    return res.rows as T[];
  } catch (e) {
    const code = (e as { code?: string }).code;
    // Koneksi yang sudah diputus server: coba sekali lagi dengan koneksi baru.
    if (code === "ECONNRESET" || code === "EPIPE" || code === "57P01") {
      const res = await pool().query(sql, params);
      return res.rows as T[];
    }
    throw e;
  }
}

/** Satu baris, atau undefined. */
export async function queryOne<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T | undefined> {
  const rows = await query<T>(sql, params);
  return rows[0];
}

export const getSetting = unstable_cache(
  async (key: string, fallback = "") => {
    const row = await queryOne<{ value: string }>("select value from settings where key = $1", [key]);
    return row?.value ?? fallback;
  },
  ["setting"],
  { tags: ["settings"], revalidate: 300 },
);

export async function setSetting(key: string, value: string) {
  await query(
    `insert into settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
}

export type AppSettings = {
  currency: string;
  initialBalance: number;
  accountLabel: string;
  lastSync: string;
  appUrl: string;
};

/** Baca semua setting yang dipakai halaman sekaligus (satu query). */
export const loadSettings = unstable_cache(
  async (): Promise<AppSettings> => {
    const rows = await query<{ key: string; value: string }>("select key, value from settings");
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const get = (k: string, def = "") => map.get(k) ?? def;
    return {
      currency: get("currency", "USD") || "USD",
      initialBalance: Number(get("initial_balance", "0")) || 0,
      accountLabel: get("account_label", ""),
      lastSync: get("last_sync", ""),
      appUrl: get("app_url", ""),
    };
  },
  ["app-settings"],
  { tags: ["settings"], revalidate: 300 },
);
