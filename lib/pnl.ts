import { symbolSpec } from "./trades";

/** Hitung profit kotor dari harga entry/exit, lot, dan spesifikasi simbol MT5. */
export async function calcProfit(
  symbol: string,
  direction: "buy" | "sell",
  volume: number,
  openPrice: number,
  closePrice: number,
) {
  const spec = await symbolSpec(symbol);
  const diff = direction === "buy" ? closePrice - openPrice : openPrice - closePrice;
  if (spec?.tick_size && spec?.tick_value) {
    return {
      profit: Math.round((diff / spec.tick_size) * spec.tick_value * volume * 100) / 100,
      note: "akurat",
    };
  }
  if (spec?.contract_size) {
    return { profit: Math.round(diff * spec.contract_size * volume * 100) / 100, note: "perkiraan" };
  }
  return { profit: 0, note: "tidak diketahui" };
}
