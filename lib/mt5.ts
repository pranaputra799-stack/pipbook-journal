import type { NewTrade } from "./types";

/**
 * Tolerant parser for MT5 history exports.
 * Accepts the HTML report (History -> Report) and CSV/TSV exports.
 */

export type ParseResult = {
  trades: NewTrade[];
  skipped: number;
  error?: string;
};

const COLUMN_ALIASES: Record<string, string[]> = {
  ticket: ["ticket", "order", "deal", "position", "orderid"],
  symbol: ["symbol", "item", "market", "instrument", "pair"],
  direction: ["type", "side", "action", "kind", "direction"],
  volume: ["volume", "lots", "size", "qty", "quantity", "volumelots"],
  open_price: ["openprice", "priceopen", "open", "price", "entryprice", "priceentry"],
  close_price: ["closeprice", "priceclose", "close", "exitprice", "priceexit"],
  sl: ["sl", "stoploss", "s/l"],
  tp: ["tp", "takeprofit", "t/p"],
  open_time: ["opentime", "timeopen", "time", "opendate", "opendatetime", "opened"],
  close_time: ["closetime", "timeclose", "closedate", "closeddatetime", "closed"],
  commission: ["commission", "comm", "fee", "fees", "commissions"],
  swap: ["swap", "rollover"],
  profit: ["profit", "pl", "profitloss", "pnl", "result", "grossprofit"],
  account: ["account", "accountnumber", "login"],
};

/** Remove accents, spaces and symbols so headers can be compared. */
function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9/]/g, "")
    .trim();
}

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

function splitDelimited(line: string, delimiter: string) {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === delimiter && !quoted) {
      cells.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function detectDelimiter(lines: string[]) {
  const sample = lines.filter((l) => l.trim().length > 0).slice(0, 40);
  const candidates = ["\t", ";", ",", "|"];
  let best = ",";
  let bestScore = 0;
  for (const d of candidates) {
    let score = 0;
    for (const line of sample) score += splitDelimited(line, d).length;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function htmlRows(text: string): string[][] {
  const rows: string[][] = [];
  const rowMatches = text.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  for (const row of rowMatches) {
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      decodeEntities(m[1].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim(),
    );
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function toRows(text: string): string[][] {
  if (/<table[\s>]/i.test(text)) return htmlRows(text);
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const delimiter = detectDelimiter(lines);
  return lines.map((line) => splitDelimited(line, delimiter)).filter((r) => r.some((c) => c));
}

function headerIndex(row: string[]) {
  const keys = row.map(norm);
  let hits = 0;
  for (const aliases of Object.values(COLUMN_ALIASES)) {
    if (keys.some((k) => aliases.includes(k))) hits++;
  }
  const hasProfit = keys.some((k) => COLUMN_ALIASES.profit.includes(k));
  const hasSymbol = keys.some((k) => COLUMN_ALIASES.symbol.includes(k));
  return hits >= 3 && hasProfit && hasSymbol;
}

/** Map header names to field names; second "price"/"time" columns become close values. */
function mapColumns(header: string[]) {
  const map: Record<string, number> = {};
  const used: Record<string, number> = {};
  header.forEach((raw, i) => {
    const key = norm(raw);
    const field = Object.keys(COLUMN_ALIASES).find((f) => COLUMN_ALIASES[f].includes(key));
    if (!field) return;
    const times = used[field] ?? 0;
    used[field] = times + 1;
    if (times === 0) map[field] = i;
    else if (field === "open_price") map.close_price = i;
    else if (field === "open_time") map.close_time = i;
  });
  return map;
}

function num(raw: string | undefined): number {
  if (!raw) return 0;
  let s = raw.replace(/[\s\u00a0]/g, "").replace(/[^\d.,\-+]/g, "");
  if (!s) return 0;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) s = s.replace(/,/g, "");
  else if (hasComma && !hasDot) s = s.replace(",", ".");
  const v = Number(s);
  return Number.isFinite(v) ? v : 0;
}

function numOpt(raw: string | undefined): number | null {
  if (!raw || raw.trim() === "") return null;
  const v = num(raw);
  return v === 0 ? null : v;
}

function direction(raw: string | undefined): "buy" | "sell" | null {
  const v = (raw ?? "").toLowerCase();
  if (/(^|\b)(buy|long|beli)/.test(v)) return "buy";
  if (/(^|\b)(sell|short|jual)/.test(v)) return "sell";
  return null;
}

function isoDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})[ T]?(\d{1,2})?:?(\d{2})?:?(\d{2})?/);
  if (m) {
    const [, y, mo, d, h = "00", mi = "00", se = "00"] = m;
    return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}T${h.padStart(2, "0")}:${mi}:${se}`;
  }
  m = s.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})[ T]?(\d{1,2})?:?(\d{2})?:?(\d{2})?/);
  if (m) {
    const [, d, mo, y, h = "00", mi = "00", se = "00"] = m;
    return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}T${h.padStart(2, "0")}:${mi}:${se}`;
  }
  return null;
}

export function parseMt5History(text: string): ParseResult {
  const rows = toRows(text);
  const headerAt = rows.findIndex(headerIndex);
  if (headerAt === -1) {
    return {
      trades: [],
      skipped: 0,
      error:
        "Judul kolom tidak ditemukan. Ekspor riwayat dari MT5 (History > klik kanan > Report atau Export) lalu unggah file itu.",
    };
  }
  const map = mapColumns(rows[headerAt]);
  const trades: NewTrade[] = [];
  let skipped = 0;

  for (const row of rows.slice(headerAt + 1)) {
    const get = (f: string) => (map[f] !== undefined ? row[map[f]] : undefined);
    const dir = direction(get("direction"));
    const symbol = (get("symbol") ?? "").trim();
    if (!dir || !symbol) {
      skipped++;
      continue;
    }
    const close_time = isoDate(get("close_time")) ?? isoDate(get("open_time"));
    if (!close_time) {
      skipped++;
      continue;
    }
    const ticket = (get("ticket") ?? "").trim() || null;
    trades.push({
      ticket,
      account: (get("account") ?? "").trim() || null,
      symbol: symbol.toUpperCase(),
      direction: dir,
      volume: num(get("volume")),
      open_price: numOpt(get("open_price")),
      close_price: numOpt(get("close_price")),
      sl: num(get("sl")) || null,
      tp: num(get("tp")) || null,
      open_time: isoDate(get("open_time")),
      close_time,
      commission: num(get("commission")),
      swap: num(get("swap")),
      profit: num(get("profit")),
      source: "import",
    });
  }

  return { trades, skipped };
}
