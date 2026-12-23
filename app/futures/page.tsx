import { FuturesSimulator, type DailyPoint } from "@/components/futures-simulator";
import {
  FUTURES_MODELS,
  FUTURES_PLANS,
  fmtCompact,
  fmtUsd,
  plansForModel,
} from "@/lib/futures";
import { loadSettings } from "@/lib/db";
import { allTrades, dailyPnl } from "@/lib/trades";

export const dynamic = "force-dynamic";

export default async function FuturesPage() {
  const [{ currency }, trades] = await Promise.all([loadSettings(), allTrades()]);
  const dailyMap = dailyPnl(trades);
  const daily: DailyPoint[] = [...dailyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, pnl]) => ({ date, pnl: Math.round(pnl * 100) / 100 }));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Futures Simulator</h1>
          <p className="sub">
            Simulasi challenge &amp; FundedNext Account ala FundedNext Futures — cek target profit,
            trailing drawdown, consistency, dan estimasi reward sebelum beli challenge.
          </p>
        </div>
        <a
          className="btn"
          href="https://fundednext.com/futures"
          target="_blank"
          rel="noreferrer"
        >
          Situs resmi FundedNext Futures ↗
        </a>
      </div>

      <FuturesSimulator daily={daily} currency={currency} />

      <div className="card">
        <div className="card-title-row">
          <h2>Aturan umum FundedNext Futures</h2>
          <span className="tag">Desember 2026</span>
        </div>
        <ul className="f-rules-list">
          <li>
            <strong>EOD trailing drawdown</strong>: batas rugi dihitung dari saldo akhir hari
            tertinggi, naik mengikuti profit dan berhenti di kunci <em>saldo awal + $100</em>. Breach
            max loss = akun ditutup.
          </li>
          <li>
            <strong>Daily loss limit</strong> bersifat soft breach: trading berhenti sampai hari
            berikutnya (reset 5:00 PM CT), akun tidak langsung gagal. Flex tidak punya DLL.
          </li>
          <li>
            <strong>Consistency rule</strong>: Flex 40% di fase challenge (target dihitung ulang
            kalau satu hari profit melebihi 40% target); Rapid Pro 40% di fase funded (syarat
            withdraw); Rapid Daily tanpa consistency.
          </li>
          <li>
            <strong>Jam trading</strong>: semua posisi wajib flat pukul 3:10 PM CT (sistem tutup
            otomatis), buka lagi 5:00 PM CT. Tidak boleh hold overnight atau weekend.
          </li>
          <li>
            <strong>Lain-lain</strong>: news trading diperbolehkan, hedging tidak diperbolehkan, bot/EA
            boleh (tanpa dukungan teknis), micro-scalping (trade &lt;10 detik) yang ≥40% profit tidak
            dihitung. Akun tidak aktif 30 hari berturut-turut = breach/deactivated.
          </li>
          <li>
            <strong>Platform</strong>: NinjaTrader, Tradovate, TradingView. Biaya sekali bayar, tanpa
            activation fee. Model Direct tidak ditampilkan di simulator ini.
          </li>
        </ul>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2>Daftar model, ukuran akun, &amp; aturan</h2>
          <span className="small muted">Harga bisa berubah / ada kode promo di situs resmi</span>
        </div>
        <div className="table-wrap">
          <table className="f-rules-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Akun</th>
                <th style={{ textAlign: "right" }}>Target</th>
                <th style={{ textAlign: "right" }}>Max loss (EOD)</th>
                <th style={{ textAlign: "right" }}>DLL</th>
                <th>Consistency</th>
                <th style={{ textAlign: "right" }}>Reward</th>
                <th>Kontrak</th>
                <th style={{ textAlign: "right" }}>Harga pertama</th>
                <th style={{ textAlign: "right" }}>Harga normal</th>
                <th>Payout</th>
              </tr>
            </thead>
            <tbody>
              {FUTURES_PLANS.map((p) => {
                const m = FUTURES_MODELS.find((x) => x.id === p.model)!;
                const cons = p.consistencyChallenge
                  ? `${p.consistencyChallenge}% challenge`
                  : p.consistencyFunded
                    ? `${p.consistencyFunded}% funded`
                    : "—";
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>{m.name}</strong>
                    </td>
                    <td>{fmtCompact(p.size)}</td>
                    <td style={{ textAlign: "right" }}>
                      {p.target > 0 ? fmtUsd(p.target, { decimals: 0 }) : "—"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {fmtUsd(p.maxLoss, { decimals: 0 })} → lock {fmtUsd(p.lockAt, { decimals: 0 })}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {p.dailyLoss ? fmtUsd(p.dailyLoss, { decimals: 0 }) : "—"}
                    </td>
                    <td>{cons}</td>
                    <td style={{ textAlign: "right" }}>{p.rewardShare}%</td>
                    <td>
                      {p.minis} mini / {p.micros} micro
                    </td>
                    <td style={{ textAlign: "right" }}>{fmtUsd(p.priceFirst)}</td>
                    <td style={{ textAlign: "right" }} className="muted">
                      {fmtUsd(p.priceRegular)}
                    </td>
                    <td>{p.payoutText}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="f-legend">
          {FUTURES_MODELS.map((m) => (
            <p key={m.id} className="small muted">
              <strong>{m.name}</strong> — {m.tagline}.{" "}
              {plansForModel(m.id)
                .map((p) => `${fmtCompact(p.size)}`)
                .join(" / ")}
              . {m.consistencyNote}.
            </p>
          ))}
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Catatan: halaman ini alat simulasi edukasi, bukan produk resmi FundedNext. Aturan, harga,
          dan promo dapat berubah — selalu cek{" "}
          <a
            href="https://fundednext.com/futures"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "underline" }}
          >
            fundednext.com/futures
          </a>{" "}
          dan help center resmi sebelum membeli challenge.
        </p>
      </div>
    </>
  );
}
