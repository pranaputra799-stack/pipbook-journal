// Data aturan & harga FundedSquad 1-Step Lite, 1-Step Flex, dan Instant Flex.
// Sumber: fundedsquad.com/1-step, fundedsquad.com/instant, fundedsquad.com/pricing,
// intercom.help/fundedsquad (One-Step Lite / One-Step Flex / Instant Flex Overview /
// Daily Drawdown / 20% Evaluation Bonus / 1 Step Model Scaling Plan), Desember 2026.
// Aturan & harga bisa berubah — cek ulang di situs resmi sebelum membeli.

export type SquadModelId = "lite" | "flex" | "instant_flex";

export type SquadModel = {
  id: SquadModelId;
  name: string;
  tagline: string;
  instant: boolean;
  targetPct: number;
  dailyLossPct: number;
  maxLossPct: number;
  minDays: number;
  minDayProfitPct: number;
  leverage: string;
  payoutText: string;
  bonusPct: number;
  splitPct: number;
  splitAddonPct: number;
  floatingRulePct: number;
  lowSplitPct: number;
  feeRefundable: boolean;
};

export const SQUAD_RULES = {
  minDays: 3,
  minDayProfitPct: 0.5,
  dailyLossPct: 3,
  dailyReset: "00:00 UTC",
  floatingRulePct: 1.5,
  lowSplitPct: 20,
  splitPct: 80,
  splitAddonPct: 100,
  bonusPct: 20,
  bonusUnlockSharePct: 5,
  minPayout: 100,
  instantMinPayout: 100,
  instantMaxPayoutPct: 4,
  payoutNote: "99% reward diproses dalam 48 jam",
};

export const SQUAD_MODELS: SquadModel[] = [
  {
    id: "lite",
    name: "1-Step Lite",
    tagline: "Target 8% · drawdown static 7% · leverage 1:100",
    instant: false,
    targetPct: 8,
    dailyLossPct: 3,
    maxLossPct: 7,
    minDays: 3,
    minDayProfitPct: 0.5,
    leverage: "1:100",
    payoutText: "Bi-weekly (on-demand dengan add-on)",
    bonusPct: 0,
    splitPct: 80,
    splitAddonPct: 100,
    floatingRulePct: 1.5,
    lowSplitPct: 20,
    feeRefundable: true,
  },
  {
    id: "flex",
    name: "1-Step Flex",
    tagline: "Target 9% · drawdown static 10% · bonus evaluasi 20%",
    instant: false,
    targetPct: 9,
    dailyLossPct: 3,
    maxLossPct: 10,
    minDays: 3,
    minDayProfitPct: 0.5,
    leverage: "1:50",
    payoutText: "Bi-weekly",
    bonusPct: 20,
    splitPct: 80,
    splitAddonPct: 100,
    floatingRulePct: 1.5,
    lowSplitPct: 20,
    feeRefundable: true,
  },
  {
    id: "instant_flex",
    name: "Instant Flex",
    tagline: "Langsung funded · DD static 5% · tanpa consistency",
    instant: true,
    targetPct: 0,
    dailyLossPct: 3,
    maxLossPct: 5,
    minDays: 4,
    minDayProfitPct: 0.5,
    leverage: "FX 1:50 · Gold & Indices 1:10 · Crypto 1:2",
    payoutText: "On-demand (maks 4% per payout)",
    bonusPct: 0,
    splitPct: 70,
    splitAddonPct: 90,
    floatingRulePct: 1,
    lowSplitPct: 20,
    feeRefundable: false,
  },
];

export type SquadPlan = {
  id: string;
  model: SquadModelId;
  size: number;
  price: number;
  target: number;
  dailyLoss: number;
  maxLoss: number;
  maxLossFloor: number;
  minDayProfit: number;
  bonusAmount: number;
};

const PRICES: Record<SquadModelId, { size: number; price: number }[]> = {
  lite: [
    { size: 5000, price: 89 },
    { size: 10000, price: 139 },
    { size: 25000, price: 289 },
    { size: 50000, price: 469 },
    { size: 100000, price: 729 },
    { size: 200000, price: 1299 },
  ],
  flex: [
    { size: 5000, price: 89 },
    { size: 10000, price: 139 },
    { size: 25000, price: 319 },
    { size: 50000, price: 519 },
    { size: 100000, price: 799 },
    { size: 200000, price: 1399 },
  ],
  instant_flex: [
    { size: 2500, price: 69 },
    { size: 5000, price: 119 },
    { size: 10000, price: 219 },
    { size: 25000, price: 479 },
    { size: 50000, price: 779 },
    { size: 100000, price: 1299 },
    { size: 200000, price: 2399 },
  ],
};

function sizeKey(size: number) {
  return `${String(size / 1000).replace(".", "_")}k`;
}

export const SQUAD_PLANS: SquadPlan[] = SQUAD_MODELS.flatMap((m) =>
  PRICES[m.id].map(({ size, price }) => ({
    id: `${m.id}-${sizeKey(size)}`,
    model: m.id,
    size,
    price,
    target: size * (m.targetPct / 100),
    dailyLoss: size * (m.dailyLossPct / 100),
    maxLoss: size * (m.maxLossPct / 100),
    maxLossFloor: size * (1 - m.maxLossPct / 100),
    minDayProfit: size * (m.minDayProfitPct / 100),
    bonusAmount: m.bonusPct > 0 ? size * (m.targetPct / 100) * (m.bonusPct / 100) : 0,
  })),
);

export function getSquadModel(id: SquadModelId) {
  return SQUAD_MODELS.find((m) => m.id === id) ?? SQUAD_MODELS[0];
}

export function getSquadPlan(id: string) {
  return SQUAD_PLANS.find((p) => p.id === id) ?? SQUAD_PLANS.find((p) => p.id === "lite-50k")!;
}

export function squadPlansForModel(model: SquadModelId) {
  return SQUAD_PLANS.filter((p) => p.model === model);
}
