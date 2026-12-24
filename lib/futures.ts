// Data aturan & harga FundedNext Futures (deskripsi Desember 2026).
// Sumber: fundednext.com/futures dan helpfutures.fundednext.com.
// Harga bisa berubah / ada promo; selalu cek ulang di situs resmi sebelum membeli.

export type FuturesModelId = "flex" | "rapid_pro" | "rapid_daily";

export type FuturesPlan = {
  id: string;
  model: FuturesModelId;
  size: number;
  priceFirst: number;
  priceRegular: number;
  resetFee: number | null;
  target: number;
  maxLoss: number;
  lockAt: number;
  dailyLoss: number | null;
  consistencyChallenge: number | null;
  consistencyFunded: number | null;
  rewardShare: number;
  minis: number;
  micros: number;
  payoutText: string;
  maxWithdrawal: number | null;
  dllAddon?: { amount: number; priceFirst: number; priceRegular: number };
};

export type FuturesModel = {
  id: FuturesModelId;
  name: string;
  tagline: string;
  hasChallenge: boolean;
  consistencyNote: string;
};

export const FUTURES_MODELS: FuturesModel[] = [
  {
    id: "flex",
    name: "Flex",
    tagline: "Challenge 1 fase termurah · reward 95%",
    hasChallenge: true,
    consistencyNote: "40% saat challenge saja, tanpa consistency setelah funded",
  },
  {
    id: "rapid_pro",
    name: "Rapid Pro",
    tagline: "Lulus 1 hari · tanpa DLL · reward 90%",
    hasChallenge: true,
    consistencyNote: "Tanpa consistency saat challenge, 40% setelah funded (syarat withdraw)",
  },
  {
    id: "rapid_daily",
    name: "Rapid Daily",
    tagline: "Reward harian · tanpa consistency",
    hasChallenge: true,
    consistencyNote: "Tanpa consistency aturan apa pun; pakai buffer & DLL harian",
  },
];

