"use client";

import { useEffect, useMemo, useState } from "react";
import { fmtCompact, fmtUsd } from "@/lib/futures";
import { IFP_PLANS, IFP_RULES, getIfpPlan, type IfpPlan } from "@/lib/instant";
import type { DailyPoint } from "@/components/futures-simulator";

type Scenario = {
  id: string;
  name: string;
  planId: string;
  startDate: string;
  autoPayout: boolean;
};

type Store = { scenarios: Scenario[]; activeId: string };

const STORAGE_KEY = "pipbook-instant-sim-v1";

type Row = {
  date: string;
  pnl: number;
  endBalance: number;
  floor: number;
  locked: boolean;
  flags: string[];
};

type PayoutEvent = { date: string; gross: number; net: number };

type SimResult = {
  rows: Row[];
  totalDays: number;
  balance: number;
  net: number;
  gainPct: number;
  floor: number;
  locked: boolean;
  lockDate: string | null;
  breached: boolean;
  breachReason: string;
  payouts: PayoutEvent[];
  totalPayout: number;
  pendingPayout: number;
  eligibleNow: boolean;
  nextPayoutDate: string | null;
  firstTradeDate: string | null;
  peakGainPct: number;
  scaleAvailable: boolean;
  riskFlagDays: number;
  skippedAfterBreach: number;
};

type Status = "challenge" | "funded" | "passed" | "failed";

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function runSim(plan: IfpPlan, sc: Scenario, daily: DailyPoint[]): SimResult {
  const days = daily.filter((d) => !sc.startDate || d.date >= sc.startDate);
  const split = IFP_RULES.splitPct / 100;
  const size = plan.size;
  const lockTarget = size * (IFP_RULES.lockTriggerPct / 100);
  const riskLimit = size * (IFP_RULES.riskPerIdeaPct / 100);

  let balance = size;
  let floor = size * (1 - IFP_RULES.maxLossPct / 100);
  let locked = false;
  let lockDate: string | null = null;
  let breached = false;
  let breachReason = "";
  let firstTradeDate: string | null = null;
  let nextPayoutDate: string | null = null;
  let peakBalance = size;
  let riskFlagDays = 0;
  const payouts: PayoutEvent[] = [];
  let totalPayout = 0;
  const rows: Row[] = [];

  for (const d of days) {
    if (breached) break;

    if (!firstTradeDate) {
      firstTradeDate = d.date;
      nextPayoutDate = addDays(d.date, IFP_RULES.firstPayoutDays);
    }

    const flags: string[] = [];
    balance += d.pnl;
    peakBalance = Math.max(peakBalance, balance);

    // Lock-in: +5% gain -> floor pindah ke -5% dan permanen
    if (!locked && balance - size >= lockTarget - 1e-9) {
      locked = true;
      lockDate = d.date;
      floor = size * (1 - IFP_RULES.lockedLossPct / 100);
      flags.push(
        `+${IFP_RULES.lockTriggerPct}% tercapai — drawdown terkunci di -${IFP_RULES.lockedLossPct}% & payout terbuka`,
      );
    }

    // Risk per trade idea: data harian hanya bisa jadi peringatan, bukan vonis
    if (d.pnl < -riskLimit) {
      riskFlagDays++;
      flags.push(
        `Rugi harian ${fmtUsd(-d.pnl)} > ${IFP_RULES.riskPerIdeaPct}% (${fmtUsd(riskLimit)}) — cek risk per trade idea`,
      );
    }

    if (balance < floor) {
      breached = true;
      breachReason = `Saldo ${fmtUsd(balance)} jatuh di bawah floor ${fmtUsd(floor)} (${locked ? "terkunci -5%" : "awal -10%"})`;
      flags.push(`BREACH — ${locked ? "floor -5%" : "max loss 10%"}`);
      rows.push({ date: d.date, pnl: d.pnl, endBalance: balance, floor, locked, flags });
      break;
    }

    if (sc.autoPayout && locked && nextPayoutDate && d.date >= nextPayoutDate) {
      const profit = balance - size;
      const net = profit * split;
      if (net >= IFP_RULES.minWithdrawal) {
        payouts.push({ date: d.date, gross: profit, net });
        totalPayout += net;
        balance = size;
        nextPayoutDate = addDays(d.date, IFP_RULES.payoutEveryDays);
        flags.push(`Payout ${fmtUsd(net)} ditarik`);
      }
    }

    rows.push({ date: d.date, pnl: d.pnl, endBalance: balance, floor, locked, flags });
  }

  const lastDate = rows.length ? rows[rows.length - 1].date : null;
  const net = balance - size;
  const pending = locked && !breached ? Math.max(0, balance - size) * split : 0;
  const eligibleNow =
    !breached && locked && !!nextPayoutDate && !!lastDate && lastDate >= nextPayoutDate;

  return {
    rows,
    totalDays: days.length,
    balance,
    net,
    gainPct: (net / size) * 100,
    floor,
    locked,
    lockDate,
    breached,
    breachReason,
    payouts,
    totalPayout,
    pendingPayout: pending,
    eligibleNow,
    nextPayoutDate,
    firstTradeDate,
    peakGainPct: ((peakBalance - size) / size) * 100,
    scaleAvailable: peakBalance >= size * (1 + IFP_RULES.scalePct / 100),
    riskFlagDays,
    skippedAfterBreach: days.length - rows.length,
  };
}

