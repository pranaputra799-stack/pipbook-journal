"use client";

import { useEffect, useMemo, useState } from "react";
import {
  FUTURES_MODELS,
  FUTURES_PLANS,
  fmtCompact,
  fmtUsd,
  getModel,
  getPlan,
  plansForModel,
  type FuturesModelId,
  type FuturesPlan,
} from "@/lib/futures";

export type DailyPoint = { date: string; pnl: number };

type Scenario = {
  id: string;
  name: string;
  model: FuturesModelId;
  planId: string;
  dllAddon: boolean;
  startDate: string;
};

type Store = { scenarios: Scenario[]; activeId: string };

const STORAGE_KEY = "pipbook-futures-sim-v2";

type Row = {
  date: string;
  pnl: number;
  startBalance: number;
  endBalance: number;
  floor: number;
  funded: boolean;
  flags: string[];
};

type SimResult = {
  rows: Row[];
  totalDays: number;
  balance: number;
  net: number;
  floor: number;
  requiredTarget: number;
  consistencyRaised: boolean;
  breached: boolean;
  breachReason: string;
  passedIndex: number | null;
  passedDate: string | null;
  passProfit: number;
  fundedDays: number;
  fundedProfit: number;
  fundedMaxDay: number;
  fundedConsistencyOk: boolean;
  estReward: number;
  withdrawable: number;
  dllHits: number;
};

function effectivePlan(plan: FuturesPlan, dllAddon: boolean): FuturesPlan {
  if (plan.model === "rapid_pro" && dllAddon && plan.dllAddon) {
    return {
      ...plan,
      dailyLoss: plan.dllAddon.amount,
      priceFirst: plan.dllAddon.priceFirst,
      priceRegular: plan.dllAddon.priceRegular,
    };
  }
  return plan;
}

function runSim(plan: FuturesPlan, sc: Scenario, daily: DailyPoint[]): SimResult {
  const days = daily.filter((d) => !sc.startDate || d.date >= sc.startDate);
  let balance = plan.size;
  let highestEod = plan.size;
  let floor = Math.min(Math.max(plan.size - plan.maxLoss, highestEod - plan.maxLoss), plan.lockAt);
  let requiredTarget = plan.target;
  let maxDayProfit = 0;
  let fundedMaxDay = 0;
  let balanceAtFunded: number | null = null;
  let phaseFunded = false;
  let breached = false;
  let breachReason = "";
  let passedIndex: number | null = null;
  let passedDate: string | null = null;
  let passProfit = 0;
  let fundedDays = 0;
  let consistencyRaised = false;
  let dllHits = 0;
  const rows: Row[] = [];

  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (breached) break;
    const wasFunded = phaseFunded;
    const startBalance = balance;
    const flags: string[] = [];

    balance += d.pnl;

    if (plan.dailyLoss && d.pnl < -plan.dailyLoss) {
      dllHits++;
      flags.push(
        `Daily loss limit ${fmtUsd(plan.dailyLoss)} tersentuh (soft breach, hari dihentikan)`,
      );
    }

    highestEod = Math.max(highestEod, balance);
    floor = Math.min(Math.max(plan.size - plan.maxLoss, highestEod - plan.maxLoss), plan.lockAt);

    if (balance < floor) {
      breached = true;
      breachReason = `Saldo EOD ${fmtUsd(balance)} jatuh di bawah max loss limit ${fmtUsd(floor)}`;
      flags.push("BREACH — max loss limit");
    } else if (!wasFunded) {
      if (plan.consistencyChallenge) {
        if (d.pnl > 0) maxDayProfit = Math.max(maxDayProfit, d.pnl);
        const threshold = (plan.target * plan.consistencyChallenge) / 100;
        if (maxDayProfit > threshold) {
          const newRequired = maxDayProfit / (plan.consistencyChallenge / 100);
          if (newRequired > requiredTarget) {
            requiredTarget = newRequired;
            consistencyRaised = true;
          }
          flags.push(
            `Profit harian ${fmtUsd(d.pnl)} lewat batas ${plan.consistencyChallenge}% — target naik ke ${fmtUsd(
              requiredTarget,
            )}`,
          );
        }
      }
      if (plan.target > 0 && balance - plan.size >= requiredTarget) {
        passedIndex = i;
        passedDate = d.date;
        passProfit = balance - plan.size;
        phaseFunded = true;
        balanceAtFunded = balance;
        flags.push("Target profit tercapai — challenge lulus");
      }
    } else {
      fundedDays++;
      if (plan.consistencyFunded && d.pnl > 0) {
        fundedMaxDay = Math.max(fundedMaxDay, d.pnl);
      }
    }

    rows.push({
      date: d.date,
      pnl: d.pnl,
      startBalance,
      endBalance: balance,
      floor,
      funded: wasFunded,
      flags,
    });
  }

  const fundedProfit = phaseFunded ? balance - (balanceAtFunded ?? balance) : 0;

  let fundedConsistencyOk = true;
  if (phaseFunded && plan.consistencyFunded && fundedProfit > 0) {
    fundedConsistencyOk = fundedMaxDay <= (fundedProfit * plan.consistencyFunded) / 100 + 0.0001;
  }
  const estReward = phaseFunded && !breached ? Math.max(0, fundedProfit) * (plan.rewardShare / 100) : 0;
  const withdrawable = plan.maxWithdrawal ? Math.min(estReward, plan.maxWithdrawal) : estReward;

  return {
    rows,
    totalDays: days.length,
    balance,
    net: balance - plan.size,
    floor,
    requiredTarget,
    consistencyRaised,
    breached,
    breachReason,
    passedIndex,
    passedDate,
    passProfit,
    fundedDays,
    fundedProfit,
    fundedMaxDay,
    fundedConsistencyOk,
    estReward,
    withdrawable,
    dllHits,
  };
}

