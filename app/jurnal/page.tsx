import Link from "next/link";
import { deleteTrade } from "@/app/actions";
import { getSetting } from "@/lib/db";
import { telegramTrades } from "@/lib/trades";
import { dateTime, signed, toneClass } from "@/lib/format";
import { netPnl } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function JournalPage() {
  const trades = telegramTrades(120);
  const currency = getSetting("currency", "USD");
  const lastSync = getSetting("last_sync", "");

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
                  <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
                    <strong>
                      <Link href={`/trades/${t.id}`}>{t.symbol}</Link>{" "}
                      <span className={`tag ${t.direction}`}>{t.direction.toUpperCase()}</span>
                    </strong>
                    <span className={toneClass(v)} style={{ fontWeight: 700 }}>
                      {signed(v, currency)}
                    </span>
                  </div>
                  <div className="small muted">
                    {dateTime(t.close_time)} · {t.volume} lot
                  </div>
                  <div className="chips">
                    {t.emotion ? <span className="chip">Emosi: {t.emotion}</span> : null}
                    {t.setup ? <span className="chip">{t.setup}</span> : null}
                    {t.plan_followed === 1 ? <span className="chip">Sesuai plan</span> : null}
                    {t.plan_followed === 0 ? <span className="chip warn">Keluar plan</span> : null}
                  </div>
                  {t.notes ? <p className="small" style={{ marginBottom: 0 }}>{t.notes}</p> : null}
                  <form action={deleteTrade} className="journal-del">
                    <input type="hidden" name="id" value={t.id} />
                    <button className="danger small-btn" type="submit">
                      Hapus
                    </button>
                  </form>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
