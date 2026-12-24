"use client";

import { useEffect, useMemo, useState } from "react";
import { fmtCompact, fmtUsd } from "@/lib/futures";
import {
  SQUAD_MODELS,
  SQUAD_PLANS,
  SQUAD_RULES,
  getSquadModel,
  getSquadPlan,
  squadPlansForModel,
  type SquadModelId,
  type SquadPlan,
} from "@/lib/squad";
import type { DailyPoint } from "@/components/futures-simulator";

type Scenario = {
  id: string;
  name: string;
  planId: string;
  startDate: string;
};

type Store = { scenarios: Scenario[]; activeId: string };

const STORAGE_KEY = "pipbook-squad-sim-v1";

type Row = {
  date: string;
  pnl: number;
  startBalance: number;
  endBalance: number;
  dailyFloor: number;
  funded: boolean;
  flags: string[];
};

type SimResult = {
  rows: Row[];
  totalDays: number;
  balance: number;
  net: number;
  requiredTarget: number;
  maxLossFloor: number;
  breached: boolean;
  breachReason: string;
  passedIndex: number | null;
  passedDate: string | null;
  passProfit: number;
  qualDays: number;
  fundedDays: number;
  fundedProfit: number;
  fundedQualDays: number;
  floatingHits: number;
  estReward80: number;
  estRewardLow: number;
  bonusUnlocked: boolean;
  bonusAmount: number;
  totalEst: number;
  instant: boolean;
};

function runSim(plan: SquadPlan, sc: Scenario, daily: DailyPoint[]): SimResult {
  const model = getSquadModel(plan.model);
  const days = daily.filter((d) => !sc.startDate || d.date >= sc.startDate);
  let balance = plan.size;
  let balanceAtFunded: number | null = model.instant ? plan.size : null;
  let phaseFunded = model.instant;
  let breached = false;
  let breachReason = "";
  let passedIndex: number | null = null;
  let passedDate: string | null = null;
  let passProfit = 0;
  let qualDays = 0;
  let fundedDays = 0;
  let fundedQualDays = 0;
  let floatingHits = 0;
  const rows: Row[] = [];

  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (breached) break;
    const wasFunded = phaseFunded;
    const startBalance = balance;
    const dailyLimit = startBalance * (model.dailyLossPct / 100);
    const dailyFloor = startBalance - dailyLimit;
    const flags: string[] = [];

    balance += d.pnl;

    const dailyHit = d.pnl < -dailyLimit;
    const maxHit = balance < plan.maxLossFloor;
    if (dailyHit || maxHit) {
      breached = true;
      if (dailyHit && maxHit) {
        breachReason = `Rugi harian ${fmtUsd(-d.pnl)} melewati daily drawdown ${fmtUsd(
          dailyLimit,
        )} dan saldo ${fmtUsd(balance)} di bawah max loss ${model.maxLossPct}% (${fmtUsd(
          plan.maxLossFloor,
        )})`;
        flags.push(`BREACH — daily ${model.dailyLossPct}% & max loss ${model.maxLossPct}%`);
      } else if (dailyHit) {
        breachReason = `Rugi harian ${fmtUsd(-d.pnl)} melewati daily drawdown ${model.dailyLossPct}% (${fmtUsd(
          dailyLimit,
        )})`;
        flags.push(`BREACH — daily drawdown ${model.dailyLossPct}%`);
      } else {
        breachReason = `Saldo ${fmtUsd(balance)} di bawah max loss ${model.maxLossPct}% static (${fmtUsd(
          plan.maxLossFloor,
        )})`;
        flags.push(`BREACH — max loss ${model.maxLossPct}% static`);
      }
      rows.push({
        date: d.date,
        pnl: d.pnl,
        startBalance,
        endBalance: balance,
        dailyFloor,
        funded: wasFunded,
        flags,
      });
      break;
    }

    const qualifies = d.pnl >= plan.minDayProfit;

    if (!wasFunded) {
      if (qualifies) qualDays++;
      const totalProfit = balance - plan.size;
      if (totalProfit >= plan.target) {
        if (qualDays >= model.minDays) {
          passedIndex = i;
          passedDate = d.date;
          passProfit = totalProfit;
          phaseFunded = true;
          balanceAtFunded = balance;
          flags.push(
            `Target ${model.targetPct}% & min ${model.minDays} hari profit ≥${SQUAD_RULES.minDayProfitPct}% terpenuhi — Phase 1 lulus`,
          );
        } else {
          flags.push(
            `Target ${model.targetPct}% tercapai, tapi min ${model.minDays} hari profit ≥${SQUAD_RULES.minDayProfitPct}% baru ${qualDays} hari`,
          );
        }
      } else if (qualifies) {
        flags.push(`Hari profit ≥${SQUAD_RULES.minDayProfitPct}% (${qualDays}/${model.minDays})`);
      }
    } else {
      fundedDays++;
      if (qualifies) fundedQualDays++;
      const floatLimit = plan.size * (model.floatingRulePct / 100);
      if (d.pnl <= -floatLimit) {
        floatingHits++;
        flags.push(
          `Rugi harian ≥ ${model.floatingRulePct}% (${fmtUsd(floatLimit)}) — indikasi kena floating risk rule (pelanggaran ke-${floatingHits})`,
        );
      }
    }

    rows.push({
      date: d.date,
      pnl: d.pnl,
      startBalance,
      endBalance: balance,
      dailyFloor,
      funded: wasFunded,
      flags,
    });
  }

  const fundedProfit = phaseFunded ? balance - (balanceAtFunded ?? balance) : 0;
  const estReward80 =
    phaseFunded && fundedProfit > 0 ? fundedProfit * (model.splitPct / 100) : 0;
  const estRewardLow =
    phaseFunded && fundedProfit > 0 ? fundedProfit * (model.lowSplitPct / 100) : 0;
  const bonusUnlocked =
    phaseFunded &&
    plan.bonusAmount > 0 &&
    fundedProfit * (model.splitPct / 100) >= plan.size * (SQUAD_RULES.bonusUnlockSharePct / 100);
  const bonusAmount = bonusUnlocked ? plan.bonusAmount : 0;
  const baseReward = floatingHits > 0 ? estRewardLow : estReward80;

  return {
    rows,
    totalDays: days.length,
    balance,
    net: balance - plan.size,
    requiredTarget: plan.target,
    maxLossFloor: plan.maxLossFloor,
    breached,
    breachReason,
    passedIndex,
    passedDate,
    passProfit,
    qualDays,
    fundedDays,
    fundedProfit,
    fundedQualDays,
    floatingHits,
    estReward80,
    estRewardLow,
    bonusUnlocked,
    bonusAmount,
    totalEst: phaseFunded ? baseReward + bonusAmount : 0,
    instant: model.instant,
  };
}