function scenarioStatus(r: SimResult): "challenge" | "passed" | "funded" | "failed" {
  if (r.breached) return "failed";
  if (r.passedIndex !== null) return r.fundedDays > 0 ? "funded" : "passed";
  return "challenge";
}

function statusLabel(s: "challenge" | "passed" | "funded" | "failed") {
  return s === "challenge"
    ? "Challenge berjalan"
    : s === "passed"
      ? "Lulus challenge"
      : s === "funded"
        ? "Fase funded"
        : "Akun breach";
}

function statusShort(s: "challenge" | "passed" | "funded" | "failed") {
  return s === "challenge" ? "Challenge" : s === "passed" ? "Lulus" : s === "funded" ? "Funded" : "Breach";
}

export function FuturesSimulator({
  daily,
  currency = "USD",
}: {
  daily: DailyPoint[];
  currency?: string;
}) {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [activeId, setActiveId] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let next: Store | null = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Store;
        if (parsed && Array.isArray(parsed.scenarios) && parsed.scenarios.length) {
          const valid = parsed.scenarios.filter(
            (s) =>
              s &&
              typeof s.id === "string" &&
              FUTURES_MODELS.some((m) => m.id === s.model) &&
              FUTURES_PLANS.some((p) => p.id === s.planId),
          );
          if (valid.length) {
            const active = valid.some((s) => s.id === parsed.activeId) ? parsed.activeId : valid[0].id;
            next = { scenarios: valid, activeId: active };
          }
        }
      }
    } catch {
      // abaikan data rusak
    }
    if (!next) {
      const def: Scenario = {
        id: `sc-${Date.now()}`,
        name: "Flex 50K",
        model: "flex",
        planId: "flex-50k",
        dllAddon: false,
        startDate: "",
      };
      next = { scenarios: [def], activeId: def.id };
    }
    setScenarios(next.scenarios);
    setActiveId(next.activeId);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ scenarios, activeId }));
    } catch {
      // private mode / penuh
    }
  }, [scenarios, activeId, loaded]);

  const active = scenarios.find((s) => s.id === activeId) ?? scenarios[0];
  const basePlan = active ? getPlan(active.planId) : getPlan("flex-50k");
  const plan = useMemo(
    () => effectivePlan(basePlan, active?.dllAddon ?? false),
    [basePlan, active?.dllAddon],
  );
  const model = active ? getModel(active.model) : FUTURES_MODELS[0];
  const result = useMemo(
    () => (active ? runSim(plan, active, daily) : null),
    [plan, active, daily],
  );

  const scenarioResults = useMemo(() => {
    const map = new Map<string, SimResult>();
    for (const sc of scenarios) {
      const p = effectivePlan(getPlan(sc.planId), sc.dllAddon);
      map.set(sc.id, runSim(p, sc, daily));
    }
    return map;
  }, [scenarios, daily]);

  if (!loaded || !active || !result) {
    return <div className="card empty">Memuat simulator…</div>;
  }

  const status = scenarioStatus(result);
  const fundedActive = result.passedIndex !== null;
  const progress =
    !fundedActive && result.requiredTarget > 0
      ? Math.max(0, Math.min(100, (result.net / result.requiredTarget) * 100))
      : 0;
  const distanceToFloor = result.balance - result.floor;
  const consistencyTarget = plan.consistencyChallenge
    ? (plan.target * plan.consistencyChallenge) / 100
    : null;
  const breakEvenProfit = plan.priceFirst / (plan.rewardShare / 100);

  const scopedDays = daily.filter((d) => !active.startDate || d.date >= active.startDate);
  const wins = scopedDays.filter((d) => d.pnl > 0);
  const losses = scopedDays.filter((d) => d.pnl < 0);
  const bestDay = [...scopedDays].sort((a, b) => b.pnl - a.pnl)[0];
  const worstDay = [...scopedDays].sort((a, b) => a.pnl - b.pnl)[0];
  const skippedAfterBreach = result.totalDays - result.rows.length;

  function updateActive(patch: Partial<Scenario>) {
    setScenarios((list) => list.map((s) => (s.id === active.id ? { ...s, ...patch } : s)));
  }

  function selectModel(id: FuturesModelId) {
    const first = plansForModel(id)[0];
    updateActive({ model: id, planId: first.id, dllAddon: false });
  }

  function selectPlan(id: string) {
    updateActive({ planId: id, dllAddon: false });
  }

  function addScenario() {
    const n = scenarios.length + 1;
    const copy: Scenario = {
      ...active,
      id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${model.name} ${fmtCompact(plan.size)} #${n}`,
    };
    setScenarios((list) => [...list, copy]);
    setActiveId(copy.id);
  }

  function deleteScenario(id: string) {
    setScenarios((list) => {
      const next = list.filter((s) => s.id !== id);
      if (!next.length) {
        const def: Scenario = {
          id: `sc-${Date.now()}`,
          name: "Flex 50K",
          model: "flex",
          planId: "flex-50k",
          dllAddon: false,
          startDate: "",
        };
        setActiveId(def.id);
        return [def];
      }
      if (id === activeId) setActiveId(next[0].id);
      return next;
    });
  }

  return (
    <div className="futures-sim">
      {/* Skenario tersimpan */}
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
            const st = r ? scenarioStatus(r) : "challenge";
            const p = getPlan(sc.planId);
            return (
              <div key={sc.id} className={`f-scenario ${sc.id === active.id ? "on" : ""}`}>
                <button
                  type="button"
                  className="f-scenario-open"
                  onClick={() => setActiveId(sc.id)}
                >
                  <strong>{sc.name}</strong>
                  <span className="small muted">
                    {getModel(sc.model).name} · {fmtCompact(p.size)} ·{" "}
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

      {/* Pemilih model & ukuran akun */}
      <div className="card">
        <div className="card-title-row">
          <h2>1. Pilih model & ukuran akun</h2>
          <a
            className="small muted"
            href="https://fundednext.com/futures"
            target="_blank"
            rel="noreferrer"
          >
            fundednext.com/futures ↗
          </a>
        </div>

        <div className="f-model-tabs">
          {FUTURES_MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`f-model-tab ${active.model === m.id ? "on" : ""}`}
              onClick={() => selectModel(m.id)}
            >
              <strong>{m.name}</strong>
              <span>{m.tagline}</span>
            </button>
          ))}
        </div>

        <div className="f-size-row">
          {plansForModel(active.model).map((p) => (
            <button
              key={p.id}
              type="button"
              className={`f-size ${active.planId === p.id ? "on" : ""}`}
              onClick={() => selectPlan(p.id)}
            >
              <strong>{fmtCompact(p.size)}</strong>
              <span className="f-size-price">{fmtUsd(p.priceFirst)}</span>
              <span className="f-size-sub">
                {p.target > 0 ? `Target ${fmtUsd(p.target, { decimals: 0 })}` : "Tanpa target"}
              </span>
            </button>
          ))}
        </div>

        {basePlan.dllAddon ? (
          <label className="check-label" style={{ marginTop: 14, marginBottom: 0 }}>
            <input
              type="checkbox"
              checked={active.dllAddon}
              onChange={(e) => updateActive({ dllAddon: e.target.checked })}
            />
            <span>
              Tambah Daily Loss Limit add-on {fmtUsd(basePlan.dllAddon.amount, { decimals: 0 })} (harga
              jadi {fmtUsd(basePlan.dllAddon.priceFirst)})
            </span>
          </label>
        ) : null}

        <div className="f-plan-facts">
          <div>
            <span>Biaya pertama</span>
            <strong>{fmtUsd(plan.priceFirst)}</strong>
          </div>
          <div>
            <span>Harga normal</span>
            <strong>{fmtUsd(plan.priceRegular)}</strong>
          </div>
          <div>
            <span>Max loss (EOD trailing)</span>
            <strong>{fmtUsd(plan.maxLoss, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>Drawdown terkunci di</span>
            <strong>{fmtUsd(plan.lockAt, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>Daily loss limit</span>
            <strong>{plan.dailyLoss ? fmtUsd(plan.dailyLoss, { decimals: 0 }) : "Tidak ada"}</strong>
          </div>
          <div>
            <span>Konsistensi</span>
            <strong>
              {plan.consistencyChallenge
                ? `${plan.consistencyChallenge}% challenge`
                : plan.consistencyFunded
                  ? `${plan.consistencyFunded}% funded`
                  : "Tidak ada"}
            </strong>
          </div>
          <div>
            <span>Reward share</span>
            <strong>{plan.rewardShare}%</strong>
          </div>
          <div>
            <span>Kontrak maks</span>
            <strong>
              {plan.minis} mini / {plan.micros} micro
            </strong>
          </div>
        </div>
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          {model.consistencyNote}. Payout: {plan.payoutText}
          {plan.maxWithdrawal
            ? ` · estimasi maks ${fmtUsd(plan.maxWithdrawal, { decimals: 0 })} per penarikan`
            : ""}
          .{plan.resetFee ? ` Reset fee ${fmtUsd(plan.resetFee)}.` : ""} Nominal buffer & syarat
          benchmark days belum dipublikasikan resmi — cek dashboard FundedNext.
        </p>
      </div>

      {/* Kartu status utama */}
      <div className="grid cols-4">
        <div className="card stat">
          <div className="label">Saldo simulasi</div>
          <div className="value">{fmtUsd(result.balance)}</div>
          <div className={`hint ${result.net > 0 ? "pos" : result.net < 0 ? "neg" : ""}`}>
            {fmtUsd(result.net, { sign: true })} ({((result.net / plan.size) * 100).toFixed(2)}%)
          </div>
        </div>
        <div className="card stat">
          <div className="label">Status</div>
          <div className="value">
            <span className={`f-badge ${status}`}>{statusLabel(status)}</span>
          </div>
          <div className="hint">
            {fundedActive
              ? `Lulus ${result.passedDate} · ${result.fundedDays} hari funded`
              : `Target profit ${fmtUsd(result.requiredTarget, { decimals: 0 })}`}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Batas rugi (EOD trailing)</div>
          <div className="value">{fmtUsd(result.floor)}</div>
          <div className={`hint ${distanceToFloor < plan.maxLoss * 0.25 ? "neg" : ""}`}>
            Sisa ruang {fmtUsd(distanceToFloor)} ke batas bawah
          </div>
        </div>
        <div className="card stat">
          <div className="label">Hari disimulasikan</div>
          <div className="value">{result.rows.length}</div>
          <div className="hint">
            dari {result.totalDays} hari trading jurnal
            {result.dllHits > 0 ? ` · ${result.dllHits} hari kena DLL` : ""}
          </div>
        </div>
      </div>

      {result.breached ? (
        <div className="banner warn">
          <strong>Akun breach:</strong> {result.breachReason}.
          {skippedAfterBreach > 0
            ? ` ${skippedAfterBreach} hari setelahnya tidak dihitung.`
            : ""}{" "}
          Coba ubah tanggal mulai atau pilih ukuran akun lain.
        </div>
      ) : status === "passed" ? (
        <div className="banner">
          <strong>Selamat, challenge lulus!</strong> Pada {result.passedDate}, profit{" "}
          {fmtUsd(result.passProfit, { sign: true })} sudah melewati target{" "}
          {fmtUsd(result.requiredTarget, { decimals: 0 })}. Belum ada hari trading setelah lulus di
          data jurnal untuk simulasi fase funded.
        </div>
      ) : status === "funded" ? (
        <div className="banner">
          <strong>Challenge lulus di {result.passedDate}.</strong> Hari-hari setelahnya dihitung
          sebagai fase FundedNext Account. Profit sejak funded:{" "}
          {fmtUsd(result.fundedProfit, { sign: true })}.
        </div>
      ) : null}

      <div className="grid cols-2">
        {/* Progres & aturan */}
        <div className="card">
          <h2>2. Progres & aturan</h2>

          {!fundedActive ? (
            <>
              <div className="f-progress-head">
                <span>
                  Progres ke target <strong>{fmtUsd(result.requiredTarget, { decimals: 0 })}</strong>
                </span>
                <strong>{progress.toFixed(1)}%</strong>
              </div>
              <div className="f-progress">
                <div className="f-progress-fill" style={{ width: `${progress}%` }} />
              </div>
              <p className="small muted">
                {result.breached
                  ? "Simulasi berhenti di hari breach."
                  : result.net >= 0
                    ? `Butuh ${fmtUsd(Math.max(0, result.requiredTarget - result.net))} lagi untuk lulus.`
                    : `Masih kurang ${fmtUsd(result.requiredTarget - result.net)} dari target.`}
              </p>
              {plan.consistencyChallenge ? (
                <div className="f-rule-line">
                  <strong>Consistency {plan.consistencyChallenge}%</strong>
                  <span>
                    Profit satu hari maksimal {fmtUsd(consistencyTarget ?? 0, { decimals: 0 })} (dari
                    target). Kalau lewat, target total dihitung ulang: profit hari tertinggi ÷{" "}
                    {plan.consistencyChallenge}%.
                    {result.consistencyRaised
                      ? ` Target sekarang naik jadi ${fmtUsd(result.requiredTarget)}.`
                      : ""}
                  </span>
                </div>
              ) : (
                <div className="f-rule-line">
                  <strong>Consistency</strong>
                  <span>Tidak ada consistency rule di fase challenge model ini.</span>
                </div>
              )}
              {plan.dailyLoss ? (
                <div className="f-rule-line">
                  <strong>Daily loss limit {fmtUsd(plan.dailyLoss, { decimals: 0 })}</strong>
                  <span>
                    Soft breach: hari dengan rugi melebihi batas ini ditandai, akun tidak langsung
                    gagal.
                  </span>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <p className="small" style={{ marginTop: 0 }}>
                Challenge lulus pada <strong>{result.passedDate}</strong> dengan profit{" "}
                <strong className="pos">{fmtUsd(result.passProfit, { sign: true })}</strong> (target{" "}
                {fmtUsd(result.requiredTarget, { decimals: 0 })}).
              </p>
              <div className="f-reward-box">
                <div>
                  <span className="small muted">Profit sejak mulai funded</span>
                  <strong className={result.fundedProfit >= 0 ? "pos" : "neg"}>
                    {fmtUsd(result.fundedProfit, { sign: true })}
                  </strong>
                </div>
                <div>
                  <span className="small muted">Estimasi reward ({plan.rewardShare}%)</span>
                  <strong className="pos">{fmtUsd(result.estReward)}</strong>
                </div>
                <div>
                  <span className="small muted">Estimasi maks. per penarikan</span>
                  <strong>
                    {plan.maxWithdrawal ? fmtUsd(result.withdrawable) : fmtUsd(result.estReward)}
                  </strong>
                </div>
              </div>
              {plan.consistencyFunded ? (
                <div className={`f-rule-line ${result.fundedConsistencyOk ? "" : "warn"}`}>
                  <strong>Consistency {plan.consistencyFunded}% (syarat withdraw)</strong>
                  <span>
                    {result.fundedProfit <= 0
                      ? "Belum ada profit funded untuk dihitung."
                      : result.fundedConsistencyOk
                        ? `Terpenuhi — hari profit terbesar ${fmtUsd(result.fundedMaxDay)} ≤ ${plan.consistencyFunded}% dari total profit ${fmtUsd(result.fundedProfit)}.`
                        : `Belum terpenuhi — hari profit terbesar ${fmtUsd(result.fundedMaxDay)} melebihi ${plan.consistencyFunded}% dari total profit ${fmtUsd(result.fundedProfit)}.`}
                  </span>
                </div>
              ) : (
                <div className="f-rule-line">
                  <strong>Consistency</strong>
                  <span>Tidak ada consistency rule di fase funded model ini.</span>
                </div>
              )}
              {plan.dailyLoss ? (
                <div className="f-rule-line">
                  <strong>Daily loss limit {fmtUsd(plan.dailyLoss, { decimals: 0 })}</strong>
                  <span>
                    Soft breach: hari dengan rugi melebihi batas ditandai, akun tidak langsung gagal.
                  </span>
                </div>
              ) : null}
              <p className="small muted">
                Payout {plan.payoutText.toLowerCase()}. Estimasi reward belum memasukkan buffer,
                benchmark days, dan pajak. Profit minimal untuk balik modal fee:{" "}
                <strong>{fmtUsd(breakEvenProfit)}</strong>.
              </p>
            </>
          )}
        </div>

        {/* Info sumber data otomatis */}
        <div className="card">
          <h2>3. Sumber data otomatis</h2>
          {currency !== "USD" ? (
            <div className="banner warn" style={{ marginBottom: 12 }}>
              Mata uang jurnal kamu <strong>{currency}</strong>, sedangkan aturan futures dalam USD.
              Simulasi ini menganggap P/L jurnal sudah dalam USD.
            </div>
          ) : null}
          <p className="small muted" style={{ marginTop: 0 }}>
            P/L harian diambil otomatis dari jurnal Pipbook: total <strong>profit + komisi + swap</strong>{" "}
            per hari, urut dari tanggal paling lama. Tidak ada input manual — cukup catat trade seperti
            biasa lewat bot atau sync MT5.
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
            {active.startDate ? `Mulai ${active.startDate}` : "Semua data jurnal"} · {result.rows.length}{" "}
            hari diproses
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
                  <th>Fase</th>
                  <th style={{ textAlign: "right" }}>P/L hari</th>
                  <th style={{ textAlign: "right" }}>Saldo</th>
                  <th style={{ textAlign: "right" }}>Batas rugi</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.date}>
                    <td className="muted">{r.date}</td>
                    <td>
                      <span className="tag">{r.funded ? "Funded" : "Challenge"}</span>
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
                            <span
                              key={f}
                              className={`f-flag ${
                                f.startsWith("BREACH")
                                  ? "bad"
                                  : f.includes("lulus")
                                    ? "good"
                                    : "warn"
                              }`}
                            >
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
