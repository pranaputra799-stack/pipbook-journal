export type Trade = {
  id: number;
  ticket: string | null;
  account: string | null;
  symbol: string;
  direction: "buy" | "sell";
  volume: number;
  open_price: number | null;
  close_price: number | null;
  sl: number | null;
  tp: number | null;
  open_time: string | null;
  close_time: string;
  commission: number;
  swap: number;
  profit: number;
  setup: string | null;
  session: string | null;
  rating: number | null;
  plan_followed: number | null;
  mistakes: string | null;
  notes: string | null;
  screenshot: string | null;
  emotion: string | null;
  source: "manual" | "import" | "sync" | "telegram";
  created_at: string;
};

export function netPnl(t: Trade) {
  return t.profit + t.commission + t.swap;
}

export const EMOTIONS = [
  "Percaya diri",
  "Tenang",
  "Ragu-ragu",
  "Bingung",
  "Takut",
  "Serakah",
  "Marah",
  "Balas dendam",
  "Senang",
  "Bosan",
];

export type NewTrade = {
  ticket?: string | null;
  account?: string | null;
  symbol: string;
  direction: "buy" | "sell";
  volume: number;
  open_price?: number | null;
  close_price?: number | null;
  sl?: number | null;
  tp?: number | null;
  open_time?: string | null;
  close_time: string;
  commission?: number;
  swap?: number;
  profit: number;
  setup?: string | null;
  session?: string | null;
  plan_followed?: number | null;
  notes?: string | null;
  screenshot?: string | null;
  emotion?: string | null;
  source?: "manual" | "import" | "sync" | "telegram";
};
