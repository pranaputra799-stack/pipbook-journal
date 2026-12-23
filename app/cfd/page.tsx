import { CfdSimulator } from "@/components/cfd-simulator";
import type { DailyPoint } from "@/components/futures-simulator";
import { loadSettings } from "@/lib/db";
import { allTrades, dailyPnl } from "@/lib/trades";
import { fmtCompact, fmtUsd } from "@/lib/futures";
import { WMT_PLANS, WMT_RULES } from "@/lib/wmt";

export const dynamic = "force-dynamic";

export default async function CfdPage() {
  const [{ currency }, trades] = await Promise.all([loadSettings(), allTrades()]);
  const dailyMap = dailyPnl(trades);
  const daily: DailyPoint[] = [...dailyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, pnl]) => ({ date, pnl: Math.round(pnl * 100) / 100 }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>CFD Simulator</h1>
          <p className="sub">
            Simulasi paket <strong>WeMasterTrade 1-Phase</strong> (Challenge Package) memakai P/L
            harian jurnalmu — cek target 10%, daily loss 3%, max loss 6%, profit consistency 30%,
            dan estimasi reward 90%.
          </p>
        </div>
        <a
          className="btn"
          href="https://faq.wemastertrade.com/"
          target="_blank"
          rel="noreferrer"
        >
          FAQ WeMasterTrade ↗
        </a>
      </div>

      <CfdSimulator daily={daily} currency={currency} />

      <div className="card">
        <div className="card-title-row">
          <h2>Aturan WeMasterTrade 1-Phase</h2>
          <span className="tag">Desember 2026</span>
        </div>
        <ul className="f-rules-list">
          <li>
            <strong>Phase 1</strong>: profit target <strong>10%</strong>, daily loss limit{" "}
            <strong>{WMT_RULES.dailyLossPct}%</strong> (equity based), max loss{" "}
            <strong>{WMT_RULES.maxLossPct}%</strong> (equity based, static dari saldo awal), profit
            consistency <strong>≤ {WMT_RULES.profitConsistencyPct}%</strong> (profit hari terbaik
            dibanding total profit), tanpa batas waktu &amp; tanpa minimum hari trading.
          </li>
          <li>
            <strong>Daily loss limit</strong> = saldo awal × {WMT_RULES.dailyLossPct}% (nilai tetap),
            dihitung dari nilai tertinggi antara Prev Balance dan Prev Equity awal hari, reset{" "}
            {WMT_RULES.dailyReset}. Kalau tersentuh, akun dianggap violation: posisi dilikuidasi
            otomatis dan harus beli paket baru (bukan soft breach).
          </li>
          <li>
            <strong>Max loss {WMT_RULES.maxLossPct}% static</strong>: equity (termasuk floating)
            tidak boleh turun di bawah {100 - WMT_RULES.maxLossPct}% saldo awal. Floor tetap, tidak
            ikut naik saat profit.
          </li>
          <li>
            <strong>Setelah lulus (Funded Account)</strong>: tanpa target profit, profit share{" "}
            <strong>{WMT_RULES.rewardSharePct}%</strong>, payout {WMT_RULES.payoutCadence.toLowerCase()}{" "}
            (proses rata-rata 24 jam), daily loss {WMT_RULES.dailyLossPct}% &amp; max loss{" "}
            {WMT_RULES.maxLossPct}% tetap berlaku, risk consistency{" "}
            {WMT_RULES.fundedRiskConsistencyPct}% per trade idea (pelanggaran = terminasi langsung,
            tanpa reset/reactivation). Profit consistency tidak diwajibkan di funded.
          </li>
          <li>
            <strong>Aturan profit share 2%</strong> (paket dibeli ≥ 11 Des 2026): kalau rugi harian
            (termasuk floating) melebihi 2% di hari mana pun dalam siklus payout, profit share untuk
            payout tersebut turun menjadi {WMT_RULES.payoutLowSharePct}%.
          </li>
          <li>
            <strong>Fasilitas</strong>: free swap, news trading, hold overnight &amp; weekend, EA
            diperbolehkan; leverage {WMT_RULES.leveragePhase1} di Phase 1 dan{" "}
            {WMT_RULES.leverageFunded} di funded; platform {WMT_RULES.platform}. Biaya sekali bayar,
            tidak ada activation fee. Akun tidak aktif 30 hari berisiko ditutup (cek T&amp;C).
          </li>
        </ul>
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          Catatan sumber: FAQ kategori 1-Phase menyebut Phase 1 memerlukan profit consistency 30%,
          sedangkan artikel FAQ profit consistency (untuk Challenge 2-phase) menyebut Phase 1 tanpa
          consistency. Simulator ini mengikuti ketentuan paket 1-Phase (30%) dan menandai kalau
          syarat belum terpenuhi. Untuk aturan risiko intraday (floating), simulasi memakai P/L
          harian tertutup dari jurnal sebagai perkiraan.
        </p>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2>Daftar ukuran akun &amp; aturan 1-Phase</h2>
          <span className="small muted">Harga &amp; aturan bisa berubah — cek situs resmi</span>
        </div>
        <div className="table-wrap">
          <table className="f-rules-table">
            <thead>
              <tr>
                <th>Akun</th>
                <th style={{ textAlign: "right" }}>Biaya</th>
                <th style={{ textAlign: "right" }}>Target 10%</th>
                <th style={{ textAlign: "right" }}>Daily loss 3%</th>
                <th style={{ textAlign: "right" }}>Max loss 6% (floor)</th>
                <th>Profit consistency (Phase 1)</th>
                <th>Risk consistency (funded)</th>
                <th style={{ textAlign: "right" }}>Profit share</th>
                <th>Payout</th>
              </tr>
            </thead>
            <tbody>
              {WMT_PLANS.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{fmtCompact(p.size)}</strong>
                  </td>
                  <td style={{ textAlign: "right" }}>{fmtUsd(p.price, { decimals: 0 })}</td>
                  <td style={{ textAlign: "right" }}>{fmtUsd(p.target, { decimals: 0 })}</td>
                  <td style={{ textAlign: "right" }}>{fmtUsd(p.dailyLoss, { decimals: 0 })}</td>
                  <td style={{ textAlign: "right" }}>
                    {fmtUsd(p.maxLoss, { decimals: 0 })} ({fmtUsd(p.maxLossFloor, { decimals: 0 })})
                  </td>
                  <td>≤ {p.profitConsistencyPhase1}% hari terbaik</td>
                  <td>{p.riskConsistencyFunded}% per trade idea</td>
                  <td style={{ textAlign: "right" }}>{p.rewardShare}%</td>
                  <td>{WMT_RULES.payoutCadence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ margin: "12px 0 0" }}>
          Sumber:{" "}
          <a
            href="https://faq.wemastertrade.com/"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "underline" }}
          >
            faq.wemastertrade.com
          </a>{" "}
          dan{" "}
          <a
            href="https://wemastertrade.com/"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "underline" }}
          >
            wemastertrade.com
          </a>
          . Halaman ini alat simulasi edukasi, bukan produk resmi WeMasterTrade.
        </p>
      </div>
    </>
  );
}
