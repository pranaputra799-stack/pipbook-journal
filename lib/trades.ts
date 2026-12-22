import { query, queryOne } from "./db";
import { netPnl, type NewTrade, type Trade } from "./types";

export async function listTrades(opts: { symbol?: string; account?: string; limit?: number } = {}) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.symbol) {
    args.push(`%${opts.symbol.toUpperCase()}%`);
    where.push(`symbol like $${args.length}`);
  }
  if (opts.account) {
    args.push(opts.account);
    where.push(`account = $${args.length}`);
  }
  args.push(opts.limit ?? 500);
  const sql = `select * from trades ${where.length ? "where " + where.join(" and ") : ""}
    order by close_time desc, id desc limit $${args.length}`;
  return query<Trade>(sql, args);
}

export async function allTrades() {
  return query<Trade>("select * from trades order by close_time asc, id asc");
}

export async function getTrade(id: number) {
  return queryOne<Trade>("select * from trades where id = $1", [id]);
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
  return Number(rows[0].id);
}

/** Jumlah desimal harga per simbol, dari tabel hasil sync MT5. */
export async function symbolDigits(): Promise<Record<string, number>> {
  const map: Record<string, number> = {};
  try {
    const rows = await query<{ name: string; digits: number | null }>("select name, digits from symbols");
    for (const r of rows) map[r.name] = r.digits ?? 2;
  } catch {
    // tabel symbols belum ada: pakai default 2
  }
  return map;
}

/** Spesifikasi satu simbol untuk hitung P/L dari bot. */
export async function symbolSpec(name: string) {
  return queryOne<{
    name: string;
    digits: number | null;
    tick_size: number | null;
    tick_value: number | null;
    contract_size: number | null;
  }>("select name, digits, tick_size, tick_value, contract_size from symbols where name = $1", [name]);
}

export async function telegramTrades(limit = 100) {
  return query<Trade>(
    `select * from trades where source = 'telegram' or screenshot is not null
     order by created_at desc limit $1`,
    [limit],
  );
}

export async function countTrades() {
  const r = await queryOne<{ n: number }>("select count(*)::int as n from trades");
  return r?.n ?? 0;
}

export async function accounts() {
  const rows = await query<{ account: string }>(
    "select distinct account from trades where account is not null order by account",
  );
  return rows.map((r) => r.account);
}

export async function symbols() {
  const rows = await query<{ symbol: string }>("select distinct symbol from trades order by symbol");
  return rows.map((r) => r.symbol);
}

export async function topSymbols(limit = 9) {
  const rows = await query<{ symbol: string }>(
    "select symbol, count(*) as n from trades group by symbol order by n desc limit $1",
    [limit],
  );
  return rows.map((r) => r.symbol);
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