function scenarioStatus(r: SimResult): "challenge" | "passed" | "funded" | "failed" {
  if (r.breached) return "failed";
  if (r.instant) return "funded";
  if (r.passedIndex !== null) return r.fundedDays > 0 ? "funded" : "passed";
  return "challenge";
}

function statusLabel(s: "challenge" | "passed" | "funded" | "failed") {
  return s === "challenge"
    ? "Phase 1 berjalan"
    : s === "passed"
      ? "Phase 1 lulus"
      : s === "funded"
        ? "Funded Account"
        : "Akun gagal (breach)";
}

function statusShort(s: "challenge" | "passed" | "funded" | "failed") {
  return s === "challenge" ? "Phase 1" : s === "passed" ? "Lulus" : s === "funded" ? "Funded" : "Breach";
}

export function SquadSimulator({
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
            (s) => s && typeof s.id === "string" && SQUAD_PLANS.some((p) => p.id === s.planId),
          );
          if (valid.length) {
            const active = valid.some((s) => s.id === parsed.activeId)
              ? parsed.activeId
              : valid[0].id;
            next = { scenarios: valid, activeId: active };
          }
        }
      }
    } catch {
      // abaikan
    }
    if (!next) {
      const def: Scenario = {
        id: `squad-${Date.now()}`,
        name: "1-Step Lite 50K",
        planId: "lite-50k",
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
      // abaikan
    }
  }, [scenarios, activeId, loaded]);

  const active = scenarios.find((s) => s.id === activeId) ?? scenarios[0];
  const plan = active ? getSquadPlan(active.planId) : SQUAD_PLANS[3];
  const model = getSquadModel(plan.model);
  const result = useMemo(
    () => (active ? runSim(plan, active, daily) : null),
    [plan, active, daily],
  );

  const scenarioResults = useMemo(() => {
    const map = new Map<string, SimResult>();
    for (const sc of scenarios) {
      map.set(sc.id, runSim(getSquadPlan(sc.planId), sc, daily));
    }
    return map;
  }, [scenarios, daily]);

  if (!loaded || !active || !result) {
    return <div className="card empty">Memuat simulator…</div>;
  }

  const status = scenarioStatus(result);
  const fundedActive = model.instant || result.passedIndex !== null;
  const progress =
    !fundedActive && plan.target > 0
      ? Math.max(0, Math.min(100, (result.net / plan.target) * 100))
      : 0;
  const nextDailyFloor = result.balance * (1 - model.dailyLossPct / 100);
  const roomToMaxLoss = result.balance - plan.maxLossFloor;
  const qualDaysFundedNeed = Math.max(0, model.minDays - result.fundedQualDays);

  const scopedDays = daily.filter((d) => !active.startDate || d.date >= active.startDate);
  const wins = scopedDays.filter((d) => d.pnl > 0);
  const losses = scopedDays.filter((d) => d.pnl < 0);
  const bestDay = [...scopedDays].sort((a, b) => b.pnl - a.pnl)[0];
  const worstDay = [...scopedDays].sort((a, b) => a.pnl - b.pnl)[0];
  const skippedAfterBreach = result.totalDays - result.rows.length;

  function updateActive(patch: Partial<Scenario>) {
    setScenarios((list) => list.map((s) => (s.id === active.id ? { ...s, ...patch } : s)));
  }

  function selectModel(id: SquadModelId) {
    const first = squadPlansForModel(id)[0];
    const preferred =
      id === "instant_flex"
        ? first
        : (squadPlansForModel(id).find((p) => p.size === 50000) ?? first);
    updateActive({ planId: preferred.id });
  }

  function addScenario() {
    const n = scenarios.length + 1;
    const copy: Scenario = {
      ...active,
      id: `squad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${model.name} ${fmtCompact(plan.size)} #${n}`,
    };
    setScenarios((list) => [...list, copy]);
    setActiveId(copy.id);
  }

  function deleteScenario(id: string) {
    const next = scenarios.filter((s) => s.id !== id);
    if (!next.length) {
      const def: Scenario = {
          id: `squad-${Date.now()}`,
          name: "1-Step Lite 50K",
          planId: "lite-50k",
          startDate: "",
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
            const st = r ? scenarioStatus(r) : "challenge";
            const p = getSquadPlan(sc.planId);
            return (
              <div key={sc.id} className={`f-scenario ${sc.id === active.id ? "on" : ""}`}>
                <button
                  type="button"
                  className="f-scenario-open"
                  onClick={() => setActiveId(sc.id)}
                >
                  <strong>{sc.name}</strong>
                  <span className="small muted">
                    FundedSquad {getSquadModel(p.model).name} · {fmtCompact(p.size)} ·{" "}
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

      {/* Pilih model & ukuran */}
      <div className="card">
        <div className="card-title-row">
          <h2>1. Pilih model & ukuran akun (FundedSquad 1-Step)</h2>
          <a
            className="small muted"
            href="https://intercom.help/fundedsquad/en/"
            target="_blank"
            rel="noreferrer"
          >
            Help Center FundedSquad ↗
          </a>
        </div>

        <div className="f-model-tabs">
          {SQUAD_MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`f-model-tab ${model.id === m.id ? "on" : ""}`}
              onClick={() => selectModel(m.id)}
            >
              <strong>{m.name}</strong>
              <span>{m.tagline}</span>
            </button>
          ))}
        </div>

        <div className="f-size-row">
          {squadPlansForModel(model.id).map((p) => (
            <button
              key={p.id}
              type="button"
              className={`f-size ${active.planId === p.id ? "on" : ""}`}
              onClick={() => updateActive({ planId: p.id })}
            >
              <strong>{fmtCompact(p.size)}</strong>
              <span className="f-size-price">{fmtUsd(p.price, { decimals: 0 })}</span>
              <span className="f-size-sub">
                {p.target > 0
                  ? `Target ${fmtUsd(p.target, { decimals: 0 })} (${model.targetPct}%)`
                  : "Tanpa target"}
              </span>
            </button>
          ))}
        </div>

        <div className="f-plan-facts">
          <div>
            <span>Biaya sekali bayar</span>
            <strong>{fmtUsd(plan.price, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>{model.instant ? "Target profit" : `Target Phase 1 (${model.targetPct}%)`}</span>
            <strong>{plan.target > 0 ? fmtUsd(plan.target, { decimals: 0 }) : "Tanpa target"}</strong>
          </div>
          <div>
            <span>Daily drawdown {model.dailyLossPct}%</span>
            <strong>{fmtUsd(plan.dailyLoss, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>Max loss {model.maxLossPct}% static</span>
            <strong>
              {fmtUsd(plan.maxLoss, { decimals: 0 })} (floor {fmtUsd(plan.maxLossFloor, { decimals: 0 })})
            </strong>
          </div>
          <div>
            <span>Min. hari profit (syarat payout)</span>
            <strong>
              {model.minDays} hari @ ≥{model.minDayProfitPct}% ({fmtUsd(plan.minDayProfit, { decimals: 0 })})
            </strong>
          </div>
          <div>
            <span>Profit split</span>
            <strong>
              {model.splitPct}% ({model.splitAddonPct}% dengan add-on)
            </strong>
          </div>
          <div>
            <span>Floating loss rule</span>
            <strong>{model.floatingRulePct}% (split turun ke {model.lowSplitPct}%)</strong>
          </div>
          <div>
            <span>Leverage</span>
            <strong>{model.leverage}</strong>
          </div>
        </div>
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          {model.payoutText} · 99% reward diproses dalam 48 jam · tidak ada consistency rule · waktu
          trading unlimited · EA diperbolehkan.
          {model.feeRefundable
            ? " Biaya refundable 100% setelah payout ke-2 (menurut review; cek T&C resmi)."
            : " Biaya tidak refundable."}
          {model.bonusPct > 0
            ? ` Bonus evaluasi ${model.bonusPct}% = ${fmtUsd(plan.bonusAmount, {
                decimals: 0,
              })} setelah profit share funded mencapai ${SQUAD_RULES.bonusUnlockSharePct}% dari saldo awal.`
            : ""}
          {model.instant
            ? ` Minimal withdraw $100 · weekend holding hanya dengan add-on · max risk per trade 1% (soft breach: split ke ${model.lowSplitPct}%, pelanggaran ke-2 akun ditutup).`
            : ""}
        </p>
      </div>

      {/* Stat cards */}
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
              ? model.instant
                ? `Instan funded · ${result.fundedDays} hari trading`
                : `Lulus ${result.passedDate} · ${result.fundedDays} hari funded`
              : `Target Phase 1 ${fmtUsd(plan.target, { decimals: 0 })}`}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Max loss {model.maxLossPct}% (static)</div>
          <div className="value">{fmtUsd(plan.maxLossFloor)}</div>
          <div className={`hint ${roomToMaxLoss < plan.maxLoss * 0.25 ? "neg" : ""}`}>
            Sisa ruang {fmtUsd(roomToMaxLoss)} ke floor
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
          <strong>Akun hard breach:</strong> {result.breachReason}.
          {skippedAfterBreach > 0 ? ` ${skippedAfterBreach} hari setelahnya tidak dihitung.` : ""} Di
          FundedSquad, breach daily/max drawdown menutup akun (tanpa free retry).
        </div>
      ) : model.instant ? (
        <div className="banner">
          <strong>Instant Flex — langsung funded sejak hari pertama.</strong> Tidak ada fase
          challenge &amp; tidak ada target profit. Jaga saldo di atas floor static{" "}
          {fmtUsd(plan.maxLossFloor)} dan daily drawdown 3%; reward dihitung dari profit dengan split{" "}
          {model.splitPct}% setelah minimal {model.minDays} hari profit ≥{model.minDayProfitPct}%.
        </div>
      ) : status === "passed" ? (
        <div className="banner">
          <strong>Selamat, Phase 1 lulus!</strong> Pada {result.passedDate}, profit{" "}
          {fmtUsd(result.passProfit, { sign: true })} sudah mencapai target {model.targetPct}% dan
          syarat minimal {model.minDays} hari profit ≥{SQUAD_RULES.minDayProfitPct}%. Belum ada hari
          trading setelah lulus di data jurnal.
        </div>
      ) : status === "funded" ? (
        <div className="banner">
          <strong>Phase 1 lulus di {result.passedDate}.</strong> Hari-hari setelahnya dihitung sebagai
          Funded Account. Profit sejak funded: {fmtUsd(result.fundedProfit, { sign: true })}.
        </div>
      ) : null}

      <div className="grid cols-2">
        <div className="card">
          <h2>2. Progres & aturan</h2>

          {!fundedActive ? (
            <>
              <div className="f-progress-head">
                <span>
                  Progres ke target <strong>{fmtUsd(plan.target, { decimals: 0 })}</strong>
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
                    ? `Butuh ${fmtUsd(Math.max(0, plan.target - result.net))} lagi untuk mencapai target ${model.targetPct}%.`
                    : `Masih kurang ${fmtUsd(plan.target - result.net)} dari target.`}
              </p>
              <div className={`f-rule-line ${result.qualDays >= model.minDays ? "" : "warn"}`}>
                <strong>
                  Min. {model.minDays} hari profit ≥{SQUAD_RULES.minDayProfitPct}% (
                  {fmtUsd(plan.minDayProfit, { decimals: 0 })}/hari)
                </strong>
                <span>
                  Hari memenuhi: <strong>{result.qualDays}/{model.minDays}</strong>.
                  {result.qualDays >= model.minDays
                    ? " Syarat minimal hari sudah terpenuhi."
                    : ` Kurang ${model.minDays - result.qualDays} hari lagi untuk bisa lulus.`}
                </span>
              </div>
              <div className="f-rule-line">
                <strong>Daily drawdown {model.dailyLossPct}%</strong>
                <span>
                  Dihitung dari nilai tertinggi balance/equity awal hari (reset {SQUAD_RULES.dailyReset}
                  ). Batas hari berikutnya: <strong>{fmtUsd(nextDailyFloor)}</strong> (±
                  {fmtUsd(result.balance * (model.dailyLossPct / 100))} di bawah saldo sekarang).
                  Pelanggaran = hard breach, akun langsung ditutup.
                </span>
              </div>
              <div className="f-rule-line">
                <strong>
                  Max loss {model.maxLossPct}% static = {fmtUsd(plan.maxLossFloor, { decimals: 0 })}
                </strong>
                <span>
                  Floor tetap dari saldo awal seumur akun (tidak trailing). Equity termasuk floating
                  tidak boleh turun di bawah floor ini.
                </span>
              </div>
              <div className="f-rule-line">
                <strong>Consistency rule</strong>
                <span>Tidak ada consistency rule di {model.name} (evaluation maupun funded).</span>
              </div>
            </>
          ) : (
            <>
              {model.instant ? (
                <p className="small" style={{ marginTop: 0 }}>
                  <strong>{model.name}</strong> aktif sejak hari pertama (tanpa fase challenge &amp;
                  tanpa target profit).
                </p>
              ) : (
                <p className="small" style={{ marginTop: 0 }}>
                  Phase 1 lulus pada <strong>{result.passedDate}</strong> dengan profit{" "}
                  <strong className="pos">{fmtUsd(result.passProfit, { sign: true })}</strong>.
                </p>
              )}
              <div className="f-reward-box">
                <div>
                  <span className="small muted">Profit sejak mulai funded</span>
                  <strong className={result.fundedProfit >= 0 ? "pos" : "neg"}>
                    {fmtUsd(result.fundedProfit, { sign: true })}
                  </strong>
                </div>
                <div>
                  <span className="small muted">Estimasi reward ({model.splitPct}%)</span>
                  <strong className="pos">{fmtUsd(result.estReward80)}</strong>
                </div>
                <div>
                  <span className="small muted">Total estimasi + bonus</span>
                  <strong className="pos">{fmtUsd(result.totalEst)}</strong>
                </div>
              </div>
              {model.bonusPct > 0 ? (
                <div className={`f-rule-line ${result.bonusUnlocked ? "" : "warn"}`}>
                  <strong>Bonus evaluasi {model.bonusPct}% = {fmtUsd(plan.bonusAmount, { decimals: 0 })}</strong>
                  <span>
                    {result.bonusUnlocked
                      ? "Sudah unlock — profit share funded sudah mencapai minimal 5% saldo awal. Bonus dibayarkan bersama reward pertama."
                      : `Belum unlock — butuh profit share funded minimal ${SQUAD_RULES.bonusUnlockSharePct}% saldo awal (${fmtUsd(
                          plan.size * (SQUAD_RULES.bonusUnlockSharePct / 100),
                        )} bagian trader).`}
                  </span>
                </div>
              ) : null}
              <div className={`f-rule-line ${result.floatingHits > 0 ? "warn" : ""}`}>
                <strong>Floating risk rule {model.floatingRulePct}% (funded)</strong>
                <span>
                  {result.floatingHits > 0
                    ? `Terdeteksi ${result.floatingHits} hari dengan rugi ≥ ${model.floatingRulePct}% (${fmtUsd(
                        plan.size * (model.floatingRulePct / 100),
                      )}) — pelanggaran pertama menurunkan profit split jadi ${model.lowSplitPct}% untuk payout tersebut (estimasi reward ${fmtUsd(
                        result.estRewardLow,
                      )}); pelanggaran kedua berisiko menutup akun.`
                    : `Belum ada hari dengan rugi ≥ ${model.floatingRulePct}% (${fmtUsd(
                        plan.size * (model.floatingRulePct / 100),
                      )}) di fase funded. Aturan ini menghitung floating loss gabungan secara intraday — simulasi memakai P/L harian tertutup sebagai perkiraan.`}
                </span>
              </div>
              <div className={`f-rule-line ${qualDaysFundedNeed > 0 ? "warn" : ""}`}>
                <strong>
                  Min. {model.minDays} hari profit ≥{SQUAD_RULES.minDayProfitPct}% (syarat payout)
                </strong>
                <span>
                  Hari memenuhi di fase funded: <strong>{result.fundedQualDays}/{model.minDays}</strong>.
                  {qualDaysFundedNeed > 0
                    ? ` Kurang ${qualDaysFundedNeed} hari lagi sebelum reward bisa ditarik (perkiraan dari ketentuan min. trading days).`
                    : " Syarat minimal hari terpenuhi."}
                </span>
              </div>
              <p className="small muted">
                Payout {model.payoutText.toLowerCase()} · minimal payout {fmtUsd(SQUAD_RULES.minPayout, { decimals: 0 })} · split{" "}
                {model.splitPct}% ({model.splitAddonPct}% dengan add-on). Estimasi memakai P/L harian
                tertutup, belum termasuk pajak/biaya.
              </p>
            </>
          )}
        </div>

        <div className="card">
          <h2>3. Sumber data otomatis</h2>
          {currency !== "USD" ? (
            <div className="banner warn" style={{ marginBottom: 12 }}>
              Mata uang jurnal kamu <strong>{currency}</strong>, sedangkan akun FundedSquad dalam USD.
              Simulasi menganggap P/L jurnal sudah dalam USD.
            </div>
          ) : null}
          <p className="small muted" style={{ marginTop: 0 }}>
            P/L harian diambil otomatis dari jurnal Pipbook: total <strong>profit + komisi + swap</strong>{" "}
            per hari, urut dari tanggal paling lama. Tidak ada input manual.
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
                  <th>Fase</th>
                  <th style={{ textAlign: "right" }}>P/L hari</th>
                  <th style={{ textAlign: "right" }}>Saldo</th>
                  <th style={{ textAlign: "right" }}>Batas harian ({model.dailyLossPct}%)</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.date}>
                    <td className="muted">{r.date}</td>
                    <td>
                      <span className="tag">{r.funded ? "Funded" : "Phase 1"}</span>
                    </td>
                    <td
                      style={{ textAlign: "right", fontWeight: 600 }}
                      className={r.pnl > 0 ? "pos" : r.pnl < 0 ? "neg" : "muted"}
                    >
                      {fmtUsd(r.pnl, { sign: true })}
                    </td>
                    <td style={{ textAlign: "right" }}>{fmtUsd(r.endBalance)}</td>
                    <td style={{ textAlign: "right" }} className="muted">
                      {fmtUsd(r.dailyFloor)}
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
