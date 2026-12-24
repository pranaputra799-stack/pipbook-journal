import { InstantSimulator } from "@/components/instant-simulator";
import type { DailyPoint } from "@/components/futures-simulator";
import { loadSettings } from "@/lib/db";
import { allTrades, dailyPnl } from "@/lib/trades";

export const dynamic = "force-dynamic";

export default async function InstantPage() {
  const [{ currency }, trades] = await Promise.all([loadSettings(), allTrades()]);
  const dailyMap = dailyPnl(trades);
  const daily: DailyPoint[] = [...dailyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, pnl]) => ({ date, pnl: Math.round(pnl * 100) / 100 }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Instant Funding Simulator</h1>
          <p className="sub">
            Simulasi paket <strong>Instant Funding Pro</strong> (tanpa evaluasi) memakai P/L harian
            jurnalmu — cek target lock-in +5%, smart drawdown 10% → 5%, jadwal payout, dan estimasi
            reward 80%.
          </p>
        </div>
        <a
          className="btn"
          href="https://instantfunding.com/help/instant-funding-program/"
          target="_blank"
          rel="noreferrer"
        >
          Aturan resmi ↗
        </a>
      </div>

      <InstantSimulator daily={daily} currency={currency} />

      <div className="card">
        <div className="card-title-row">
          <h2>Aturan Instant Funding Pro</h2>
          <span className="tag">Desember 2026</span>
        </div>
        <ul className="f-rules-list">
          <li>
            <strong>Tanpa profit target</strong> — tapi untuk request payout kamu harus mencapai{" "}
            <strong>+5%</strong> lebih dulu. Tidak ada daily drawdown, tidak ada consistency rule,
            tidak ada minimum hari trading.
          </li>
          <li>
            <strong>Smart Drawdown 10% → 5%</strong>: floor awal {`-10%`} dari starting balance.
            Begitu saldo naik +5%, floor naik dan <strong>terkunci permanen di -5%</strong> dari
            starting balance.
          </li>
          <li>
            <strong>Risk per trade idea 3%</strong> dari starting balance — hard breach. Posisi
            searah di instrumen yang sama yang dibuka ulang dalam 10 menit dihitung ide yang sama.
          </li>
          <li>
            <strong>Payout</strong>: pertama 14 hari setelah trade pertama, berikutnya tiap 7 hari
            selama ada trade baru. Minimum withdrawal <strong>$25</strong>, split 80% (90% dengan
            add-on).
          </li>
          <li>
            <strong>Scaling</strong>: tiap +10% saldo digandakan, sampai $1,28 juta. Jumat wajib
            flat dan hindari entry ±4 menit sekitar news high-impact tanpa add-on Swing.
          </li>
          <li>
            <strong>Dilarang</strong>: HFT (trade ≤60 detik atau frekuensi tidak wajar), grid,
            martingale, copy trading dari akun lain, EA publik pihak ketiga.
          </li>
        </ul>
      </div>
    </>
  );
}
