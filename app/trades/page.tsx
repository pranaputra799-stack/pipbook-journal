import Link from "next/link";
import { addTrade } from "@/app/actions";
import { loadSettings } from "@/lib/db";
import { accounts, listTrades, overview, symbolDigits, symbols } from "@/lib/trades";
import { dateTime, num, pct, price, signed, toneClass } from "@/lib/format";
import { netPnl } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TradesPage({
  searchParams,
}: {
  searchParams: Promise<{ symbol?: string; account?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const { currency } = await loadSettings();
  const trades = await listTrades({ symbol: sp.symbol, account: sp.account });
  const digits = await symbolDigits();
  const accountOptions = await accounts();
  const symbolOptions = await symbols();
  const s = overview(trades);
  const now = new Date();
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Trade</h1>
          <p className="sub">
            {trades.length} trade · net {signed(s.net, currency)} · win rate {pct(s.winRate)}
          </p>
        </div>
        <form className="row" method="get">
          <input
            name="symbol"
            placeholder="Filter simbol"
            defaultValue={sp.symbol ?? ""}
            style={{ width: 150 }}
          />
          <select name="account" defaultValue={sp.account ?? ""} style={{ width: 160 }}>
            <option value="">Semua akun</option>
            {accountOptions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button type="submit">Filter</button>
        </form>
      </div>

      {sp.ok ? <div className="banner">{sp.ok}</div> : null}
      {sp.err ? <div className="banner warn">{sp.err}</div> : null}

      <details className="card" id="tambah" style={{ marginBottom: 14 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>+ Catat trade manual</summary>
        <form action={addTrade} style={{ marginTop: 14 }}>
          <div className="form-grid">
            <div className="field">
              <label>Simbol</label>
              <input name="symbol" placeholder="XAUUSD" required list="symbol-list" />
              <datalist id="symbol-list">
                {symbolOptions.map((sym) => (
                  <option key={sym} value={sym} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label>Arah</label>
              <select name="direction" defaultValue="buy">
                <option value="buy">Buy</option>
                <option value="sell">Sell</option>
              </select>
            </div>
            <div className="field">
              <label>Lot</label>
              <input name="volume" type="number" step="0.01" defaultValue="0.01" />
            </div>
            <div className="field">
              <label>Harga buka</label>
              <input name="open_price" type="number" step="any" />
            </div>
            <div className="field">
              <label>Harga tutup</label>
              <input name="close_price" type="number" step="any" />
            </div>
            <div className="field">
              <label>SL</label>
              <input name="sl" type="number" step="any" />
            </div>
            <div className="field">
              <label>TP</label>
              <input name="tp" type="number" step="any" />
            </div>
            <div className="field">
              <label>Waktu buka</label>
              <input name="open_time" type="datetime-local" />
            </div>
            <div className="field">
              <label>Waktu tutup</label>
              <input name="close_time" type="datetime-local" defaultValue={localNow} />
            </div>
            <div className="field">
              <label>Profit (gross)</label>
              <input name="profit" type="number" step="any" defaultValue="0" />
            </div>
            <div className="field">
              <label>Komisi</label>
              <input name="commission" type="number" step="any" defaultValue="0" />
            </div>
            <div className="field">
              <label>Swap</label>
              <input name="swap" type="number" step="any" defaultValue="0" />
            </div>
            <div className="field">
              <label>Setup</label>
              <input name="setup" placeholder="Breakout H1" />
            </div>
            <div className="field">
              <label>Sesi</label>
              <select name="session" defaultValue="">
                <option value="">—</option>
                <option>Asia</option>
                <option>London</option>
                <option>Overlap</option>
                <option>New York</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>Catatan</label>
            <textarea name="notes" rows={2} placeholder="Alasan entry, kondisi market, dll." />
          </div>
          <button className="primary" type="submit">
            Simpan trade
          </button>
        </form>
      </details>

      <div className="card">
        {trades.length === 0 ? (
          <div className="empty">
            Tidak ada trade. <Link href="/import">Import dari MT5</Link> atau catat manual di atas.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tutup</th>
                  <th>Simbol</th>
                  <th>Arah</th>
                  <th style={{ textAlign: "right" }}>Lot</th>
                  <th style={{ textAlign: "right" }}>Buka</th>
                  <th style={{ textAlign: "right" }}>Tutup</th>
                  <th className="hide-sm">Setup</th>
                  <th className="hide-sm">Review</th>
                  <th style={{ textAlign: "right" }}>Net P/L</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t) => {
                  const v = netPnl(t);
                  return (
                    <tr key={t.id}>
                      <td className="muted">{dateTime(t.close_time)}</td>
                      <td>
                        <Link href={`/trades/${t.id}`}>{t.symbol}</Link>
                      </td>
                      <td>
                        <span className={`tag ${t.direction}`}>{t.direction.toUpperCase()}</span>
                      </td>
                      <td style={{ textAlign: "right" }}>{num(t.volume)}</td>
                      <td style={{ textAlign: "right" }} className="muted">
                        {price(t.open_price, digits[t.symbol] ?? 2)}
                      </td>
                      <td style={{ textAlign: "right" }} className="muted">
                        {price(t.close_price, digits[t.symbol] ?? 2)}
                      </td>
                      <td className="muted hide-sm">{t.setup ?? "—"}</td>
                      <td className="hide-sm">
                        {t.rating ? (
                          <span className="small">{t.rating}/5</span>
                        ) : (
                          <span className="tag">belum</span>
                        )}
                      </td>
                      <td className={toneClass(v)} style={{ textAlign: "right", fontWeight: 600 }}>
                        {signed(v, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
