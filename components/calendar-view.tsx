"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { num, signed } from "@/lib/format";

const DOW = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

export type CalendarTrade = {
  id: number;
  symbol: string;
  direction: "buy" | "sell";
  volume: number;
  close_time: string;
  net: number;
  setup: string | null;
};

function pctLabel(value: number) {
  return `${value > 0 ? "+" : ""}${value.toFixed(2).replace(".", ",")}%`;
}

function dayTitle(key: string) {
  const d = new Date(`${key}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return key;
  return d.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function CalendarView({
  year,
  month, // 1-12
  daily,
  pctByDay,
  tradesByDay,
  mode,
  currency,
}: {
  year: number;
  month: number;
  daily: Record<string, number>;
  pctByDay: Record<string, number>;
  tradesByDay: Record<string, CalendarTrade[]>;
  mode: "money" | "pct";
  currency: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [selected]);

  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Monday-first offset
  const offset = (first.getUTCDay() + 6) % 7;
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  let monthTotal = 0;
  let green = 0;
  let red = 0;
  for (const [day, value] of Object.entries(daily)) {
    if (!day.startsWith(prefix)) continue;
    monthTotal += value;
    if (value > 0) green++;
    else if (value < 0) red++;
  }

  const selectedTrades = selected ? (tradesByDay[selected] ?? []) : [];
  const selectedNet = selected ? (daily[selected] ?? 0) : 0;
  const selectedPct = selected ? (pctByDay[selected] ?? 0) : 0;

  return (
    <>
      <div className="card">
        <div className="card-title-row">
          <h2>
            {new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("id-ID", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          </h2>
          <div className="small muted cal-head-total">
            Total bulan ini:{" "}
            <strong className={monthTotal > 0 ? "pos" : monthTotal < 0 ? "neg" : "muted"}>
              {signed(monthTotal, currency)}
            </strong>{" "}
            · {green} hari profit · {red} hari loss
          </div>
        </div>

        <div className="cal-grid" style={{ marginBottom: 6 }}>
          {DOW.map((d) => (
            <div key={d} className="cal-dow">
              {d}
            </div>
          ))}
        </div>
        <div className="cal-grid">
          {cells.map((day, i) => {
            if (day === null) return <div key={`b${i}`} className="cal-cell blank" />;
            const key = `${prefix}-${String(day).padStart(2, "0")}`;
            const value = daily[key];
            const pctValue = pctByDay[key] ?? 0;
            const cls = value === undefined ? "" : value > 0 ? "win" : value < 0 ? "loss" : "";
            const shown =
              mode === "pct"
                ? pctLabel(pctValue)
                : signed(value ?? 0, currency);
            return (
              <button
                key={key}
                type="button"
                className={`cal-cell clickable ${cls}`}
                onClick={() => setSelected(key)}
                title={
                  value === undefined
                    ? "Tidak ada trade"
                    : `${signed(value, currency)} (${pctLabel(pctValue)})`
                }
              >
                <span className="day">{day}</span>
                {value !== undefined ? (
                  <span className={`pnl ${value > 0 ? "pos" : value < 0 ? "neg" : "muted"}`}>
                    {shown}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="small muted cal-hint">Klik tanggal untuk melihat detail trade hari itu.</p>
      </div>

      {selected ? (
        <div
          className="modal-backdrop"
          role="presentation"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 14,
            background: "rgba(3,6,12,0.7)",
            backdropFilter: "blur(4px)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Trade ${selected}`}
            style={{
              width: "min(600px, 100%)",
              maxHeight: "86vh",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              borderRadius: 18,
              border: "1px solid #22304a",
              background: "#101724",
              color: "#e6edf6",
              boxShadow: "0 28px 70px rgba(0,0,0,0.6)",
            }}
          >
            <div className="modal-head">
              <div>
                <span className="modal-eyebrow">Detail harian</span>
                <h2>{dayTitle(selected)}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => setSelected(null)}
                aria-label="Tutup"
              >
                ✕
              </button>
            </div>

            <div className="modal-stats">
              <div className="modal-stat">
                <span>Trade</span>
                <strong>{selectedTrades.length}</strong>
              </div>
              <div className="modal-stat">
                <span>Net P/L</span>
                <strong className={selectedNet > 0 ? "pos" : selectedNet < 0 ? "neg" : "muted"}>
                  {signed(selectedNet, currency)}
                  <em>({pctLabel(selectedPct)})</em>
                </strong>
              </div>
              <div className="modal-stat">
                <span>Win / Loss</span>
                <strong>
                  {selectedTrades.filter((t) => t.net > 0).length} /{" "}
                  {selectedTrades.filter((t) => t.net < 0).length}
                </strong>
              </div>
            </div>

            {selectedTrades.length === 0 ? (
              <div className="empty modal-empty">Tidak ada trade yang ditutup pada tanggal ini.</div>
            ) : (
              <div className="modal-list">
                {selectedTrades.map((t) => (
                  <Link
                    key={t.id}
                    href={`/trades/${t.id}`}
                    className={`modal-trade ${t.direction}`}
                  >
                    <div className="modal-trade-main">
                      <div className="modal-trade-top">
                        <strong>{t.symbol}</strong>
                        <span className={`tag ${t.direction}`}>{t.direction.toUpperCase()}</span>
                      </div>
                      <div className="modal-trade-meta">
                        <span>{t.close_time.slice(11, 16)}</span>
                        <span>{num(t.volume)} lot</span>
                        {t.setup ? <span>{t.setup}</span> : null}
                      </div>
                    </div>
                    <div className="modal-trade-side">
                      <span
                        className={`modal-trade-pnl ${t.net > 0 ? "pos" : t.net < 0 ? "neg" : "muted"}`}
                      >
                        {signed(t.net, currency)}
                      </span>
                      <span className="modal-trade-arrow" aria-hidden="true">
                        ›
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            <div className="modal-foot">
              <Link className="modal-all" href="/trades" onClick={() => setSelected(null)}>
                Lihat semua trade →
              </Link>
              <button className="btn btn-primary" type="button" onClick={() => setSelected(null)}>
                Tutup
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
