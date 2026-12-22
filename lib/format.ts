export function money(value: number, currency = "USD") {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const body = abs.toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${currency === "USD" ? "$" : ""}${body}${currency === "USD" ? "" : " " + currency}`;
}

export function signed(value: number, currency = "USD") {
  return `${value > 0 ? "+" : ""}${money(value, currency)}`;
}

export function pct(value: number) {
  return `${value.toFixed(1).replace(".", ",")}%`;
}

export function num(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("id-ID", { maximumFractionDigits: digits });
}

/** Harga dengan jumlah desimal sesuai simbol (0,00001 untuk EURUSD, 2 untuk XAUUSD). */
export function price(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("id-ID", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function dateTime(iso: string | null) {
  if (!iso) return "—";
  const [d, t] = iso.split("T");
  return `${d} ${(t ?? "").slice(0, 5)}`.trim();
}

export function dateOnly(iso: string | null) {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

export function toneClass(value: number) {
  if (value > 0) return "pos";
  if (value < 0) return "neg";
  return "muted";
}
