import { SquadSimulator } from "@/components/squad-simulator";
import type { DailyPoint } from "@/components/futures-simulator";
import { loadSettings } from "@/lib/db";
import { allTrades, dailyPnl } from "@/lib/trades";
import { fmtCompact, fmtUsd } from "@/lib/futures";
import { SQUAD_MODELS, SQUAD_PLANS, SQUAD_RULES } from "@/lib/squad";

export const dynamic = "force-dynamic";

export default async function SquadPage() {
  const [{ currency }, trades] = await Promise.all([loadSettings(), allTrades()]);
  const dailyMap = dailyPnl(trades);
  const daily: DailyPoint[] = [...dailyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, pnl]) => ({ date, pnl: Math.round(pnl * 100) / 100 }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>FundedSquad Simulator</h1>
          <p className="sub">
            Simulasi paket <strong>FundedSquad 1-Step Lite, 1-Step Flex, &amp; Instant Flex</strong>{" "}
            memakai P/L harian jurnalmu — cek target 8%/9%, drawdown static 5%/7%/10%, syarat minimal
            hari profit, dan estimasi reward.
          </p>
        </div>
        <a
          className="btn"
          href="https://intercom.help/fundedsquad/en/"
          target="_blank"
          rel="noreferrer"
        >
          Help Center FundedSquad ↗
        </a>
      </div>

      <SquadSimulator daily={daily} currency={currency} />

      <div className="card">
        <div className="card-title-row">
          <h2>Aturan FundedSquad 1-Step (Lite &amp; Flex)</h2>
          <span className="tag">Desember 2026</span>
        </div>
        <ul className="f-rules-list">
          <li>
            <strong>1-Step Lite</strong>: target <strong>8%</strong>, daily drawdown{" "}
            <strong>3%</strong>, max loss <strong>7% static</strong>, leverage 1:100, split{" "}
            <strong>80%</strong> (100% dengan add-on), payout bi-weekly (on-demand dengan add-on).
            <br />
            <strong>1-Step Flex</strong>: target <strong>9%</strong>, daily drawdown{" "}
            <strong>3%</strong>, max loss <strong>10% static</strong>, leverage 1:50, split{" "}
            <strong>80%</strong> (100% dengan add-on), payout bi-weekly, plus{" "}
            <strong>bonus evaluasi 20%</strong> dari target awal.
            <br />
            <strong>Instant Flex</strong>: langsung funded tanpa challenge/target profit, ukuran $2,5K
            ($69), $5K ($119), $10K ($219), $25K ($479), $50K ($779), $100K ($1.299), $200K ($2.399);
            daily drawdown <strong>3%</strong>, max loss <strong>5% static</strong>, leverage FX 1:50
            (Gold &amp; Indices 1:10, Crypto 1:2), split <strong>70%</strong> (90% dengan add-on),
            payout <strong>on-demand</strong> (maks 4% per payout, minimal withdraw $100), syarat
            minimal <strong>4 hari profit ≥0,5%</strong>, floating loss rule <strong>1%</strong>{" "}
            (pelanggaran pertama split turun ke 20%, pelanggaran kedua akun ditutup), max risk per
            trade idea 1%, weekend holding hanya dengan add-on, biaya tidak refundable.
          </li>
          <li>
            <strong>Minimal hari trading</strong>: {SQUAD_RULES.minDays} hari yang masing-masing
            profit ≥ {SQUAD_RULES.minDayProfitPct}% saldo awal — berlaku di Phase 1 maupun fase
            funded (syarat payout).
          </li>
          <li>
            <strong>Daily drawdown {SQUAD_RULES.dailyLossPct}%</strong>: dihitung dari nilai
            tertinggi antara balance dan equity saat reset {SQUAD_RULES.dailyReset}; pelanggaran =
            hard breach (akun langsung ditutup, tanpa free retry).
          </li>
          <li>
            <strong>Max loss static</strong> (7% Lite / 10% Flex): floor tetap dari saldo awal
            seumur akun, tidak trailing; dihitung equity termasuk floating. Pelanggaran = hard
            breach.
          </li>
          <li>
            <strong>Tanpa consistency rule</strong> di model mana pun, waktu trading unlimited, EA
            diperbolehkan; biaya sekali bayar, refundable 100% setelah payout ke-2 (menurut review
            pihak ketiga — cek T&amp;C resmi).
          </li>
          <li>
            <strong>Floating risk rule (funded)</strong>: total floating loss gabungan mencapai{" "}
            {SQUAD_RULES.floatingRulePct}% saldo awal → pelanggaran pertama menurunkan profit split
            menjadi {SQUAD_RULES.lowSplitPct}% untuk payout tersebut (berlaku untuk akun yang dibeli
            sejak 24 Nov 2026); pelanggaran kedua menutup akun.
          </li>
          <li>
            <strong>Bonus evaluasi 20% (Flex)</strong>: 20% dari target profit awal (bukan dari
            profit aktual), dibayarkan bersama reward pertama setelah profit share funded mencapai{" "}
            {SQUAD_RULES.bonusUnlockSharePct}% saldo awal (dengan split 80% berarti butuh profit
            funded ±6,25% saldo awal).
          </li>
          <li>
            <strong>Scaling plan 1-Step</strong>: ukuran akun tetap, tapi daily drawdown naik untuk
            trader konsisten — 3% → 4% setelah 3 bulan → 5% setelah 6 bulan → 6% setelah 9 bulan
            (maksimal), syarat minimal 10% profit dalam 3 bulan dan 2 bulan profit dari 3.
          </li>
          <li>
            <strong>Payout</strong>: 99% reward diproses dalam 48 jam; minimal payout $100 (menurut
            review). Mode 1-Step Pro (10% target, leverage 1:30) sudah berstatus discontinued di
            Help Center sehingga tidak dimasukkan.
          </li>
        </ul>
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          Catatan: simulasi memakai P/L harian tertutup dari jurnal sebagai perkiraan. Aturan daily
          drawdown dan floating risk menghitung equity intraday (termasuk floating), jadi angka
          simulasi bisa sedikit berbeda dari dashboard FundedSquad.
        </p>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2>Daftar model, ukuran akun, &amp; harga</h2>
          <span className="small muted">Harga list sebelum promo/add-on</span>
        </div>
        <div className="table-wrap">
          <table className="f-rules-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Akun</th>
                <th style={{ textAlign: "right" }}>Biaya</th>
                <th style={{ textAlign: "right" }}>Target</th>
                <th style={{ textAlign: "right" }}>Daily 3%</th>
                <th style={{ textAlign: "right" }}>Max loss</th>
                <th>Min. hari</th>
                <th>Leverage</th>
                <th>Split</th>
                <th>Bonus</th>
                <th>Payout</th>
              </tr>
            </thead>
            <tbody>
              {SQUAD_PLANS.map((p) => {
                const m = SQUAD_MODELS.find((x) => x.id === p.model)!;
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>{m.name}</strong>
                    </td>
                    <td>{fmtCompact(p.size)}</td>
                    <td style={{ textAlign: "right" }}>{fmtUsd(p.price, { decimals: 0 })}</td>
                    <td style={{ textAlign: "right" }}>
                      {p.target > 0 ? `${fmtUsd(p.target, { decimals: 0 })} (${m.targetPct}%)` : "Tanpa target"}
                    </td>
                    <td style={{ textAlign: "right" }}>{fmtUsd(p.dailyLoss, { decimals: 0 })}</td>
                    <td style={{ textAlign: "right" }}>
                      {fmtUsd(p.maxLoss, { decimals: 0 })} ({fmtUsd(p.maxLossFloor, { decimals: 0 })})
                    </td>
                    <td>
                      {m.minDays} hari @≥{m.minDayProfitPct}%
                    </td>
                    <td>{m.leverage}</td>
                    <td>
                      {m.splitPct}% ({m.splitAddonPct}% add-on)
                    </td>
                    <td>
                      {p.bonusAmount > 0 ? fmtUsd(p.bonusAmount, { decimals: 0 }) : "—"}
                    </td>
                    <td>{m.payoutText}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ margin: "12px 0 0" }}>
          Sumber:{" "}
          <a
            href="https://intercom.help/fundedsquad/en/"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "underline" }}
          >
            intercom.help/fundedsquad
          </a>{" "}
          dan{" "}
          <a
            href="https://fundedsquad.com/1-step"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "underline" }}
          >
            fundedsquad.com/1-step
          </a>
          . Halaman ini alat simulasi edukasi, bukan produk resmi FundedSquad.
        </p>
      </div>
    </>
  );
}
