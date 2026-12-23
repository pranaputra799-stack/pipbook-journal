// Data aturan & harga WeMasterTrade 1-Phase (Challenge Package / Customize 1-Phase).
// Sumber: faq.wemastertrade.com, rp.wemastertrade.com/train/module1.html,
// wemastertrade.com, dan FAQ Daily Loss / Profit Consistency (Desember 2026).
// Aturan & harga bisa berubah — cek ulang di situs resmi sebelum membeli.

export type WmtPlan = {
  id: string;
  size: number;
  price: number;
  target: number;
  dailyLoss: number;
  maxLoss: number;
  maxLossFloor: number;
  profitConsistencyPhase1: number;
  riskConsistencyFunded: number;
  rewardShare: number;
};

export const WMT_RULES = {
  phase1TargetPct: 10,
  dailyLossPct: 3,
  maxLossPct: 6,
  profitConsistencyPct: 30,
  fundedRiskConsistencyPct: 1,
  rewardSharePct: 90,
  payoutLowShareThresholdPct: 2,
  payoutLowSharePct: 35,
  dailyReset: "17:00 ET (New York)",
  payoutCadence: "On demand tiap 7 hari",
  leveragePhase1: "1:100",
  leverageFunded: "1:10 (bisa diatur sampai 1:100)",
  platform: "MT5 & cTrader",
};

const sizes: { size: number; price: number }[] = [
  { size: 10000, price: 45 },
  { size: 25000, price: 100 },
  { size: 50000, price: 175 },
  { size: 100000, price: 320 },
];

export const WMT_PLANS: WmtPlan[] = sizes.map(({ size, price }) => ({
  id: `wmt1p-${Math.round(size / 1000)}k`,
  size,
  price,
  target: size * 0.1,
  dailyLoss: size * 0.03,
  maxLoss: size * 0.06,
  maxLossFloor: size * 0.94,
  profitConsistencyPhase1: 30,
  riskConsistencyFunded: 1,
  rewardShare: 90,
}));

export function getWmtPlan(id: string) {
  return WMT_PLANS.find((p) => p.id === id) ?? WMT_PLANS[2];
}
