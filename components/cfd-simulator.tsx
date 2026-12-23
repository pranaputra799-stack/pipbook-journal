"use client";

import { useEffect, useMemo, useState } from "react";
import { fmtCompact, fmtUsd } from "@/lib/futures";
import { WMT_PLANS, WMT_RULES, getWmtPlan, type WmtPlan } from "@/lib/wmt";
import type { DailyPoint } from "@/components/futures-simulator";

type Scenario = {
  id: string;
  name: string;
  planId: string;
  startDate: string;
};

type Store = { scenarios: Scenario[]; activeId: string };

const STORAGE_KEY = "pipbook-cfd-sim-v1";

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
  fundedDays: number;
  fundedProfit: number;
  fundedLowShareHit: boolean;
  estReward90: number;
  estReward35: number;
  consistencyRatio: number;
  bestDayProfit: number;
};

function runSim(plan: WmtPlan, sc: Scenario, daily: DailyPoint[]): SimResult {
  const days = daily.filter((d) => !sc.startDate || d.date >= sc.startDate);
  let balance = plan.size;
  let maxDayProfit = 0;
  let balanceAtFunded: number | null = null;
  let phaseFunded = false;
  let breached = false;
  let breachReason = "";
  let passedIndex: number | null = null;
  let passedDate: string | null = null;
  let passProfit = 0;
  let fundedDays = 0;
  let fundedLowShareHit = false;
  let lastRatio = 0;
  const rows: Row[] = [];

  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (breached) break;
    const wasFunded = phaseFunded;
    const startBalance = balance;
    const dailyFloor = startBalance - plan.dailyLoss;
    const flags: string[] = [];

    balance += d.pnl;

    const dailyHit = d.pnl < -plan.dailyLoss;
    const maxHit = balance < plan.maxLossFloor;

    if (dailyHit || maxHit) {
      breached = true;
      if (dailyHit && maxHit) {
        breachReason = `Rugi harian ${fmtUsd(-d.pnl)} melewati daily loss ${fmtUsd(
          plan.dailyLoss,
        )} dan saldo ${fmtUsd(balance)} di bawah max loss 6% (${fmtUsd(plan.maxLossFloor)})`;
        flags.push("BREACH — daily loss 3% & max loss 6%");
      } else if (dailyHit) {
        breachReason = `Rugi harian ${fmtUsd(-d.pnl)} melewati daily loss limit 3% (${fmtUsd(
          plan.dailyLoss,
        )})`;
        flags.push("BREACH — daily loss 3% (akun terhenti, perlu beli paket baru)");
      } else {
        breachReason = `Saldo ${fmtUsd(balance)} jatuh di bawah max loss 6% (${fmtUsd(
          plan.maxLossFloor,
        )})`;
        flags.push("BREACH — max loss 6% static");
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

    if (!wasFunded) {
      if (d.pnl > 0) maxDayProfit = Math.max(maxDayProfit, d.pnl);
      const totalProfit = balance - plan.size;
      const ratio = totalProfit > 0 ? (maxDayProfit / totalProfit) * 100 : 0;
      lastRatio = ratio;

      if (totalProfit >= plan.target) {
        if (ratio <= plan.profitConsistencyPhase1 + 0.0001) {
          passedIndex = i;
          passedDate = d.date;
          passProfit = totalProfit;
          phaseFunded = true;
          balanceAtFunded = balance;
          flags.push("Target 10% & profit consistency terpenuhi — Phase 1 lulus");
        } else {
          flags.push(
            `Target 10% tercapai tapi profit consistency ${ratio.toFixed(
              1,
            )}% > ${plan.profitConsistencyPhase1}% — butuh profit lebih konsisten untuk lulus`,
          );
        }
      } else if (ratio > plan.profitConsistencyPhase1) {
        flags.push(
          `Profit consistency ${ratio.toFixed(1)}% > ${plan.profitConsistencyPhase1}% (hari terbaik ${fmtUsd(
            maxDayProfit,
          )})`,
        );
      }
    } else {
      fundedDays++;
      if (d.pnl < -(plan.size * (WMT_RULES.payoutLowShareThresholdPct / 100))) {
        fundedLowShareHit = true;
        flags.push(
          `Rugi harian > ${WMT_RULES.payoutLowShareThresholdPct}% (${fmtUsd(
            plan.size * (WMT_RULES.payoutLowShareThresholdPct / 100),
          )}) — profit share payout ini turun ke ${WMT_RULES.payoutLowSharePct}%`,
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
  const share = plan.rewardShare / 100;
  const lowShare = WMT_RULES.payoutLowSharePct / 100;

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
    fundedDays,
    fundedProfit,
    fundedLowShareHit,
    estReward90: phaseFunded && fundedProfit > 0 ? fundedProfit * share : 0,
    estReward35: phaseFunded && fundedProfit > 0 ? fundedProfit * lowShare : 0,
    consistencyRatio: lastRatio,
    bestDayProfit: maxDayProfit,
  };
}

function scenarioStatus(r: SimResult): "challenge" | "passed" | "funded" | "failed" {
  if (r.breached) return "failed";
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
        : "Akun gagal";
}

function statusShort(s: "challenge" | "passed" | "funded" | "failed") {
  return s === "challenge" ? "Phase 1" : s === "passed" ? "Lulus" : s === "funded" ? "Funded" : "Gagal";
}

export function CfdSimulator({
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
            (s) => s && typeof s.id === "string" && WMT_PLANS.some((p) => p.id === s.planId),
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
        id: `cfd-${Date.now()}`,
        name: "1-Phase 50K",
        planId: "wmt1p-50k",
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
  const plan = active ? getWmtPlan(active.planId) : WMT_PLANS[2];
  const result = useMemo(
    () => (active ? runSim(plan, active, daily) : null),
    [plan, active, daily],
  );

  const scenarioResults = useMemo(() => {
    const map = new Map<string, SimResult>();
    for (const sc of scenarios) {
      map.set(sc.id, runSim(getWmtPlan(sc.planId), sc, daily));
    }
    return map;
  }, [scenarios, daily]);

  if (!loaded || !active || !result) {
    return <div className="card empty">Memuat simulator…</div>;
  }

  const status = scenarioStatus(result);
  const fundedActive = result.passedIndex !== null;
  const progress =
    !fundedActive && plan.target > 0
      ? Math.max(0, Math.min(100, (result.net / plan.target) * 100))
      : 0;
  const consistencyOk =
    result.net > 0 && result.consistencyRatio <= plan.profitConsistencyPhase1 + 0.0001;
  const nextDailyFloor = result.balance - plan.dailyLoss;
  const roomToMaxLoss = result.balance - plan.maxLossFloor;
  const breakEvenProfit = plan.price / (plan.rewardShare / 100);

  const scopedDays = daily.filter((d) => !active.startDate || d.date >= active.startDate);
  const wins = scopedDays.filter((d) => d.pnl > 0);
  const losses = scopedDays.filter((d) => d.pnl < 0);
  const bestDay = [...scopedDays].sort((a, b) => b.pnl - a.pnl)[0];
  const worstDay = [...scopedDays].sort((a, b) => a.pnl - b.pnl)[0];
  const skippedAfterBreach = result.totalDays - result.rows.length;

  function updateActive(patch: Partial<Scenario>) {
    setScenarios((list) => list.map((s) => (s.id === active.id ? { ...s, ...patch } : s)));
  }

  function addScenario() {
    const n = scenarios.length + 1;
    const copy: Scenario = {
      ...active,
      id: `cfd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `1-Phase ${fmtCompact(plan.size)} #${n}`,
    };
    setScenarios((list) => [...list, copy]);
    setActiveId(copy.id);
  }

  function deleteScenario(id: string) {
    setScenarios((list) => {
      const next = list.filter((s) => s.id !== id);
      if (!next.length) {
        const def: Scenario = {
          id: `cfd-${Date.now()}`,
          name: "1-Phase 50K",
          planId: "wmt1p-50k",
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
            const p = getWmtPlan(sc.planId);
            return (
              <div key={sc.id} className={`f-scenario ${sc.id === active.id ? "on" : ""}`}>
                <button
                  type="button"
                  className="f-scenario-open"
                  onClick={() => setActiveId(sc.id)}
                >
                  <strong>{sc.name}</strong>
                  <span className="small muted">
                    WeMasterTrade 1-Phase · {fmtCompact(p.size)} ·{" "}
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

      {/* Pilih ukuran akun */}
      <div className="card">
        <div className="card-title-row">
          <h2>1. Pilih ukuran akun (WeMasterTrade 1-Phase)</h2>
          <a
            className="small muted"
            href="https://faq.wemastertrade.com/"
            target="_blank"
            rel="noreferrer"
          >
            faq.wemastertrade.com ↗
          </a>
        </div>
        <div className="f-size-row">
          {WMT_PLANS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`f-size ${active.planId === p.id ? "on" : ""}`}
              onClick={() => updateActive({ planId: p.id })}
            >
              <strong>{fmtCompact(p.size)}</strong>
              <span className="f-size-price">{fmtUsd(p.price, { decimals: 0 })}</span>
              <span className="f-size-sub">
                Target {fmtUsd(p.target, { decimals: 0 })} (10%)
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
            <span>Target Phase 1 (10%)</span>
            <strong>{fmtUsd(plan.target, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>Daily loss 3% (equity)</span>
            <strong>{fmtUsd(plan.dailyLoss, { decimals: 0 })}</strong>
          </div>
          <div>
            <span>Max loss 6% static</span>
            <strong>
              {fmtUsd(plan.maxLoss, { decimals: 0 })} (floor {fmtUsd(plan.maxLossFloor, { decimals: 0 })})
            </strong>
          </div>
          <div>
            <span>Profit consistency Phase 1</span>
            <strong>≤ {plan.profitConsistencyPhase1}% (hari terbaik)</strong>
          </div>
          <div>
            <span>Risk consistency funded</span>
            <strong>{plan.riskConsistencyFunded}% per trade idea</strong>
          </div>
          <div>
            <span>Profit share</span>
            <strong>{plan.rewardShare}%</strong>
          </div>
          <div>
            <span>Leverage</span>
            <strong>
              {WMT_RULES.leveragePhase1} → funded {WMT_RULES.leverageFunded}
            </strong>
          </div>
        </div>
        <p className="small muted" style={{ margin: "10px 0 0" }}>
          Payout {WMT_RULES.payoutCadence.toLowerCase()} · rata-rata proses 24 jam · platform{" "}
          {WMT_RULES.platform}. Free swap, boleh news trading, hold overnight &amp; weekend, EA
          diperbolehkan. Batas harian reset {WMT_RULES.dailyReset}.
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
              ? `Lulus ${result.passedDate} · ${result.fundedDays} hari funded`
              : `Target Phase 1 ${fmtUsd(plan.target, { decimals: 0 })}`}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Max loss 6% (static)</div>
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
          <strong>Akun gagal:</strong> {result.breachReason}.
          {skippedAfterBreach > 0 ? ` ${skippedAfterBreach} hari setelahnya tidak dihitung.` : ""} Di
          WeMasterTrade, pelanggaran daily loss / max loss menghentikan akun dan perlu beli paket baru.
        </div>
      ) : status === "passed" ? (
        <div className="banner">
          <strong>Selamat, Phase 1 lulus!</strong> Pada {result.passedDate}, profit{" "}
          {fmtUsd(result.passProfit, { sign: true })} sudah mencapai target 10% dan profit consistency
          ≤ {plan.profitConsistencyPhase1}%. Belum ada hari trading setelah lulus di data jurnal.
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
                  ? "Simulasi berhenti di hari pelanggaran."
                  : result.net >= 0
                    ? `Butuh ${fmtUsd(Math.max(0, plan.target - result.net))} lagi untuk mencapai target 10%.`
                    : `Masih kurang ${fmtUsd(plan.target - result.net)} dari target.`}
              </p>
              <div className={`f-rule-line ${result.net > 0 && !consistencyOk ? "warn" : ""}`}>
                <strong>Profit consistency ≤ {plan.profitConsistencyPhase1}% (Phase 1)</strong>
                <span>
                  Hari profit terbesar {fmtUsd(result.bestDayProfit)} ÷ total profit{" "}
                  {fmtUsd(Math.max(0, result.net))} ={" "}
                  <strong>{result.net > 0 ? `${result.consistencyRatio.toFixed(1)}%` : "—"}</strong>
                  {result.net > 0
                    ? consistencyOk
                      ? " — sudah memenuhi syarat."
                      : ` — belum memenuhi. Butuh profit lebih konsisten supaya lulus (atau kurangi profit satu hari).`
                    : ". Syarat ini dicek saat mencapai target 10%."}
                </span>
              </div>
              <div className="f-rule-line">
                <strong>Daily loss limit 3% = {fmtUsd(plan.dailyLoss, { decimals: 0 })}</strong>
                <span>
                  Dihitung dari nilai tertinggi antara saldo/equity awal hari. Batas hari berikutnya:{" "}
                  <strong>{fmtUsd(nextDailyFloor)}</strong>. Kalau tersentuh, akun kena violation
                  (bukan soft breach) dan harus beli paket baru.
                </span>
              </div>
              <div className="f-rule-line">
                <strong>Max loss 6% static = {fmtUsd(plan.maxLossFloor, { decimals: 0 })}</strong>
                <span>
                  Floor tetap dari saldo awal dan tidak ikut naik. Equity (termasuk floating) tidak
                  boleh turun di bawah floor ini.
                </span>
              </div>
            </>
          ) : (
            <>
              <p className="small" style={{ marginTop: 0 }}>
                Phase 1 lulus pada <strong>{result.passedDate}</strong> dengan profit{" "}
                <strong className="pos">{fmtUsd(result.passProfit, { sign: true })}</strong>.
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
                  <strong className="pos">{fmtUsd(result.estReward90)}</strong>
                </div>
                <div>
                  <span className="small muted">
                    Jika kena aturan rugi harian &gt;{WMT_RULES.payoutLowShareThresholdPct}% (share{" "}
                    {WMT_RULES.payoutLowSharePct}%)
                  </span>
                  <strong>{fmtUsd(result.estReward35)}</strong>
                </div>
              </div>
              <div className={`f-rule-line ${result.fundedLowShareHit ? "warn" : ""}`}>
                <strong>Aturan profit share 2% (berlaku paket ≥ 11 Des 2026)</strong>
                <span>
                  {result.fundedLowShareHit
                    ? `Ada hari dengan rugi > 2% (${fmtUsd(plan.size * 0.02)}) di fase funded — profit share untuk payout tersebut turun menjadi ${WMT_RULES.payoutLowSharePct}%. Estimasi reward: ${fmtUsd(result.estReward35)}.`
                    : `Belum ada hari dengan rugi > 2% (${fmtUsd(plan.size * 0.02)}) di fase funded. Estimasi reward memakai share ${plan.rewardShare}%.`}
                </span>
              </div>
              <div className="f-rule-line">
                <strong>Aturan funded lainnya</strong>
                <span>
                  Tanpa target profit; daily loss 3% &amp; max loss 6% tetap berlaku; risk consistency{" "}
                  {plan.riskConsistencyFunded}% per trade idea (pelanggaran = terminasi langsung);
                  payout {WMT_RULES.payoutCadence.toLowerCase()}, proses rata-rata 24 jam; profit
                  consistency tidak diwajibkan di funded.
                </span>
              </div>
              <p className="small muted">
                Estimasi reward belum memasukkan pajak/biaya dan dihitung dari P/L harian tertutup
                (bukan floating intraday). Profit minimal untuk balik modal fee:{" "}
                <strong>{fmtUsd(breakEvenProfit)}</strong>.
              </p>
            </>
          )}
        </div>

        <div className="card">
          <h2>3. Sumber data otomatis</h2>
          {currency !== "USD" ? (
            <div className="banner warn" style={{ marginBottom: 12 }}>
              Mata uang jurnal kamu <strong>{currency}</strong>, sedangkan akun WeMasterTrade dalam
              USD. Simulasi menganggap P/L jurnal sudah dalam USD.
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
                  <th style={{ textAlign: "right" }}>Batas harian (3%)</th>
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
