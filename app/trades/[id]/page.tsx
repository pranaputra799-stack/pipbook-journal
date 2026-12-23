import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteTrade, saveReview, saveTradeEdit } from "@/app/actions";
import { loadSettings } from "@/lib/db";
import { getTrade, sessionOf, symbolDigits } from "@/lib/trades";
import { dateTime, money, num, price as fmtPrice, signed, toneClass } from "@/lib/format";
import { EMOTIONS, netPnl } from "@/lib/types";
import SharePnlButton from "@/components/share-pnl";

export const dynamic = "force-dynamic";

export default async function TradeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; warn?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const trade = await getTrade(Number(id));
  if (!trade) notFound();

  const [{ currency, accountLabel }, digitsMap] = await Promise.all([
    loadSettings(),
    symbolDigits(),
  ]);
  const digits = digitsMap[trade.symbol] ?? 2;
  const v = netPnl(trade);
  const priceDiff =
    trade.open_price !== null && trade.close_price !== null
      ? trade.direction === "buy"
        ? trade.close_price - trade.open_price
        : trade.open_price - trade.close_price
      : null;
  const isOpenPosition = trade.close_price === null || trade.close_price === undefined;
  const toInputTime = (v: string | null) => (v ? v.slice(0, 16) : "");

  return (
    <>
      <div className="page-head">
        <div>
          <p className="sub">
            <Link href="/trades">← Semua trade</Link>
          </p>
          <h1>
            {trade.symbol} <span className={`tag ${trade.direction}`}>{trade.direction.toUpperCase()}</span>
          </h1>
          <p className="sub">
            {dateTime(trade.close_time)} · {num(trade.volume)} lot ·{" "}
            {trade.source === "sync"
              ? "dari sync MT5"
              : trade.source === "import"
                ? "dari import MT5"
                : trade.source === "telegram"
                  ? "dari bot Telegram"
                  : "manual"}
          </p>
        </div>
        <div className="row">
          <span className={`pnl-chip ${toneClass(v)}`}>{signed(v, currency)}</span>
          <SharePnlButton
            trade={trade}
            currency={currency}
            digits={digits}
            account={accountLabel}
          />
          <a className="btn" href="#edit">
            Edit
          </a>
          <form action={deleteTrade}>
            <input type="hidden" name="id" value={trade.id} />
            <button className="danger" type="submit">
              Hapus
            </button>
          </form>
        </div>
      </div>

      {sp.ok ? <div className="banner">{sp.ok}</div> : null}
      {sp.warn ? <div className="banner warn">{sp.warn}</div> : null}
      {sp.err ? <div className="banner warn">{sp.err}</div> : null}
      {isOpenPosition ? (
        <div className="banner warn">
          Posisi ini masih tercatat <strong>terbuka</strong> (belum ada harga tutup & P/L 0). Kalau
          posisi sudah ditutup, isi harga tutup, waktu tutup, dan profit lewat form Edit data trade
          di bawah.
        </div>
      ) : null}

      <details className="card" id="edit" open>
        <summary>Edit data trade</summary>
        <form action={saveTradeEdit}>
          <input type="hidden" name="id" value={trade.id} />
          <div className="form-grid">
            <div className="field">
              <label>Simbol</label>
              <input name="symbol" defaultValue={trade.symbol} required />
            </div>
            <div className="field">
              <label>Arah</label>
              <select name="direction" defaultValue={trade.direction}>
                <option value="buy">Buy</option>
                <option value="sell">Sell</option>
              </select>
            </div>
            <div className="field">
              <label>Lot</label>
              <input name="volume" type="number" step="0.01" defaultValue={trade.volume} />
            </div>
            <div className="field">
              <label>Harga buka</label>
              <input
                name="open_price"
                type="number"
                step="any"
                defaultValue={trade.open_price ?? ""}
              />
            </div>
            <div className="field">
              <label>Harga tutup</label>
              <input
                name="close_price"
                type="number"
                step="any"
                defaultValue={trade.close_price ?? ""}
                placeholder="Kosongkan jika masih terbuka"
              />
            </div>
            <div className="field">
              <label>SL</label>
              <input name="sl" type="number" step="any" defaultValue={trade.sl ?? ""} />
            </div>
            <div className="field">
              <label>TP</label>
              <input name="tp" type="number" step="any" defaultValue={trade.tp ?? ""} />
            </div>
            <div className="field">
              <label>Waktu buka</label>
              <input
                name="open_time"
                type="datetime-local"
                defaultValue={toInputTime(trade.open_time)}
              />
            </div>
            <div className="field">
              <label>Waktu tutup</label>
              <input
                name="close_time"
                type="datetime-local"
                defaultValue={toInputTime(trade.close_time)}
              />
            </div>
            <div className="field">
              <label>Profit (gross)</label>
              <input name="profit" type="number" step="any" defaultValue={trade.profit} />
            </div>
            <div className="field">
              <label>Komisi</label>
              <input name="commission" type="number" step="any" defaultValue={trade.commission} />
            </div>
            <div className="field">
              <label>Swap</label>
              <input name="swap" type="number" step="any" defaultValue={trade.swap} />
            </div>
          </div>
          <p className="small muted" style={{ margin: "0 0 14px" }}>
            Profit dihitung <strong>otomatis</strong> dari harga buka, harga tutup, dan lot memakai
            spesifikasi simbol MT5. Kalau spesifikasi simbol tidak ditemukan, isi kolom Profit
            (gross) manual. Kosongkan Harga tutup kalau posisi masih terbuka.
          </p>
          <button className="primary" type="submit">
            Simpan perubahan
          </button>
        </form>
      </details>

      <div className="grid cols-2">
        <div className="card">
          <h2>Detail eksekusi</h2>
          <table>
            <tbody>
              <Row label="Harga buka" value={fmtPrice(trade.open_price, digits)} />
              <Row label="Harga tutup" value={fmtPrice(trade.close_price, digits)} />
              <Row
                label="Selisih harga"
                value={priceDiff === null ? "—" : fmtPrice(priceDiff, digits)}
              />
              <Row label="SL" value={fmtPrice(trade.sl, digits)} />
              <Row label="TP" value={fmtPrice(trade.tp, digits)} />
              <Row label="Profit (gross)" value={money(trade.profit, currency)} />
              <Row label="Komisi" value={money(trade.commission, currency)} />
              <Row label="Swap" value={money(trade.swap, currency)} />
              <Row label="Waktu buka" value={dateTime(trade.open_time)} />
              <Row label="Waktu tutup" value={dateTime(trade.close_time)} />
              <Row label="Durasi" value={duration(trade.open_time, trade.close_time)} />
              <Row label="Sesi (dari jam)" value={sessionOf(trade.open_time)} />
              <Row label="Emosi" value={trade.emotion ?? "—"} />
              <Row label="Akun" value={trade.account ?? "—"} />
              <Row label="Ticket" value={trade.ticket ?? "—"} />
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Review</h2>
          <form action={saveReview}>
            <input type="hidden" name="id" value={trade.id} />
            <div className="form-grid">
              <div className="field">
                <label>Setup</label>
                <input name="setup" defaultValue={trade.setup ?? ""} placeholder="Breakout H1" />
              </div>
              <div className="field">
                <label>Sesi</label>
                <select name="session" defaultValue={trade.session ?? ""}>
                  <option value="">—</option>
                  <option>Asia</option>
                  <option>London</option>
                  <option>Overlap</option>
                  <option>New York</option>
                </select>
              </div>
              <div className="field">
                <label>Emosi saat entry</label>
                <select name="emotion" defaultValue={trade.emotion ?? ""}>
                  <option value="">—</option>
                  {EMOTIONS.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Rating eksekusi (1-5)</label>
                <select name="rating" defaultValue={trade.rating ?? ""}>
                  <option value="">—</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Ikut trading plan?</label>
                <select
                  name="plan_followed"
                  defaultValue={trade.plan_followed === 1 ? "yes" : trade.plan_followed === 0 ? "no" : ""}
                >
                  <option value="">—</option>
                  <option value="yes">Ya</option>
                  <option value="no">Tidak</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>Kesalahan</label>
              <input
                name="mistakes"
                defaultValue={trade.mistakes ?? ""}
                placeholder="Entry terlalu cepat, lot kebesaran, dll."
              />
            </div>
            <div className="field">
              <label>Catatan / pelajaran</label>
              <textarea name="notes" rows={4} defaultValue={trade.notes ?? ""} />
            </div>
            <div className="field">
              <label>Link screenshot</label>
              <input name="screenshot" defaultValue={trade.screenshot ?? ""} placeholder="https://..." />
            </div>
            <button className="primary" type="submit">
              Simpan review
            </button>
          </form>
        </div>
      </div>

      {trade.screenshot ? (
        <div className="card">
          <h2>Screenshot</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={trade.screenshot} alt="Screenshot trade" style={{ maxWidth: "100%", borderRadius: 10 }} />
        </div>
      ) : null}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <tr>
      <td className="muted" style={{ paddingLeft: 0 }}>
        {label}
      </td>
      <td style={{ textAlign: "right" }}>{value}</td>
    </tr>
  );
}

function duration(open: string | null, close: string) {
  if (!open) return "—";
  const ms = new Date(close).getTime() - new Date(open).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} menit`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam ${mins % 60} menit`;
  return `${Math.floor(hours / 24)} hari ${hours % 24} jam`;
}
