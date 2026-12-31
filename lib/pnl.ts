import { symbolSpec } from "./trades";

type Spec = {
  tick_size: number | null;
  tick_value: number | null;
  contract_size: number | null;
};

// Nama lain untuk indeks yang sama di MT5. Exness memakai US30 & USTEC (NAS100),
// sedangkan jurnal bisa ditulis US30/US100 (atau DOW/NAS100).
const ALIASES: Record<string, string[]> = {
  US30: ["US30", "DOW", "DJ30", "WS30", "US30CASH", "DOWJONES"],
  US100: ["US100", "USTEC", "NAS100", "NDX", "NDX100", "USTECH", "US100CASH", "NAS100CASH"],
};

// Spesifikasi cadangan kalau simbol belum ada di tabel `symbols` hasil sync MT5.
// Kontrak indeks Exness = 1, tick 0.01 dengan nilai $0.01 → $1 per 1 poin per 1 lot.
const FALLBACK: { match: RegExp; tick_size: number; tick_value: number; contract_size: number }[] = [
  { match: /^(US30|DOW|DJ30|WS30|DOWJONES)/, tick_size: 0.01, tick_value: 0.01, contract_size: 1 },
  { match: /^(US100|USTEC|NAS100|NDX|NDX100|USTECH)/, tick_size: 0.01, tick_value: 0.01, contract_size: 1 },
];

function clean(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function findSpec(symbol: string): Promise<Spec | null> {
  const key = clean(symbol);
  const names = ALIASES[key] ?? [symbol];
  for (const name of names) {
    const spec = await symbolSpec(name);
    if (spec && (spec.tick_size || spec.contract_size)) return spec;
  }
  return null;
}

/** Hitung profit kotor dari harga entry/exit, lot, dan spesifikasi simbol MT5. */
export async function calcProfit(
  symbol: string,
  direction: "buy" | "sell",
  volume: number,
  openPrice: number,
  closePrice: number,
) {
  const diff = direction === "buy" ? closePrice - openPrice : openPrice - closePrice;
  const spec = await findSpec(symbol);
  if (spec?.tick_size && spec?.tick_value) {
    return {
      profit: Math.round((diff / spec.tick_size) * spec.tick_value * volume * 100) / 100,
      note: "akurat",
    };
  }
  if (spec?.contract_size) {
    return { profit: Math.round(diff * spec.contract_size * volume * 100) / 100, note: "perkiraan" };
  }
  const key = clean(symbol);
  const fallback = FALLBACK.find((f) => f.match.test(key.toUpperCase()));
  if (fallback) {
    // Varian kontrak seperti US30_x10 / USTEC_x100 memakai pengali 10 / 100.
    const multMatch = key.match(/x(\d+)$/);
    const mult = multMatch ? Number(multMatch[1]) : 1;
    return {
      profit:
        Math.round(
          (diff / fallback.tick_size) * fallback.tick_value * volume * (mult > 0 ? mult : 1) * 100,
        ) / 100,
      note: "perkiraan",
    };
  }
  return { profit: 0, note: "tidak diketahui" };
}
