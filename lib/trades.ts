import { getDb } from "./db";
import { netPnl, type NewTrade, type Trade } from "./types";

export function listTrades(opts: { symbol?: string; account?: string; limit?: number } = {}) {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.symbol) {
    where.push("symbol LIKE ?");
    args.push(`%${opts.symbol.toUpperCase()}%`);
  }
  if (opts.account) {
    where.push("account = ?");
    args.push(opts.account);
  }
  const sql = `SELECT * FROM trades ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY close_time DESC, id DESC LIMIT ?`;
  args.push(opts.limit ?? 500);
  return getDb().prepare(sql).all(...args) as Trade[];
}

export function allTrades() {
  return getDb()
    .prepare("SELECT * FROM trades ORDER BY close_time ASC, id ASC")
    .all() as Trade[];
}

export function getTrade(id: number) {
  return getDb().prepare("SELECT * FROM trades WHERE id = ?").get(id) as Trade | undefined;
}

export function insertTrade(t: NewTrade) {
  const stmt = getDb().prepare(`
    INSERT INTO trades (ticket, account, symbol, direction, volume, open_price, close_price, sl, tp,
      open_time, close_time, commission, swap, profit, setup, session, notes, screenshot, emotion,
      source, created_at)
    VALUES (@ticket, @account, @symbol, @direction, @volume, @open_price, @close_price, @sl, @tp,
      @open_time, @close_time, @commission, @swap, @profit, @setup, @session, @notes, @screenshot,
      @emotion, @source, @created_at)
  `);
  const info = stmt.run({
    ticket: t.ticket ?? null,
    account: t.account ?? null,
    symbol: t.symbol,
    direction: t.direction,
    volume: t.volume,
    open_price: t.open_price ?? null,
    close_price: t.close_price ?? null,
    sl: t.sl ?? null,
    tp: t.tp ?? null,
    open_time: t.open_time ?? null,
    close_time: t.close_time,
    commission: t.commission ?? 0,
    swap: t.swap ?? 0,
    profit: t.profit,
    setup: t.setup ?? null,
    session: t.session ?? null,
    notes: t.notes ?? null,
    screenshot: t.screenshot ?? null,
    emotion: t.emotion ?? null,
    source: t.source ?? "manual",
    created_at: new Date().toISOString(),
  });
  return Number(info.lastInsertRowid);
}

/** Jumlah desimal harga per simbol, dari tabel hasil sync MT5. */
export function symbolDigits(): Record<string, number> {
  const map: Record<string, number> = {};
  try {
    const rows = getDb().prepare("SELECT name, digits FROM symbols").all() as {
      name: string;
      digits: number | null;
    }[];
    for (const r of rows) map[r.name] = r.digits ?? 2;
  } catch {
    // tabel symbols belum ada (database baru): pakai default 2
  }
  return map;
}

export function telegramTrades(limit = 100) {
  return getDb()
    .prepare(
      "SELECT * FROM trades WHERE source = 'telegram' OR screenshot IS NOT NULL ORDER BY created_at DESC LIMIT ?",
    )
    .all(limit) as Trade[];
}

export function countTrades() {
  const r = getDb().prepare("SELECT COUNT(*) AS n FROM trades").get() as { n: number };
  return r.n;
}

export function accounts() {
  return (
    getDb()
      .prepare("SELECT DISTINCT account FROM trades WHERE account IS NOT NULL ORDER BY account")
      .all() as { account: string }[]
  ).map((r) => r.account);
}

export function symbols() {
  return (
    getDb()
      .prepare("SELECT DISTINCT symbol FROM trades ORDER BY symbol")
      .all() as { symbol: string }[]
  ).map((r) => r.symbol);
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
