import Link from "next/link";
import { loadSettings } from "@/lib/db";
import { allTrades, dailyPnl } from "@/lib/trades";
import { CalendarView, type CalendarTrade } from "@/components/calendar-view";
import { money, signed } from "@/lib/format";
import { netPnl } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string; u?: string }>;
}) {
  const sp = await searchParams;
  const now = new Date();
  const year = Number(sp.y) || now.getFullYear();
  const month = Number(sp.m) || now.getMonth() + 1;
  const mode: "money" | "pct" = sp.u === "pct" ? "pct" : "money";
  const [{ currency, initialBalance }, trades] = await Promise.all([
    loadSettings(),
    allTrades(),
  ]);
  const daily = dailyPnl(trades);

  const tradesByDay: Record<string, CalendarTrade[]> = {};
  for (const t of trades) {
    const day = t.close_time.slice(0, 10);
    (tradesByDay[day] ??= []).push({
      id: t.id,
      symbol: t.symbol,
      direction: t.direction,
      volume: t.volume,
      close_time: t.close_time,
      net: netPnl(t),
      setup: t.setup,
    });
  }

  // Persen harian dihitung dari saldo sebelum hari itu, bukan dari modal awal,
  // supaya angka tetap masuk akal saat saldo sudah berubah banyak.
  const pctByDay = new Map<string, number>();
  let balance = initialBalance;
  for (const [day, value] of [...daily.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    pctByDay.set(day, balance > 0 ? (value / balance) * 100 : 0);
    balance += value;
  }

  const start = new Date(Date.UTC(year, month - 1, 1));
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const next = new Date(Date.UTC(year, month, 1));
  const q = (d: Date, u = mode) =>
    `/calendar?y=${d.getUTCFullYear()}&m=${d.getUTCMonth() + 1}${u === "pct" ? "&u=pct" : ""}`;

  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
  const entries = [...daily.entries()].filter(([d]) => d.startsWith(monthPrefix));
  const best = [...entries].sort((a, b) => b[1] - a[1])[0];
  const worst = [...entries].sort((a, b) => a[1] - b[1])[0];
  const monthPct = entries.reduce((sum, [d]) => sum + (pctByDay.get(d) ?? 0), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Kalender P/L</h1>
          <p className="sub">
            {entries.length} hari trading · total bulan ini{" "}
            <strong className={monthPct > 0 ? "pos" : monthPct < 0 ? "neg" : "muted"}>
              {monthPct > 0 ? "+" : ""}
              {monthPct.toFixed(2).replace(".", ",")}%
            </strong>
            {best ? ` · terbaik ${best[0]}` : ""}
            {worst ? ` · terburuk ${worst[0]}` : ""}
          </p>
        </div>
        <div className="row">
          <div className="seg">
            <Link className={mode === "money" ? "on" : ""} href={q(start, "money")}>
              Dollar
            </Link>
            <Link className={mode === "pct" ? "on" : ""} href={q(start, "pct")}>
              Persen
            </Link>
          </div>
          <Link className="btn" href={q(prev)}>
            ← Sebelum
          </Link>
          <Link className="btn" href={`/calendar${mode === "pct" ? "?u=pct" : ""}`}>
            Bulan ini
          </Link>
          <Link className="btn" href={q(next)}>
            Berikut →
          </Link>
        </div>
      </div>

      <CalendarView
        year={year}
        month={month}
        daily={Object.fromEntries(daily.entries())}
        pctByDay={Object.fromEntries(pctByDay.entries())}
        tradesByDay={tradesByDay}
        mode={mode}
        currency={currency}
      />

      <div className="card">
        <h2>Semua hari trading</h2>
        {daily.size === 0 ? (
          <p className="small muted">Belum ada trade.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th style={{ textAlign: "right" }}>Net P/L</th>
                  <th style={{ textAlign: "right" }}>Persen</th>
                </tr>
              </thead>
              <tbody>
                {[...daily.entries()]
                  .sort((a, b) => b[0].localeCompare(a[0]))
                  .slice(0, 30)
                  .map(([day, value]) => {
                    const p = pctByDay.get(day) ?? 0;
                    return (
                      <tr key={day}>
                        <td>{day}</td>
                        <td
                          className={value > 0 ? "pos" : value < 0 ? "neg" : "muted"}
                          style={{ textAlign: "right", fontWeight: 600 }}
                        >
                          {money(value, currency)}
                        </td>
                        <td
                          className={p > 0 ? "pos" : p < 0 ? "neg" : "muted"}
                          style={{ textAlign: "right" }}
                        >
                          {p > 0 ? "+" : ""}
                          {p.toFixed(2).replace(".", ",")}%
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
