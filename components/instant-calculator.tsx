"use client";

import { useMemo, useState } from "react";

/* ---------------------------------------------------------------------------
   Kalkulator Instant Funding Pro (Instant Funding) + perbandingan
   RAW spread vs commission-free untuk strategi M15.

   Angka aturan diambil dari halaman resmi program (Dec 2026):
   - Smart Drawdown: mulai -10% dari starting balance, lock ke -5% saat +5%
   - Tanpa profit target, tanpa daily DD, tanpa consistency rule
   - Risk per trade idea: 3% dari starting balance (hard breach)
   - Payout pertama 14 hari setelah trade pertama, lalu tiap 7 hari
   - Minimum withdrawal $25
   - Profit split 80% (90% dengan add-on)
   - Scaling: +10% -> saldo digandakan, maks $1,28 juta
   --------------------------------------------------------------------------- */

const SIZES = [625, 1250, 2500, 5000, 10000, 25000, 50000, 100000];

function usd(n: number, digits = 2) {
  return (
    "$" +
    n.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "pos" | "neg";
}) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className={`value ${tone ?? ""}`}>{value}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

function NumField({
  label,
  value,
  onChange,
  step = 1,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  suffix?: string;
}) {
  return (
    <div className="field">
      <label>
        {label}
        {suffix ? ` (${suffix})` : ""}
      </label>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        min={0}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function InstantCalculator() {
  // ── Instant Funding Pro ────────────────────────────────────────────────
  const [size, setSize] = useState(625);
  const [customSize, setCustomSize] = useState(false);
  const [split, setSplit] = useState<80 | 90>(80);

  const ifp = useMemo(() => {
    const lockTarget = size * 0.05;
    const floorBefore = size * 0.9;
    const floorAfter = size * 0.95;
    const riskPerIdea = size * 0.03;
    const payout = lockTarget * (split / 100);
    const scaleTarget = size * 0.1;
    return {
      lockTarget,
      floorBefore,
      floorAfter,
      riskPerIdea,
      payout,
      scaleTarget,
      buffer: size + lockTarget - floorAfter,
      meetsMin: payout >= 25,
    };
  }, [size, split]);

  // ── RAW vs Commission-free ─────────────────────────────────────────────
  const [lot, setLot] = useState(0.01);
  const [pipValuePerLot, setPipValuePerLot] = useState(10);
  const [spreadRaw, setSpreadRaw] = useState(0.2);
  const [spreadCF, setSpreadCF] = useState(1.2);
  const [commissionPerLot, setCommissionPerLot] = useState(5);
  const [perSide, setPerSide] = useState(false);
  const [tradesPerDay, setTradesPerDay] = useState(6);
  const [targetPip, setTargetPip] = useState(10);

  const cost = useMemo(() => {
    const pipValue = lot * pipValuePerLot;
    const commFactor = perSide ? 2 : 1;
    const commCost = commissionPerLot * commFactor * lot;
    const rawSpreadCost = spreadRaw * pipValue;
    const cfSpreadCost = spreadCF * pipValue;
    const rawCost = rawSpreadCost + commCost;
    const cfCost = cfSpreadCost;
    const diff = cfCost - rawCost;
    const gross = targetPip * pipValue;
    return {
      pipValue,
      commCost,
      rawSpreadCost,
      cfSpreadCost,
      rawCost,
      cfCost,
      diff,
      rawWins: diff > 0,
      gross,
      netRaw: gross - rawCost,
      netCF: gross - cfCost,
      commAsPip: commCost / pipValue,
      dailyRaw: rawCost * tradesPerDay,
      dailyCF: cfCost * tradesPerDay,
    };
  }, [lot, pipValuePerLot, spreadRaw, spreadCF, commissionPerLot, perSide, tradesPerDay, targetPip]);

  const monthlyDiff = cost.diff * tradesPerDay * 22;

  return (
    <>
      {/* ── Panel 1: Instant Funding Pro ─────────────────────────────── */}
      <div className="card">
        <div className="card-title-row">
          <h2>Instant Funding Pro — target &amp; drawdown</h2>
          <span className="tag">Smart Drawdown 10% → 5%</span>
        </div>

        <label>Ukuran akun</label>
        <div className="row" style={{ marginBottom: 14 }}>
          {SIZES.map((s) => (
            <button
              key={s}
              type="button"
              className={`btn ${!customSize && size === s ? "btn-primary" : ""}`}
              onClick={() => {
                setSize(s);
                setCustomSize(false);
              }}
            >
              ${(s / 1000).toLocaleString("en-US")}K
            </button>
          ))}
          <button
            type="button"
            className={`btn ${customSize ? "btn-primary" : ""}`}
            onClick={() => setCustomSize(true)}
          >
            Custom
          </button>
        </div>

        {customSize && (
          <div className="form-grid">
            <NumField
              label="Ukuran akun"
              value={size}
              onChange={(v) => setSize(Math.max(0, v))}
              step={50}
              suffix="USD"
            />
          </div>
        )}

        <label>Profit split</label>
        <div className="row" style={{ marginBottom: 16 }}>
          {([80, 90] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              className={`btn ${split === sp ? "btn-primary" : ""}`}
              onClick={() => setSplit(sp)}
            >
              {sp}%
            </button>
          ))}
        </div>

        <div className="grid cols-3">
          <Stat
            label="Target lock-in (+5%)"
            value={usd(ifp.lockTarget)}
            hint={`Saldo jadi ${usd(size + ifp.lockTarget)}`}
          />
          <Stat
            label="Floor awal (-10%)"
            value={usd(ifp.floorBefore)}
            hint="Batas rugi sebelum lock-in"
          />
          <Stat
            label="Floor setelah lock-in (-5%)"
            value={usd(ifp.floorAfter)}
            hint="Terkunci permanen di level ini"
          />
          <Stat
            label="Buffer setelah lock-in"
            value={usd(ifp.buffer)}
            hint="Jarak saldo ke floor tepat setelah +5%"
          />
          <Stat
            label="Risiko maks per trade idea (3%)"
            value={usd(ifp.riskPerIdea)}
            hint="Hard breach — termasuk posisi searah yang dibuka ulang dalam 10 menit"
          />
          <Stat
            label={`Payout saat lock-in (split ${split}%)`}
            value={usd(ifp.payout)}
            hint={ifp.meetsMin ? "Memenuhi minimum withdrawal $25" : "Di bawah minimum $25 — perlu profit ekstra"}
            tone={ifp.meetsMin ? "pos" : "neg"}
          />
          <Stat
            label="Scaling berikutnya (+10%)"
            value={usd(ifp.scaleTarget)}
            hint={`Saldo digandakan ke ${usd(size * 2)}`}
          />
        </div>

        <p className="small" style={{ marginTop: 12 }}>
          Payout pertama 14 hari setelah trade pertama, lalu tiap 7 hari setelah ada trade baru.
          Tidak ada profit target, daily drawdown, consistency rule, atau minimum hari trading. Jumat
          wajib flat dan hindari entry ±4 menit sekitar news high-impact tanpa add-on Swing.
        </p>
      </div>

      {/* ── Panel 2: RAW vs Commission-free ──────────────────────────── */}
      <div className="card">
        <div className="card-title-row">
          <h2>RAW spread vs commission-free</h2>
          <span className="tag">Simulasi biaya per trade</span>
        </div>

        <div className="form-grid">
          <NumField label="Lot size" value={lot} onChange={setLot} step={0.01} suffix="lot" />
          <NumField
            label="Nilai 1 pip per lot"
            value={pipValuePerLot}
            onChange={setPipValuePerLot}
            step={1}
            suffix="USD"
          />
          <NumField label="Spread RAW" value={spreadRaw} onChange={setSpreadRaw} step={0.1} suffix="pip" />
          <NumField
            label="Spread commission-free"
            value={spreadCF}
            onChange={setSpreadCF}
            step={0.1}
            suffix="pip"
          />
          <NumField
            label="Komisi RAW"
            value={commissionPerLot}
            onChange={setCommissionPerLot}
            step={1}
            suffix="USD/lot"
          />
          <NumField label="Target profit" value={targetPip} onChange={setTargetPip} step={1} suffix="pip" />
          <NumField
            label="Trade per hari"
            value={tradesPerDay}
            onChange={setTradesPerDay}
            step={1}
            suffix="x"
          />
        </div>

        <label>Model komisi</label>
        <div className="row" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`btn ${!perSide ? "btn-primary" : ""}`}
            onClick={() => setPerSide(false)}
          >
            Round turn
          </button>
          <button
            type="button"
            className={`btn ${perSide ? "btn-primary" : ""}`}
            onClick={() => setPerSide(true)}
          >
            Per sisi
          </button>
        </div>

        <div className="grid cols-3">
          <Stat
            label="Biaya RAW per trade"
            value={usd(cost.rawCost)}
            hint={`Spread ${usd(cost.rawSpreadCost)} + komisi ${usd(cost.commCost)} (≈ ${cost.commAsPip.toFixed(2)} pip)`}
            tone={cost.rawWins ? "pos" : undefined}
          />
          <Stat
            label="Biaya commission-free per trade"
            value={usd(cost.cfCost)}
            hint={`Spread ${spreadCF} pip`}
            tone={cost.rawWins ? undefined : "pos"}
          />
          <Stat
            label="Selisih per trade"
            value={`${cost.diff >= 0 ? "+" : ""}${usd(cost.diff)}`}
            hint={cost.rawWins ? "RAW lebih murah per trade" : "Commission-free lebih murah per trade"}
            tone={cost.rawWins ? "pos" : "neg"}
          />
          <Stat
            label="Biaya harian"
            value={`${usd(cost.dailyRaw)} vs ${usd(cost.dailyCF)}`}
            hint={`RAW vs commission-free · ${tradesPerDay} trade/hari`}
          />
          <Stat
            label="Estimasi selisih per bulan"
            value={`${monthlyDiff >= 0 ? "+" : ""}${usd(monthlyDiff)}`}
            hint="22 hari trading, asumsi jumlah trade sama"
            tone={monthlyDiff >= 0 ? "pos" : "neg"}
          />
          <Stat
            label="Net profit per trade"
            value={`${usd(cost.netRaw)} vs ${usd(cost.netCF)}`}
            hint={`Target ${targetPip} pip = ${usd(cost.gross)} kotor · RAW vs commission-free`}
          />
        </div>

        <p className="small" style={{ marginTop: 12 }}>
          Tarif komisi resmi RAW Instant Funding: Forex $5/lot, Metals $5/lot, Indices ±$2/lot,
          Commodities $2/lot, Crypto $1/lot. Konfirmasi ke live chat apakah $5/lot dihitung per sisi
          atau round turn — ini mengubah hasil secara signifikan.
        </p>
      </div>

      {/* ── Panel 3: Catatan disiplin ────────────────────────────────── */}
      <div className="card">
        <div className="card-title-row">
          <h2>Catatan disiplin untuk scalper M15</h2>
        </div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
          <li>Trade ditahan ≤60 detik dan frekuensi trade per jam yang tidak wajar termasuk HFT — dilarang.</li>
          <li>Risiko per trade idea maks 3% dari starting balance; posisi searah yang dibuka ulang dalam 10 menit dihitung ide yang sama.</li>
          <li>Grid trading, martingale, dan copy trading dari akun lain dilarang.</li>
          <li>Di 0.01 lot, 10 pip = $1; biaya RAW 0.5–1 pip berarti 5–10% dari target — cek hasil di panel RAW.</li>
          <li>Minimum withdrawal $25, jadi di akun kecil payout praktis baru bisa setelah +5%.</li>
        </ul>
      </div>
    </>
  );
}
