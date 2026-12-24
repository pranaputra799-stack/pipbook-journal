"use client";

import { useMemo, useState } from "react";

import { PageHeader, Panel, PanelHead } from "@/components/ui";

/* ---------------------------------------------------------------------------
   Kalkulator Instant Funding Pro (Instant Funding) + perbandingan
   RAW spread vs Commission-free untuk strategi M15.

   Semua angka aturan diambil dari halaman resmi program (Dec 2026):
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

function Row({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "brass" | "profit" | "loss" | "muted";
}) {
  const toneClass =
    tone === "brass"
      ? "text-brass"
      : tone === "profit"
        ? "text-profit"
        : tone === "loss"
          ? "text-loss"
          : tone === "muted"
            ? "text-muted"
            : "text-paper";

  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/40 px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted/80">{hint}</p>}
      </div>
      <p className={`num shrink-0 text-base font-medium ${toneClass}`}>{value}</p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  step = 1,
  suffix,
  min = 0,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  suffix?: string;
  min?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      <div className="flex items-center gap-2 border border-line bg-raised/40 px-3 py-2 focus-within:border-brass">
        <input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(Number(e.target.value))}
          className="num w-full bg-transparent text-sm text-paper outline-none"
        />
        {suffix && <span className="num shrink-0 text-xs text-muted">{suffix}</span>}
      </div>
    </label>
  );
}

export default function KalkulatorInstantFundingPage() {
  // ── Instant Funding Pro ────────────────────────────────────────────────
  const [size, setSize] = useState(625);
  const [customSize, setCustomSize] = useState(false);
  const [split, setSplit] = useState<80 | 90>(80);

  const ifp = useMemo(() => {
    const lockTarget = size * 0.05;
    const floorBefore = size * 0.9;
    const floorAfter = size * 0.95;
    const riskPerIdea = size * 0.03;
    const payout80 = lockTarget * 0.8;
    const payout90 = lockTarget * 0.9;
    const payout = lockTarget * (split / 100);
    const scaleTarget = size * 0.1;
    return {
      lockTarget,
      floorBefore,
      floorAfter,
      riskPerIdea,
      payout,
      payout80,
      payout90,
      scaleTarget,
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
    const commCost = (commissionPerLot * commFactor) * lot;
    const rawSpreadCost = spreadRaw * pipValue;
    const cfSpreadCost = spreadCF * pipValue;

    const rawCost = rawSpreadCost + commCost;
    const cfCost = cfSpreadCost;
    const diff = cfCost - rawCost; // positif = RAW lebih murah
    const rawWins = diff > 0;

    const gross = targetPip * pipValue;
    const netRaw = gross - rawCost;
    const netCF = gross - cfCost;

    return {
      pipValue,
      commCost,
      rawSpreadCost,
      cfSpreadCost,
      rawCost,
      cfCost,
      diff,
      rawWins,
      gross,
      netRaw,
      netCF,
      dailyRaw: rawCost * tradesPerDay,
      dailyCF: cfCost * tradesPerDay,
      commAsPip: commCost / pipValue,
    };
  }, [lot, pipValuePerLot, spreadRaw, spreadCF, commissionPerLot, perSide, tradesPerDay, targetPip]);

  const monthlyDiff = cost.diff * tradesPerDay * 22;

  return (
    <>
      <PageHeader
        title="Kalkulator Instant Funding"
        lead="Hitung target lock-in +5%, batas drawdown, payout, dan bandingkan biaya RAW spread vs commission-free sebelum ambil akun."
      />

      <div className="grid gap-4 p-3 sm:p-6 md:grid-cols-2 md:p-8">
        {/* ── Panel 1: Instant Funding Pro ─────────────────────────── */}
        <Panel>
          <PanelHead title="Instant Funding Pro" note="Smart Drawdown 10% → 5%" />

          <div className="space-y-3 px-4 py-4">
            <div>
              <span className="mb-1 block text-xs text-muted">Ukuran akun</span>
              <div className="flex flex-wrap gap-2">
                {SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setSize(s);
                      setCustomSize(false);
                    }}
                    className={`num border px-3 py-1.5 text-xs transition-colors ${
                      !customSize && size === s
                        ? "border-brass text-brass bg-brass/5"
                        : "border-line text-muted hover:border-brass/60 hover:text-paper"
                    }`}
                  >
                    ${(s / 1000).toLocaleString("en-US")}K
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setCustomSize(true)}
                  className={`num border px-3 py-1.5 text-xs transition-colors ${
                    customSize
                      ? "border-brass text-brass bg-brass/5"
                      : "border-line text-muted hover:border-brass/60 hover:text-paper"
                  }`}
                >
                  Custom
                </button>
              </div>
              {customSize && (
                <div className="mt-3 max-w-xs">
                  <Field
                    label="Ukuran akun (USD)"
                    value={size}
                    onChange={(v) => setSize(Math.max(0, v))}
                    step={50}
                    suffix="$"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-muted">Profit split</span>
              {([80, 90] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSplit(sp)}
                  className={`num border px-3 py-1.5 text-xs transition-colors ${
                    split === sp
                      ? "border-brass text-brass bg-brass/5"
                      : "border-line text-muted hover:border-brass/60 hover:text-paper"
                  }`}
                >
                  {sp}%
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-line/60">
            <Row
              label="Target lock-in (+5%)"
              value={usd(ifp.lockTarget)}
              hint={`Saldo jadi ${usd(size + ifp.lockTarget)}`}
              tone="brass"
            />
            <Row
              label="Floor awal (-10%)"
              value={usd(ifp.floorBefore)}
              hint="Batas rugi sebelum lock-in"
            />
            <Row
              label="Floor setelah lock-in (-5%)"
              value={usd(ifp.floorAfter)}
              hint="Terkunci permanen di level ini"
              tone="profit"
            />
            <Row
              label="Buffer setelah lock-in"
              value={usd(size + ifp.lockTarget - ifp.floorAfter)}
              hint="Jarak saldo ke floor tepat setelah +5%"
              tone="muted"
            />
            <Row
              label="Risiko maks per trade idea (3%)"
              value={usd(ifp.riskPerIdea)}
              hint="Hard breach — termasuk posisi searah yang dibuka ulang dalam 10 menit"
              tone="loss"
            />
            <Row
              label={`Payout saat lock-in (split ${split}%)`}
              value={usd(ifp.payout)}
              hint={
                ifp.meetsMin
                  ? "Memenuhi minimum withdrawal $25"
                  : "Di bawah minimum withdrawal $25 — perlu profit ekstra"
              }
              tone={ifp.meetsMin ? "profit" : "loss"}
            />
            <Row
              label="Scaling berikutnya (+10%)"
              value={usd(ifp.scaleTarget)}
              hint={`Saldo digandakan ke ${usd(size * 2)}`}
              tone="muted"
            />
          </div>

          <div className="border-t border-line/60 bg-raised/20 px-4 py-3">
            <p className="text-xs leading-relaxed text-muted">
              Payout pertama 14 hari setelah trade pertama, lalu tiap 7 hari setelah ada trade baru.
              Tidak ada profit target, daily drawdown, consistency rule, atau minimum hari trading.
              Jumat wajib flat dan hindari entry ±4 menit sekitar news high-impact tanpa add-on Swing.
            </p>
          </div>
        </Panel>

        {/* ── Panel 2: RAW vs Commission-free ──────────────────────── */}
        <div className="space-y-4">
          <Panel>
            <PanelHead title="RAW Spread vs Commission-free" note="Simulasi biaya per trade" />

            <div className="grid grid-cols-2 gap-3 px-4 py-4">
              <Field label="Lot size" value={lot} onChange={setLot} step={0.01} suffix="lot" />
              <Field
                label="Nilai 1 pip / lot"
                value={pipValuePerLot}
                onChange={setPipValuePerLot}
                step={1}
                suffix="$"
              />
              <Field
                label="Spread RAW"
                value={spreadRaw}
                onChange={setSpreadRaw}
                step={0.1}
                suffix="pip"
              />
              <Field
                label="Spread commission-free"
                value={spreadCF}
                onChange={setSpreadCF}
                step={0.1}
                suffix="pip"
              />
              <Field
                label="Komisi RAW"
                value={commissionPerLot}
                onChange={setCommissionPerLot}
                step={1}
                suffix="$/lot"
              />
              <Field
                label="Target profit"
                value={targetPip}
                onChange={setTargetPip}
                step={1}
                suffix="pip"
              />
              <Field
                label="Trade per hari"
                value={tradesPerDay}
                onChange={setTradesPerDay}
                step={1}
                suffix="x"
              />
              <div>
                <span className="mb-1 block text-xs text-muted">Model komisi</span>
                <div className="flex gap-2">
                  {[
                    { v: false, l: "Round turn" },
                    { v: true, l: "Per sisi" },
                  ].map((opt) => (
                    <button
                      key={opt.l}
                      type="button"
                      onClick={() => setPerSide(opt.v)}
                      className={`num flex-1 border px-2 py-2 text-xs transition-colors ${
                        perSide === opt.v
                          ? "border-brass text-brass bg-brass/5"
                          : "border-line text-muted hover:border-brass/60 hover:text-paper"
                      }`}
                    >
                      {opt.l}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="border-t border-line/60">
              <Row
                label="Biaya RAW per trade"
                value={usd(cost.rawCost)}
                hint={`Spread ${usd(cost.rawSpreadCost)} + komisi ${usd(cost.commCost)} (≈ ${cost.commAsPip.toFixed(2)} pip)`}
                tone={cost.rawWins ? "profit" : "default"}
              />
              <Row
                label="Biaya commission-free per trade"
                value={usd(cost.cfCost)}
                hint={`Spread ${spreadCF} pip`}
                tone={cost.rawWins ? "default" : "profit"}
              />
              <Row
                label="Selisih per trade"
                value={(cost.diff >= 0 ? "+" : "") + usd(cost.diff)}
                hint={cost.rawWins ? "RAW lebih murah per trade" : "Commission-free lebih murah per trade"}
                tone={cost.rawWins ? "profit" : "loss"}
              />
              <Row
                label="Biaya harian"
                value={`${usd(cost.dailyRaw)} vs ${usd(cost.dailyCF)}`}
                hint={`RAW vs commission-free · ${tradesPerDay} trade/hari`}
                tone="muted"
              />
              <Row
                label="Estimasi selisih per bulan"
                value={(monthlyDiff >= 0 ? "+" : "") + usd(monthlyDiff)}
                hint="22 hari trading, asumsi jumlah trade sama"
                tone={monthlyDiff >= 0 ? "profit" : "loss"}
              />
              <Row
                label="Net profit per trade (setelah biaya)"
                value={`${usd(cost.netRaw)} vs ${usd(cost.netCF)}`}
                hint={`Target ${targetPip} pip = ${usd(cost.gross)} kotor · RAW vs commission-free`}
                tone="brass"
              />
            </div>

            <div className="border-t border-line/60 bg-raised/20 px-4 py-3">
              <p className="text-xs leading-relaxed text-muted">
                Tarif komisi resmi RAW Instant Funding: Forex $5/lot, Metals $5/lot, Indices ±$2/lot,
                Commodities $2/lot, Crypto $1/lot. Konfirmasi ke live chat apakah $5/lot dihitung per
                sisi atau round turn — ini mengubah hasil secara signifikan.
              </p>
            </div>
          </Panel>

          <Panel>
            <PanelHead title="Catatan disiplin" note="Untuk scalper M15" />
            <ul className="space-y-2 px-4 py-4 text-sm text-muted">
              <li>• Trade ditahan ≤60 detik dan frekuensi trade per jam yang tidak wajar termasuk HFT — dilarang.</li>
              <li>• Risiko per trade idea maks 3% dari starting balance; posisi searah yang dibuka ulang dalam 10 menit dihitung ide yang sama.</li>
              <li>• Grid trading, martingale, dan copy trading dari akun lain dilarang.</li>
              <li>• Di 0.01 lot, 10 pip = $1; biaya RAW 0.5–1 pip berarti 5–10% dari target — cek hasil di panel kanan.</li>
              <li>• Minimum withdrawal $25, jadi di akun kecil payout praktis baru bisa setelah +5%.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
