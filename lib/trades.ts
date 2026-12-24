import { revalidateTag, unstable_cache } from "next/cache";
import { query, queryOne } from "./db";
import { netPnl, type NewTrade, type Trade } from "./types";

const cachedListTrades = unstable_cache(
  async (symbol: string, account: string, limit: number) => {
    const where: string[] = [];
    const args: unknown[] = [];
    if (symbol) {
      args.push(`%${symbol.toUpperCase()}%`);
      where.push(`symbol like $${args.length}`);
    }
    if (account) {
      args.push(account);
      where.push(`account = $${args.length}`);
    }
    args.push(limit);
    const sql = `select * from trades ${where.length ? "where " + where.join(" and ") : ""}
      order by close_time desc, id desc limit $${args.length}`;
    return query<Trade>(sql, args);
  },
  ["list-trades"],
  { tags: ["trades"], revalidate: 60 },
);

export async function listTrades(opts: { symbol?: string; account?: string; limit?: number } = {}) {
  return cachedListTrades(opts.symbol ?? "", opts.account ?? "", opts.limit ?? 500);
}

const cachedAllTrades = unstable_cache(
  async () => query<Trade>("select * from trades order by close_time asc, id asc"),
  ["all-trades"],
  { tags: ["trades"], revalidate: 60 },
);

export async function allTrades() {
  return cachedAllTrades();
}

const cachedGetTrade = unstable_cache(
  async (id: number) => queryOne<Trade>("select * from trades where id = $1", [id]),
  ["get-trade"],
  { tags: ["trades"], revalidate: 60 },
);

export async function getTrade(id: number) {
  return cachedGetTrade(id);
}

/** Hapus satu trade (dipakai /hapus di bot). */
export async function deleteTrade(id: number) {
  await query("delete from trades where id = $1", [id]);
  revalidateTag("trades");
}

export async function insertTrade(t: NewTrade) {
  const rows = await query<{ id: string }>(
    `insert into trades (ticket, account, symbol, direction, volume, open_price, close_price, sl, tp,
      open_time, close_time, commission, swap, profit, setup, session, plan_followed, notes,
      screenshot, emotion, source, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
     returning id`,
    [
      t.ticket ?? null,
      t.account ?? null,
      t.symbol,
      t.direction,
      t.volume,
      t.open_price ?? null,
      t.close_price ?? null,
      t.sl ?? null,
      t.tp ?? null,
      t.open_time ?? null,
      t.close_time,
      t.commission ?? 0,
      t.swap ?? 0,
      t.profit,
      t.setup ?? null,
      t.session ?? null,
      t.plan_followed ?? null,
      t.notes ?? null,
      t.screenshot ?? null,
      t.emotion ?? null,
      t.source ?? "manual",
      new Date().toISOString(),
    ],
  );
  revalidateTag("trades");
  return Number(rows[0].id);
}

export type BotTradeUpdate = {
  symbol: string;
  direction: "buy" | "sell";
  volume: number;
  open_price: number;
  close_price: number | null;
  sl: number | null;
  tp: number | null;
  profit: number;
  setup: string | null;
  emotion: string | null;
  plan_followed: number | null;
  notes: string | null;
};

/** Update trade yang sudah tersimpan dari bot (hanya field yang diisi bot). */
export async function updateBotTrade(id: number, t: BotTradeUpdate) {
  const now = new Date().toISOString().slice(0, 19);
  await query(
    `update trades set symbol = $1, direction = $2, volume = $3, open_price = $4,
       close_price = $5, sl = $6, tp = $7, profit = $8, setup = $9, emotion = $10,
       plan_followed = $11, notes = $12,
       close_time = case when close_price is null and $5::double precision is not null
         then $13 else close_time end
     where id = $14`,
    [
      t.symbol,
      t.direction,
      t.volume,
      t.open_price,
      t.close_price,
      t.sl,
      t.tp,
      t.profit,
      t.setup,
      t.emotion,
      t.plan_followed,
      t.notes,
      now,
      id,
    ],
  );
  revalidateTag("trades");
  return id;
}

/** Jumlah desimal harga per simbol, dari tabel hasil sync MT5. */
export const symbolDigits = unstable_cache(
  async (): Promise<Record<string, number>> => {
    const map: Record<string, number> = {};
    try {
      const rows = await query<{ name: string; digits: number | null }>("select name, digits from symbols");
      for (const r of rows) map[r.name] = r.digits ?? 2;
    } catch {
      // tabel symbols belum ada: pakai default 2
    }
    return map;
  },
  ["symbol-digits"],
  { tags: ["symbols"], revalidate: 3600 },
);

