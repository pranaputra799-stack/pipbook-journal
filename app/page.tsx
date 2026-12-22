import Link from "next/link";
import { getSetting } from "@/lib/db";
import { allTrades, dailyPnl, equitySeries, groupBy, overview, sessionOf } from "@/lib/trades";
import { money, pct, signed, toneClass, dateTime, num } from "@/lib/format";
import { netPnl } from "@/lib/types";
import { StatCard } from "@/components/stat-card";
import { EquityChart } from "@/components/equity-chart";

export const dynamic = "force-dynamic";

export default function DashboardPage() {
  const currency = getSetting("currency", "USD");
  const initialBalance = Number(getSetting("initial_balance", "0")) || 0;
  const accountLabel = getSetting("account_label", "");
  const trades = allTrades();
  const s = overview(trades);
  const series = equitySeries(trades, initialBalance);
  const balance = series[series.length - 1]?.balance ?? initialBalance;
  const recent = [...trades].reverse().slice(0, 8);

  const bySymbol = groupBy(trades, (t) => t.symbol).slice(0, 6);
  const bySetup = groupBy(trades, (t) => t.setup ?? "Tanpa setup").slice(0, 6);
  const bySession = groupBy(trades, (t) => t.session || sessionOf(t.close_time));
  const days = dailyPnl(trades);
  const bestDay = [...days.entries()].sort((a, b) => b[1] - a[1])[0];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Performance Overview</h1>
          <p className="sub">
            {accountLabel ? `${accountLabel} · ` : ""}
            {s.count} trade tercatat · saldo {money(balance, currency)}
          </p>
        </div>
        <div className="row">
          <Link className="btn" href="/import">
            Import MT5
          </Link>
          <Link className="btn btn-primary" href="/trades#tambah">
            + Catat trade
          </Link>
        </div>
      </div>

      <div className="grid cols-4" style={{ marginBottom: 14 }}>
        <StatCard
          label="Net P/L"
          value={signed(s.net, currency)}
          tone={s.net > 0 ? "pos" : s.net < 0 ? "neg" : undefined}
          hint={initialBalance ? `Dari modal ${money(initialBalance, currency)}` : "Atur modal di Pengaturan"}
        />
        <StatCard label="Win rate" value={pct(s.winRate)} hint={`${trades.filter((t) => netPnl(t) > 0).length} dari ${s.count} trade`} />
        <StatCard
          label="Profit factor"
          value={Number.isFinite(s.profitFactor) ? num(s.profitFactor) : "∞"}
          hint={`Avg win ${signed(s.avgWin, currency)} · avg loss ${signed(s.avgLoss, currency)}`}
        />
        <StatCard
          label="Best / worst"
          value={<span className="pos">{signed(s.best, currency)}</span>}
          hint={`Worst ${signed(s.worst, currency)}`}
        />
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>Equity curve</h2>
          <span className="small muted">
            {bestDay ? `Hari terbaik ${bestDay[0]} · ${signed(bestDay[1], currency)}` : "Belum ada data harian"}
          </span>
        </div>
        <EquityChart points={series} />
        <div className="row small muted" style={{ justifyContent: "space-between" }}>
          <span>Awal {money(series[0]?.balance ?? 0, currency)}</span>
          <span>Sekarang {money(balance, currency)}</span>
        </div>
      </div>

      <div className="grid cols-3" style={{ marginBottom: 14 }}>
        <Breakdown title="Per simbol" rows={bySymbol} currency={currency} />
        <Breakdown title="Per setup" rows={bySetup} currency={currency} />
        <Breakdown title="Per sesi" rows={bySession} currency={currency} />
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Trade terakhir</h2>
          <Link href="/trades" className="small muted">
            Lihat semua →
          </Link>
        </div>
        {recent.length === 0 ? (
          <div className="empty">
            Jurnal masih kosong. <Link href="/import">Import riwayat MT5</Link> atau{" "}
            <Link href="/trades#tambah">catat manual</Link>.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tutup</th>
                  <th>Simbol</th>
                  <th>Arah</th>
                  <th>Lot</th>
                  <th>Setup</th>
                  <th style={{ textAlign: "right" }}>Net P/L</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((t) => {
                  const v = netPnl(t);
                  return (
                    <tr key={t.id}>
                      <td className="muted">{dateTime(t.close_time)}</td>
                      <td>
                        <Link href={`/trades/${t.id}`}>{t.symbol}</Link>
                      </td>
                      <td>
                        <span className={`tag ${t.direction}`}>{t.direction.toUpperCase()}</span>
                      </td>
                      <td>{num(t.volume)}</td>
                      <td className="muted">{t.setup ?? "—"}</td>
                      <td className={toneClass(v)} style={{ textAlign: "right", fontWeight: 600 }}>
                        {signed(v, currency)}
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

function Breakdown({
  title,
  rows,
  currency,
}: {
  title: string;
  rows: { label: string; net: number; count: number; winRate: number }[];
  currency: string;
}) {
  return (
    <div className="card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="small muted">Belum ada data.</p>
      ) : (
        <table>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td style={{ paddingLeft: 0 }}>{r.label}</td>
                <td className="muted small">{pct(r.winRate)}</td>
                <td className={`${toneClass(r.net)}`} style={{ textAlign: "right", fontWeight: 600 }}>
                  {signed(r.net, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
