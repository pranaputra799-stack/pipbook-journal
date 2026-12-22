import Link from "next/link";
import { deleteTrade } from "@/app/actions";
import { loadSettings } from "@/lib/db";
import { symbolDigits, telegramTrades } from "@/lib/trades";
import { dateTime, signed, toneClass } from "@/lib/format";
import SharePnlButton from "@/components/share-pnl";
import { netPnl } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function JournalPage() {
  const [trades, digitsMap, { currency, lastSync, accountLabel }] = await Promise.all([
    telegramTrades(120),
    symbolDigits(),
    loadSettings(),
  ]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Jurnal</h1>
          <p className="sub">
            Catatan dari bot Telegram. Kirim foto chart ke bot, jawab pertanyaannya, lalu trade
            muncul di sini.
          </p>
        </div>
        <Link className="btn" href="/import">
          Panduan bot
        </Link>
      </div>

      {trades.length === 0 ? (
        <div className="card">
          <h2>Belum ada catatan</h2>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Riwayat lama: {lastSync ? `sudah di-sync ${dateTime(lastSync)}` : "belum di-sync"}.
            Trade baru: kirim foto chart ke bot Telegram.
          </p>
        </div>
      ) : (
        <div className="journal-grid">
          {trades.map((t) => {
            const v = netPnl(t);
            return (
              <div key={t.id} className="card journal-card">
                {t.screenshot ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img className="journal-photo" src={t.screenshot} alt={`Chart ${t.symbol}`} />
                ) : (
                  <div className="journal-photo empty">tanpa foto</div>
                )}
                <div className="journal-body">
                  <div className="journal-head">
                    <div className="journal-title">
                      <strong>
                        <Link href={`/trades/${t.id}`}>{t.symbol}</Link>
                      </strong>
                      <span className={`tag ${t.direction}`}>{t.direction.toUpperCase()}</span>
                    </div>
                    <span className={toneClass(v)} style={{ fontWeight: 700, fontSize: 15 }}>
                      {signed(v, currency)}
                    </span>
                  </div>
                  <div className="journal-meta">
                    <span>{dateTime(t.close_time)}</span>
                    <span>·</span>
                    <span>{t.volume} lot</span>
                  </div>
                  {t.emotion || t.setup || t.plan_followed !== null ? (
                    <div className="chips">
                      {t.emotion ? <span className="chip">Emosi: {t.emotion}</span> : null}
                      {t.setup ? <span className="chip">{t.setup}</span> : null}
                      {t.plan_followed === 1 ? <span className="chip">Sesuai plan</span> : null}
                      {t.plan_followed === 0 ? <span className="chip warn">Keluar plan</span> : null}
                    </div>
                  ) : null}
                  {t.notes ? <p className="small journal-notes">{t.notes}</p> : null}
                  <div className="journal-foot">
                    <form action={deleteTrade} className="journal-del">
                      <input type="hidden" name="id" value={t.id} />
                      <button className="danger small-btn" type="submit">
                        Hapus
                      </button>
                    </form>
                    <SharePnlButton
                      trade={t}
                      currency={currency}
                      digits={digitsMap[t.symbol] ?? 2}
                      account={accountLabel}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