export const FUTURES_PLANS: FuturesPlan[] = [
  // Flex — 50K / 100K / 150K
  {
    id: "flex-50k",
    model: "flex",
    size: 50000,
    priceFirst: 74.99,
    priceRegular: 141.99,
    resetFee: 82.99,
    target: 2500,
    maxLoss: 1500,
    lockAt: 50100,
    dailyLoss: null,
    consistencyChallenge: 40,
    consistencyFunded: null,
    rewardShare: 95,
    minis: 3,
    micros: 30,
    payoutText: "Tiap 5 benchmark day",
    maxWithdrawal: 1500,
  },
  {
    id: "flex-100k",
    model: "flex",
    size: 100000,
    priceFirst: 144.99,
    priceRegular: 273.99,
    resetFee: 157.99,
    target: 5000,
    maxLoss: 2500,
    lockAt: 100100,
    dailyLoss: null,
    consistencyChallenge: 40,
    consistencyFunded: null,
    rewardShare: 95,
    minis: 5,
    micros: 50,
    payoutText: "Tiap 5 benchmark day",
    maxWithdrawal: 2500,
  },
  {
    id: "flex-150k",
    model: "flex",
    size: 150000,
    priceFirst: 259.99,
    priceRegular: 490.99,
    resetFee: 284.99,
    target: 8000,
    maxLoss: 4000,
    lockAt: 150100,
    dailyLoss: null,
    consistencyChallenge: 40,
    consistencyFunded: null,
    rewardShare: 95,
    minis: 8,
    micros: 80,
    payoutText: "Tiap 5 benchmark day",
    maxWithdrawal: 4000,
  },
  // Rapid Pro — 25K / 50K / 100K
  {
    id: "rapid_pro-25k",
    model: "rapid_pro",
    size: 25000,
    priceFirst: 64.99,
    priceRegular: 125.99,
    resetFee: null,
    target: 1500,
    maxLoss: 1000,
    lockAt: 25100,
    dailyLoss: null,
    consistencyChallenge: null,
    consistencyFunded: 40,
    rewardShare: 90,
    minis: 2,
    micros: 20,
    payoutText: "Tiap 3 hari",
    maxWithdrawal: 625,
    dllAddon: { amount: 500, priceFirst: 44.99, priceRegular: 54.99 },
  },
  {
    id: "rapid_pro-50k",
    model: "rapid_pro",
    size: 50000,
    priceFirst: 149.99,
    priceRegular: 299.99,
    resetFee: null,
    target: 3000,
    maxLoss: 2000,
    lockAt: 50100,
    dailyLoss: null,
    consistencyChallenge: null,
    consistencyFunded: 40,
    rewardShare: 90,
    minis: 4,
    micros: 40,
    payoutText: "Tiap 3 hari",
    maxWithdrawal: 1250,
    dllAddon: { amount: 1000, priceFirst: 109.99, priceRegular: 134.99 },
  },
  {
    id: "rapid_pro-100k",
    model: "rapid_pro",
    size: 100000,
    priceFirst: 249.99,
    priceRegular: 483.99,
    resetFee: null,
    target: 5000,
    maxLoss: 2500,
    lockAt: 100100,
    dailyLoss: null,
    consistencyChallenge: null,
    consistencyFunded: 40,
    rewardShare: 90,
    minis: 6,
    micros: 60,
    payoutText: "Tiap 3 hari",
    maxWithdrawal: 2500,
    dllAddon: { amount: 1250, priceFirst: 199.99, priceRegular: 239.99 },
  },
  // Rapid Daily — 25K / 50K / 100K
  {
    id: "rapid_daily-25k",
    model: "rapid_daily",
    size: 25000,
    priceFirst: 64.99,
    priceRegular: 125.99,
    resetFee: null,
    target: 1500,
    maxLoss: 1000,
    lockAt: 25100,
    dailyLoss: 500,
    consistencyChallenge: null,
    consistencyFunded: null,
    rewardShare: 90,
    minis: 2,
    micros: 20,
    payoutText: "Harian setelah syarat buffer",
    maxWithdrawal: 625,
  },
  {
    id: "rapid_daily-50k",
    model: "rapid_daily",
    size: 50000,
    priceFirst: 149.99,
    priceRegular: 299.99,
    resetFee: null,
    target: 3000,
    maxLoss: 2000,
    lockAt: 50100,
    dailyLoss: 1000,
    consistencyChallenge: null,
    consistencyFunded: null,
    rewardShare: 90,
    minis: 4,
    micros: 40,
    payoutText: "Harian setelah syarat buffer",
    maxWithdrawal: 1250,
  },
  {
    id: "rapid_daily-100k",
    model: "rapid_daily",
    size: 100000,
    priceFirst: 249.99,
    priceRegular: 483.99,
    resetFee: null,
    target: 5000,
    maxLoss: 2500,
    lockAt: 100100,
    dailyLoss: 1250,
    consistencyChallenge: null,
    consistencyFunded: null,
    rewardShare: 90,
    minis: 6,
    micros: 60,
    payoutText: "Harian setelah syarat buffer",
    maxWithdrawal: 2500,
  },
];

export function getModel(id: FuturesModelId) {
  return FUTURES_MODELS.find((m) => m.id === id)!;
}

export function getPlan(id: string) {
  return FUTURES_PLANS.find((p) => p.id === id)!;
}

export function plansForModel(model: FuturesModelId) {
  return FUTURES_PLANS.filter((p) => p.model === model);
}

export function fmtUsd(n: number, opts: { sign?: boolean; decimals?: number } = {}) {
  const decimals = opts.decimals ?? 2;
  const abs = Math.abs(n);
  const body = abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const sign = n < 0 ? "-" : opts.sign && n > 0 ? "+" : "";
  return `${sign}$${body}`;
}

export function fmtCompact(n: number) {
  if (n >= 1000) {
    const k = n / 1000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `$${n}`;
}
