import { money, signed } from "@/lib/format";

const DOW = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

export function CalendarView({
  year,
  month, // 1-12
  daily,
  pctByDay,
  mode,
  currency,
}: {
  year: number;
  month: number;
  daily: Map<string, number>;
  pctByDay: Map<string, number>;
  mode: "money" | "pct";
  currency: string;
}) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Monday-first offset
  const offset = (first.getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  let monthTotal = 0;
  let green = 0;
  let red = 0;
  for (const [day, value] of daily) {
    if (!day.startsWith(prefix)) continue;
    monthTotal += value;
    if (value > 0) green++;
    else if (value < 0) red++;
  }

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>
          {new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("id-ID", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </h2>
        <div className="small muted">
          Total bulan ini:{" "}
          <strong className={monthTotal > 0 ? "pos" : monthTotal < 0 ? "neg" : "muted"}>
            {signed(monthTotal, currency)}
          </strong>{" "}
          · {green} hari profit · {red} hari loss
        </div>
      </div>

      <div className="cal-grid" style={{ marginBottom: 6 }}>
        {DOW.map((d) => (
          <div key={d} className="cal-dow">
            {d}
          </div>
        ))}
      </div>
      <div className="cal-grid">
        {cells.map((day, i) => {
          if (day === null) return <div key={`b${i}`} className="cal-cell blank" />;
          const key = `${prefix}-${String(day).padStart(2, "0")}`;
          const value = daily.get(key);
          const pctValue = pctByDay.get(key) ?? 0;
          const cls = value === undefined ? "" : value > 0 ? "win" : value < 0 ? "loss" : "";
          const shown =
            mode === "pct"
              ? `${pctValue > 0 ? "+" : ""}${pctValue.toFixed(2)}%`
              : signed(value ?? 0, currency);
          return (
            <div
              key={key}
              className={`cal-cell ${cls}`}
              title={
                value === undefined
                  ? "Tidak ada trade"
                  : `${signed(value, currency)} (${pctValue > 0 ? "+" : ""}${pctValue.toFixed(2)}%)`
              }
            >
              <div className="day">{day}</div>
              {value !== undefined ? (
                <div className={`pnl ${value > 0 ? "pos" : value < 0 ? "neg" : "muted"}`}>
                  {shown}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
