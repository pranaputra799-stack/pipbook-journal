// Data aturan & harga Instant Funding Pro (Instant Funding / IF Pro Ltd).
// Sumber: instantfunding.com/help/instant-funding-program (Desember 2026).
// Aturan & harga bisa berubah — cek ulang di situs resmi sebelum membeli.

export type IfpPlan = {
  id: string;
  size: number;
  price: number; // harga list sebelum diskon (kode IF30 / FLOW)
};

export const IFP_RULES = {
  maxLossPct: 10, // floor awal: -10% dari starting balance (static)
  lockTriggerPct: 5, // +5% gain mengunci drawdown
  lockedLossPct: 5, // floor setelah lock-in: -5% dari starting balance (permanen)
  riskPerIdeaPct: 3, // hard breach: maks 3% starting balance per trade idea
  minWithdrawal: 25,
  firstPayoutDays: 14, // payout pertama 14 hari setelah trade pertama
  payoutEveryDays: 7, // payout berikutnya tiap 7 hari setelah ada trade baru
  splitPct: 80, // 80% standar, 90% dengan add-on
  splitMaxPct: 90,
  scalePct: 10, // +10% -> saldo digandakan
  maxBalance: 1_280_000,
  inactiveDays: 60,
  commissionPerLotFx: 5, // RAW spread, USD per lot
};

const sizes: { size: number; price: number }[] = [
  { size: 625, price: 44 },
  { size: 1250, price: 84 },
  { size: 2500, price: 129 },
  { size: 5000, price: 239 },
  { size: 10000, price: 459 },
  { size: 20000, price: 899 },
  { size: 40000, price: 1849 },
  { size: 80000, price: 3699 },
  { size: 120000, price: 5499 },
];

export const IFP_PLANS: IfpPlan[] = sizes.map(({ size, price }) => ({
  id: `ifp-${size}`,
  size,
  price,
}));

export function getIfpPlan(id: string) {
  return IFP_PLANS.find((p) => p.id === id) ?? IFP_PLANS[3];
}