function statusOf(r: SimResult): Status {
  if (r.breached) return "failed";
  if (r.payouts.length) return "passed";
  if (r.locked) return "funded";
  return "challenge";
}

function statusLabel(s: Status) {
  if (s === "failed") return "Breach";
  if (s === "passed") return "Sudah payout";
  if (s === "funded") return "Lock-in ✓";
  return `Belum +${IFP_RULES.lockTriggerPct}%`;
}

function statusShort(s: Status) {
  if (s === "failed") return "Breach";
  if (s === "passed") return "Payout";
  if (s === "funded") return "Lock-in";
  return `Belum +${IFP_RULES.lockTriggerPct}%`;
}

function flagTone(f: string) {
  if (f.startsWith("BREACH")) return "bad";
  if (f.startsWith("Payout") || f.startsWith("+")) return "good";
  return "warn";
}

export function InstantSimulator({ daily, currency }: { daily: DailyPoint[]; currency: string }) {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [activeId, setActiveId] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Store;
        if (parsed.scenarios?.length) {
          setScenarios(parsed.scenarios);
          setActiveId(parsed.activeId || parsed.scenarios[0].id);
          setLoaded(true);
          return;
        }
      }
    } catch {
      // abaikan
    }
    const def: Scenario = {
      id: `ifp-${Date.now()}`,
      name: `Instant Funding Pro ${fmtCompact(IFP_PLANS[0].size)}`,
      planId: IFP_PLANS[0].id,
      startDate: "",
      autoPayout: true,
    };
    setScenarios([def]);
    setActiveId(def.id);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ scenarios, activeId }));
    } catch {
      // abaikan
    }
  }, [scenarios, activeId, loaded]);

  const active = scenarios.find((s) => s.id === activeId) ?? scenarios[0];
  const plan = active ? getIfpPlan(active.planId) : IFP_PLANS[3];
  const result = useMemo(
    () => (active ? runSim(plan, active, daily) : null),
    [plan, active, daily],
  );

  const scenarioResults = useMemo(() => {
    const map = new Map<string, SimResult>();
    for (const sc of scenarios) map.set(sc.id, runSim(getIfpPlan(sc.planId), sc, daily));
    return map;
  }, [scenarios, daily]);

  if (!loaded || !active || !result) {
    return <div className="card empty">Memuat simulator…</div>;
  }

  const status = statusOf(result);
  const lockTarget = plan.size * (IFP_RULES.lockTriggerPct / 100);
  const progress = result.locked
    ? 100
    : Math.max(0, Math.min(100, (result.net / lockTarget) * 100));
  const roomToFloor = result.balance - result.floor;
  const breakEvenProfit = plan.price / (IFP_RULES.splitPct / 100);

  const scopedDays = daily.filter((d) => !active.startDate || d.date >= active.startDate);
  const wins = scopedDays.filter((d) => d.pnl > 0);
  const losses = scopedDays.filter((d) => d.pnl < 0);
  const bestDay = [...scopedDays].sort((a, b) => b.pnl - a.pnl)[0];
  const worstDay = [...scopedDays].sort((a, b) => a.pnl - b.pnl)[0];
  const firstTrade = result.firstTradeDate;

  function updateActive(patch: Partial<Scenario>) {
    setScenarios((list) => list.map((s) => (s.id === active.id 
? { ...s, ...patch } : s)));
  }

  function addScenario() {
    const n = scenarios.length + 1;
    const copy: Scenario = {
      ...active,
      id: `ifp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Instant Funding Pro ${fmtCompact(plan.size)} #${n}`,
    };
    setScenarios((list) => [...list, copy]);
    setActiveId(copy.id);
  }

  function deleteScenario(id: string) {
    const next = scenarios.filter((s) => s.id !== id);
    if (!next.length) {
      const def: Scenario = {
        id: `ifp-${Date.now()}`,
        name: `Instant Funding Pro ${fmtCompact(IFP_PLANS[0].size)}`,
        planId: IFP_PLANS[0].id,
        startDate: "",
        autoPayout: true,
      };
      setScenarios([def]);
      setActiveId(def.id);
      return;
    }
    if (id === activeId) setActiveId(next[0].id);
    setScenarios(next);
  }

  return (
    <div className="futures-sim">
      {/* Skenario */}
      <div className="card">
        <div className="card-title-row">
          <h2>Skenario simulasi</h2>
          <button type="button" className="btn" onClick={addScenario}>
            + Skenario baru
          </button>
        </div>
        <div className="f-scenarios">
          {scenarios.map((sc) => {
            const r = scenarioResults.get(sc.id);
            const st = r ? statusOf(r) : "challenge";
            const p = getIfpPlan(sc.planId);
            return (
              <div key={sc.id} className={`f-scenario ${sc.id === active.id ? "on" : ""}`}>
                <button
                  type="button"
                  className="f-scenario-open"
                  onClick={() => setActiveId(sc.id)}
                >
                  <strong>{sc.name}</strong>
                  <span className="small muted">
                    Instant Funding Pro · {fmtCompact(p.size)} ·{" "}
                    {sc.startDate ? `mulai ${sc.startDate}` : "semua data"}
                  </span>
                  <span className={`f-badge ${st}`}>{statusShort(st)}</span>
                </button>
                <button
                  type="button"
                  className="f-del"
                  title="Hapus skenario"
                  aria-label="Hapus skenario"
                  onClick={() => deleteScenario(sc.id)}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
        <div className="form-grid f-scenario-fields">
          <div className="field">
            <label>Nama skenario aktif</label>
            <input
              value={active.name}
              onChange={(e) => updateActive({ name: e.target.value })}
              placeholder="Nama skenario"
            />
          </div>
          <div className="field">
            <label>Mulai simulasi dari tanggal</label>
            <input
              type="date"
              value={active.startDate}
              onChange={(e) => updateActive({ startDate: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Mode payout</label>
            <select
              value={active.autoPayout ? "auto" : "hold"}
              onChange={(e) => updateActive({ autoPayout: e.target.value === "auto" })}
            >
              <option value="auto">Tarik profit tiap eligible (mingguan)</option>
              <option value="hold">Tahan profit (kejar scaling)</option>
            </select>
          </div>
          <div className="field">
            <label>Periode data</label>
            <div className="row" style={{ minHeight: 38 }}>
              <button
                type="button"
                className="btn"
                onClick={() => updateActive({ startDate: "" })}
                disabled={!active.startDate}
              >
                Pakai semua data jurnal
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pilih ukuran akun */}
      <div className="card">
        <div className="card-title-row">
          <h2>1. Pilih ukuran akun (Instant Funding Pro)</h2>
          <a
            className="small muted"
            href="https://instantfunding.com/help/instant-funding-program/"
            target="_blank"
            rel="noreferrer"
          >
            aturan resmi ↗
          </a>
        </div>
        <div className="f-size-row">
          {IFP_PLANS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`f-size ${active.planId === p.id ? "on" : ""}`}
              onClick={() => updateActive({ planId: p.id })}
            >
              <strong>{fmtCompact(p.size)}</strong>
              <span className="f-size-price">{fmtUsd(p.price, { decimals: 0 })}</span>
              <span className="f-size-sub">
                Lock-in +{IFP_RULES.lockTriggerPct}% ={" "}
                {fmtUsd(p.size * (IFP_RULES.lockTriggerPct / 100), { decimals: 0 })}
              </span>
            </button>
          ))}
        </div>

        <div className="f-plan-facts">
          <div>
            <span>Biaya sekali bayar (list)</span>
            <strong>{fmtUsd(plan.price, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>Target lock-in (+{IFP_RULES.lockTriggerPct}%)</span>
            <strong>{fmtUsd(lockTarget)}</strong>
          </div>
          <div>
            <span>Floor awal (-{IFP_RULES.maxLossPct}% static)</span>
            <strong>{fmtUsd(plan.size * (1 - IFP_RULES.maxLossPct / 100))}</strong>
          </div>
          <div>
            <span>Floor setelah lock-in (-{IFP_RULES.lockedLossPct}%)</span>
            <strong>{fmtUsd(plan.size * (1 - IFP_RULES.lockedLossPct / 100))}</strong>
          </div>
          <div>
            <span>Risk per trade idea ({IFP_RULES.riskPerIdeaPct}%)</span>
            <strong>{fmtUsd(plan.size * (IFP_RULES.riskPerIdeaPct / 100))}</strong>
          </div>
          <div>
            <span>Payout &amp; split</span>
            <strong>
              {IFP_RULES.splitPct}% (maks {IFP_RULES.splitMaxPct}%) · min{" "}
              {fmtUsd(IFP_RULES.minWithdrawal, { decimals: 0 })}
            </strong>
          </div>
          <div>
            <span>Jadwal payout</span>
            <strong>
              H+{IFP_RULES.firstPayoutDays} lalu tiap {IFP_RULES.payoutEveryDays} hari
            </strong>
          </div>
          <div>
            <span>Consistency rule</span>
            <strong>Tidak ada</strong>
          </div>
        </div>
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          Tanpa profit target, tanpa daily drawdown, tanpa minimum hari trading. Harga list sebelum
          kode diskon (IF30 / FLOW). Semua akun adalah simulasi.
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid cols-4">
        <div className="card stat">
          <div className="label">Saldo simulasi</div>
          <div className="value">{fmtUsd(result.balance)}</div>
          <div className={`hint ${result.net > 0 ? "pos" : result.net < 0 ? "neg" : ""}`}>
            {fmtUsd(result.net, { sign: true })} ({result.gainPct.toFixed(2)}%) · payout{" "}
            {fmtUsd(result.totalPayout)}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Status</div>
          <div className="value">
            <span className={`f-badge ${status}`}>{statusLabel(status)}</span>
          </div>
          <div className="hint">
            {result.locked
              ? `Lock-in ${result.lockDate} · floor ${fmtUsd(result.floor)}`
              : `Target lock-in ${fmtUsd(lockTarget)}`}
          </div>
        </div>
        <div className="card stat">
          <div className="label">
            Floor aktif (
            {result.locked ? `-${IFP_RULES.lockedLossPct}%` : `-${IFP_RULES.maxLossPct}%`})
          </div>
          <div className="value">{fmtUsd(result.floor)}</div>
          <div className={`hint ${roomToFloor < plan.size * 0.02 ? "neg" : ""}`}>
            Sisa ruang {fmtUsd(roomToFloor)}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Hari disimulasikan</div>
          <div className="value">{result.rows.length}</div>
          <div className="hint">dari {result.totalDays} hari trading jurnal</div>
        </div>
      </div>

      {result.breached ? (
        <div className="banner warn">
          <strong>Akun gagal:</strong> {result.breachReason}.
          {result.skippedAfterBreach > 0
            ? ` ${result.skippedAfterBreach} hari setelahnya tidak dihitung.`
            : ""}{" "}
          Di Instant Funding, breach max loss menghentikan akun dan perlu beli akun baru.
        </div>
      ) : result.eligibleNow && result.pendingPayout >= IFP_RULES.minWithdrawal ? (
        <div className="banner">
          <strong>Payout tersedia.</strong> Sudah lewat jadwal {result.nextPayoutDate} dan profit
          bisa ditarik {fmtUsd(result.pendingPayout)} (split {IFP_RULES.splitPct}% dari{" "}
          {fmtUsd(result.net)}).
        </div>
      ) : result.locked ? (
        <div className="banner">
          <strong>Drawdown terkunci di -{IFP_RULES.lockedLossPct}%</strong> sejak {result.lockDate}.
          Payout pertama tersedia {result.nextPayoutDate}
          {result.nextPayoutDate && result.firstTradeDate
            ? ` (${IFP_RULES.firstPayoutDays} hari setelah trade pertama ${result.firstTradeDate})`
            : ""}
          .
        </div>
      ) : (
        <div className="banner warn">
          <strong>Belum lock-in.</strong> Butuh +{IFP_RULES.lockTriggerPct}% ({fmtUsd(lockTarget)})
          sebelum floor naik ke -{IFP_RULES.lockedLossPct}% dan payout bisa di-request. Sisa{" "}
          {fmtUsd(Math.max(0, lockTarget - result.net))} lagi.
        </div>
      )}

      <div className="grid cols-2">
        <div className="card">
          <h2>2. Progres &amp; aturan</h2>

          <div className="f-progress-head">
            <span>
              Progres ke lock-in <strong>{fmtUsd(lockTarget)}</strong> ({IFP_RULES.lockTriggerPct}%)
            </span>
            <strong>{progress.toFixed(1)}%</strong>
          </div>
          <div className="f-progress">
            <div className="f-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <p className="small muted">
            {result.locked
              ? `Lock-in tercapai di ${result.lockDate}. Floor sekarang ${fmtUsd(result.floor)} dan permanen.`
              : result.breached
                ? "Simulasi berhenti di hari pelanggaran."
                : result.net >= 0
                  ? `Butuh ${fmtUsd(Math.max(0, lockTarget - result.net))} lagi untuk lock-in +${IFP_RULES.lockTriggerPct}%.`
                  : `Masih kurang ${fmtUsd(lockTarget - result.net)} dari target lock-in.`}
          </p>

          <div className={`f-rule-line ${result.riskFlagDays > 0 ? "warn" : ""}`}>
            <strong>
              Risk per trade idea {IFP_RULES.riskPerIdeaPct}% ={" "}
              {fmtUsd(plan.size * (IFP_RULES.riskPerIdeaPct / 100))}
            </strong>
            <span>
              {result.riskFlagDays > 0
                ? `Ada ${result.riskFlagDays} hari dengan rugi > ${IFP_RULES.riskPerIdeaPct}% starting balance. Simulator hanya punya P/L harian, jadi cek apakah ada satu ide trade yang rugi melebihi batas ini (hard breach). Posisi searah yang dibuka ulang dalam 10 menit dihitung ide yang sama.`
                : `Tidak ada hari dengan rugi > ${IFP_RULES.riskPerIdeaPct}% starting balance di periode ini.`}
            </span>
          </div>

          <div className="f-rule-line">
            <strong>
              Smart Drawdown {IFP_RULES.maxLossPct}% → {IFP_RULES.lockedLossPct}%
            </strong>
            <span>
              Mulai di {fmtUsd(plan.size * (1 - IFP_RULES.maxLossPct / 100))} (-
              {IFP_RULES.maxLossPct}% dari starting balance). Begitu saldo naik +
              {IFP_RULES.lockTriggerPct}%, floor pindah ke{" "}
              {fmtUsd(plan.size * (1 - IFP_RULES.lockedLossPct / 100))} (-
              {IFP_RULES.lockedLossPct}%) dan terkunci permanen. Tidak ada daily drawdown dan tidak
              ada consistency rule.
            </span>
          </div>

          <div className="f-rule-line">
            <strong>
              Payout: H+{IFP_RULES.firstPayoutDays}, lalu tiap {IFP_RULES.payoutEveryDays} hari
            </strong>
            <span>
              Payout pertama {IFP_RULES.firstPayoutDays} hari setelah trade pertama
              {result.firstTradeDate ? ` (${result.firstTradeDate} → ${result.nextPayoutDate})` : ""}
              , setelah itu tiap {IFP_RULES.payoutEveryDays} hari selama ada trade baru. Minimum
              withdrawal {fmtUsd(IFP_RULES.minWithdrawal, { decimals: 0 })} dan smart drawdown harus
              sudah lock-in.
            </span>
          </div>

          <div className={`f-rule-line ${result.scaleAvailable ? "" : "warn"}`}>
            <strong>Scaling +{IFP_RULES.scalePct}% → saldo digandakan</strong>
            <span>
              {result.scaleAvailable
                ? `Puncak gain ${result.peakGainPct.toFixed(2)}% sudah melewati +${IFP_RULES.scalePct}% — akun eligible untuk digandakan ke ${fmtUsd(plan.size * 2, { decimals: 0 })}.`
                : `Puncak gain ${result.peakGainPct.toFixed(2)}%. Butuh +${IFP_RULES.scalePct}% (${fmtUsd(plan.size * (IFP_RULES.scalePct / 100))}) untuk scaling ke ${fmtUsd(plan.size * 2, { decimals: 0 })}.`}
            </span>
          </div>

          {result.payouts.length > 0 ? (
            <>
              <h3 style={{ marginTop: 18 }}>Riwayat payout simulasi</h3>
              <div className="table-wrap f-log-wrap">
                <table className="f-log-table">
                  <thead>
                    <tr>
                      <th>Tanggal</th>
                      <th style={{ textAlign: "right" }}>Profit</th>
                      <th style={{ textAlign: "right" }}>Payout ({IFP_RULES.splitPct}%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.payouts.map((p) => (
                      <tr key={p.date}>
                        <td className="muted">{p.date}</td>
                        <td style={{ textAlign: "right" }}>{fmtUsd(p.gross)}</td>
                        <td style={{ textAlign: "right", fontWeight: 600 }} className="pos">
                          {fmtUsd(p.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small muted">
                Total payout {fmtUsd(result.totalPayout)}. Profit minimal untuk balik modal fee:{" "}
                <strong>{fmtUsd(breakEvenProfit)}</strong>.
              </p>
            </>
          ) : (
            <p className="small muted">
              Estimasi payout jika request sekarang:{" "}
              <strong>
                {result.locked && !result.breached
                  ? fmtUsd(result.pendingPayout)
                  : "belum bisa (belum lock-in)"}
              </strong>
              . Profit minimal untuk balik modal fee: <strong>{fmtUsd(breakEvenProfit)}</strong>.
            </p>
          )}
        </div>

        <div className="card">
          <h2>3. Sumber data otomatis</h2>
          {currency !== "USD" ? (
            <div className="banner warn" style={{ marginBottom: 12 }}>
              Mata uang jurnal kamu <strong>{currency}</strong>, sedangkan akun Instant Funding
              dalam USD. Simulasi menganggap P/L jurnal sudah dalam USD.
            </div>
          ) : null}
          <p className="small muted" style={{ marginTop: 0 }}>
            P/L harian diambil otomatis dari jurnal Pipbook: total{" "}
            <strong>profit + komisi + swap</strong> per hari, urut dari tanggal paling lama. Tidak
            ada input manual. Simulasi memakai P/L harian tertutup — drawdown intraday (floating)
            tidak terlihat.
          </p>
          <div className="f-plan-facts" style={{ marginTop: 12 }}>
            <div>
              <span>Hari trading (periode ini)</span>
              <strong>{scopedDays.length} hari</strong>
            </div>
            <div>
              <span>Hari profit / loss</span>
              <strong>
                {wins.length} / {losses.length}
              </strong>
            </div>
            <div>
              <span>Hari terbaik</span>
              <strong className="pos">
                {bestDay ? `${bestDay.date} · ${fmtUsd(bestDay.pnl, { sign: true })}` : "—"}
              </strong>
            </div>
            <div>
              <span>Hari terburuk</span>
              <strong className="neg">
                {worstDay ? `${worstDay.date} · ${fmtUsd(worstDay.pnl, { sign: true })}` : "—"}
              </strong>
            </div>
            <div>
              <span>Hari trade pertama</span>
              <strong>{firstTrade ?? "—"}</strong>
            </div>
            <div>
              <span>Jadwal payout berikutnya</span>
              <strong>{result.nextPayoutDate ?? "—"}</strong>
            </div>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <a className="btn" href="/trades">
              Lihat jurnal trade
            </a>
            <a className="btn" href="/calendar">
              Kalender P/L
            </a>
          </div>
        </div>
      </div>

      {/* Rekap harian */}
      <div className="card">
        <div className="card-title-row">
          <h2>Rekap harian simulasi (dari jurnal)</h2>
          <span className="small muted">
            {active.startDate ? `Mulai ${active.startDate}` : "Semua data jurnal"} ·{" "}
            {result.rows.length} hari diproses
          </span>
        </div>
        {result.rows.length === 0 ? (
          <div className="empty">
            Belum ada data trade di periode ini. Catat trade lewat bot atau sync MT5 dulu.
          </div>
        ) : (
          <div className="table-wrap f-log-wrap">
            <table className="f-log-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>P/L hari</th>
                  <th style={{ textAlign: "right" }}>Saldo</th>
                  <th style={{ textAlign: "right" }}>Floor</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.date}>
                    <td className="muted">{r.date}</td>
                    <td>
                      <span className="tag">
                        {r.locked
                          ? `Lock-in -${IFP_RULES.lockedLossPct}%`
                          : `Awal -${IFP_RULES.maxLossPct}%`}
                      </span>
                    </td>
                    <td
                      style={{ textAlign: "right", fontWeight: 600 }}
                      className={r.pnl > 0 ? "pos" : r.pnl < 0 ? "neg" : "muted"}
                    >
                      {fmtUsd(r.pnl, { sign: true })}
                    </td>
                    <td style={{ textAlign: "right" }}>{fmtUsd(r.endBalance)}</td>
                    <td style={{ textAlign: "right" }} className="muted">
                      {fmtUsd(r.floor)}
                    </td>
                    <td>
                      {r.flags.length ? (
                        <div className="f-flags">
                          {r.flags.map((f) => (
                            <span key={f} className={`f-flag ${flagTone(f)}`}>
                              {f}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
