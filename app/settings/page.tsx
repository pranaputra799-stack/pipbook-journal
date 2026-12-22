import { registerWebhook, saveSettings } from "@/app/actions";
import { loadSettings, getSetting } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string }>;
}) {
  const sp = await searchParams;
  const st = await loadSettings();
  const token = await getSetting("telegram_token", "");
  const botChat = await getSetting("telegram_chat_id", "");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pengaturan</h1>
          <p className="sub">Dasar perhitungan ekuitas dan tampilan angka.</p>
        </div>
      </div>

      {sp.ok ? <div className="banner">{sp.ok}</div> : null}

      <form action={saveSettings} className="card" style={{ maxWidth: 520 }}>
        <div className="field">
          <label>Modal awal (balance awal)</label>
          <input name="initial_balance" type="number" step="any" defaultValue={st.initialBalance} />
        </div>
        <div className="field">
          <label>Mata uang</label>
          <select name="currency" defaultValue={st.currency}>
            <option value="USD">USD ($)</option>
            <option value="IDR">IDR</option>
            <option value="EUR">EUR</option>
            <option value="USC">USC (cent)</option>
          </select>
        </div>
        <div className="field">
          <label>Label akun</label>
          <input
            name="account_label"
            defaultValue={st.accountLabel}
            placeholder="WeMasterTrade 123456"
          />
        </div>
        <h2 style={{ marginTop: 18 }}>Bot Telegram</h2>
        <div className="field">
          <label>Token bot (dari @BotFather)</label>
          <input
            name="telegram_token"
            type="password"
            defaultValue={token}
            placeholder="123456:ABC-DEF..."
          />
        </div>
        <div className="field">
          <label>Alamat web (untuk link dari bot)</label>
          <input
            name="app_url"
            defaultValue={st.appUrl}
            placeholder="https://pipbook-journal.vercel.app"
          />
        </div>
        <button className="primary" type="submit">
          Simpan
        </button>
      </form>

      <div className="card" style={{ maxWidth: 520, marginTop: 14 }}>
        <h2>Cara menyalakan bot</h2>
        <ol className="small muted" style={{ paddingLeft: 18, marginBottom: 10 }}>
          <li>
            Buka @BotFather, kirim <code>/newbot</code>, ikuti langkahnya.
          </li>
          <li>Salin token ke kolom di atas, lalu simpan.</li>
          <li>Tekan tombol <strong>Daftarkan webhook</strong> di bawah ini.</li>
          <li>
            Kirim <code>/start</code> ke bot. Chat kamu otomatis dikunci jadi satu-satunya pemilik.
          </li>
        </ol>
        <form action={registerWebhook} style={{ marginBottom: 12 }}>
          <button className="primary" type="submit">
            Daftarkan webhook
          </button>
        </form>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Status ikatan chat: <strong>{botChat || "belum terikat"}</strong>. Bot jalan di server,
          laptop tidak perlu menyala.
        </p>
      </div>

      <div className="card" style={{ maxWidth: 520, marginTop: 14 }}>
        <h2>Catatan versi</h2>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Versi online: satu pengguna, masuk pakai password, data di Postgres Supabase, foto di
          Supabase Storage. Riwayat lama dimasukkan sekali lewat sync MT5. Trade baru diisi lewat bot
          Telegram dan dihitung P/L-nya dari spesifikasi simbol yang disimpan saat sync.
        </p>
      </div>
    </>
  );
}