/** Spesifikasi satu simbol untuk hitung P/L dari bot / web. */
export const symbolSpec = unstable_cache(
  async (name: string) => {
    // Cocokkan persis dulu (case-insensitive), lalu fallback ke simbol ber-suffix
    // seperti CADJPY -> CADJPYx atau XAUUSD_ -> XAUUSDx.
    const base = name.trim().toLowerCase().replace(/[^a-z0-9]+$/g, "");
    return queryOne<{
      name: string;
      digits: number | null;
      tick_size: number | null;
      tick_value: number | null;
      contract_size: number | null;
    }>(
      `select name, digits, tick_size, tick_value, contract_size from symbols
       where lower(name) = lower($1) or lower(name) like $2
       order by (lower(name) = lower($1)) desc, length(name) asc
       limit 1`,
      [name, `${base}%`],
    );
  },
  ["symbol-spec"],
  { tags: ["symbols"], revalidate: 3600 },
);

const cachedTelegramTrades = unstable_cache(
  async (limit: number) =>
    query<Trade>(
      `select * from trades where source = 'telegram' or screenshot is not null
       order by created_at desc limit $1`,
      [limit],
    ),
  ["telegram-trades"],
  { tags: ["trades"], revalidate: 60 },
);

export async function telegramTrades(limit = 100) {
  return cachedTelegramTrades(limit);
}

const cachedCountTrades = unstable_cache(
  async () => {
    const r = await queryOne<{ n: number }>("select count(*)::int as n from trades");
    return r?.n ?? 0;
  },
  ["count-trades"],
  { tags: ["trades"], revalidate: 60 },
);

export async function countTrades() {
  return cachedCountTrades();
}

const cachedAccounts = unstable_cache(
  async () => {
    const rows = await query<{ account: string }>(
      "select distinct account from trades where account is not null order by account",
    );
    return rows.map((r) => r.account);
  },
  ["accounts"],
  { tags: ["trades"], revalidate: 60 },
);

export async function accounts() {
  return cachedAccounts();
}

const cachedSymbols = unstable_cache(
  async () => {
    const rows = await query<{ symbol: string }>("select distinct symbol from trades order by symbol");
    return rows.map((r) => r.symbol);
  },
  ["symbols-list"],
  { tags: ["trades"], revalidate: 60 },
);

export async function symbols() {
  return cachedSymbols();
}

const cachedTopSymbols = unstable_cache(
  async (limit: number) => {
    const rows = await query<{ symbol: string }>(
      "select symbol, count(*) as n from trades group by symbol order by n desc limit $1",
      [limit],
    );
    return rows.map((r) => r.symbol);
  },
  ["top-symbols"],
  { tags: ["trades"], revalidate: 60 },
);

export async function topSymbols(limit = 9) {
  return cachedTopSymbols(limit);
}

/** Aggregated numbers used by the dashboard. */
export function overview(trades: Trade[]) {
  const results = trades.map(netPnl);
  const wins = results.filter((v) => v > 0);
  const losses = results.filter((v) => v < 0);
  const net = results.reduce((a, b) => a + b, 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  return {
    net,
    count: trades.length,
    winRate: results.length ? (wins.length / results.length) * 100 : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? -grossLoss / losses.length : 0,
    best: results.length ? Math.max(...results) : 0,
    worst: results.length ? Math.min(...results) : 0,
    grossWin,
    grossLoss,
  };
}

/** Balance progression, oldest first. */
export function equitySeries(trades: Trade[], initialBalance: number) {
  let balance = initialBalance;
  const points = [{ x: "start", balance }];
  for (const t of trades) {
    balance += netPnl(t);
    points.push({ x: t.close_time, balance });
  }
  return points;
}

export function dailyPnl(trades: Trade[]) {
  const map = new Map<string, number>();
  for (const t of trades) {
    const day = t.close_time.slice(0, 10);
    map.set(day, (map.get(day) ?? 0) + netPnl(t));
  }
  return map;
}

export function groupBy(
  trades: Trade[],
  key: (t: Trade) => string,
): { label: string; net: number; count: number; winRate: number }[] {
  const map = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = key(t) || "—";
    const arr = map.get(k) ?? [];
    arr.push(t);
    map.set(k, arr);
  }
  return [...map.entries()]
    .map(([label, arr]) => {
      const net = arr.reduce((a, t) => a + netPnl(t), 0);
      const wins = arr.filter((t) => netPnl(t) > 0).length;
      return { label, net, count: arr.length, winRate: (wins / arr.length) * 100 };
    })
    .sort((a, b) => b.net - a.net);
}

export function sessionOf(iso: string | null) {
  if (!iso) return "unknown";
  const hour = Number(iso.slice(11, 13));
  if (Number.isNaN(hour)) return "unknown";
  if (hour >= 0 && hour < 7) return "Asia";
  if (hour < 13) return "London";
  if (hour < 18) return "Overlap";
  return "New York";
}
