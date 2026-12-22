import { saveSettings } from "@/app/actions";
import { getSetting } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string }>;
}) {
  const sp = await searchParams;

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
          <input
            name="initial_balance"
            type="number"
            step="any"
            defaultValue={getSetting("initial_balance", "0")}
          />
        </div>
        <div className="field">
          <label>Mata uang</label>
          <select name="currency" defaultValue={getSetting("currency", "USD")}>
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
            defaultValue={getSetting("account_label", "")}
            placeholder="Akun real / demo"
          />
        </div>
        <h2 style={{ marginTop: 18 }}>Bot Telegram</h2>
        <div className="field">
          <label>Token bot (dari @BotFather)</label>
          <input
            name="telegram_token"
            type="password"
            defaultValue={getSetting("telegram_token", "")}
            placeholder="123456:ABC-DEF..."
          />
        </div>
        <div className="field">
          <label>Alamat web (untuk link dari bot)</label>
          <input
            name="app_url"
            defaultValue={getSetting("app_url", "http://localhost:3000")}
            placeholder="http://localhost:3000"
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
            Buka @BotFather di Telegram, kirim <code>/newbot</code>, ikuti langkahnya.
          </li>
          <li>Salin token ke kolom di atas, lalu simpan.</li>
          <li>
            Jalankan <code>npm run bot</code> di terminal. Biarkan terminal terbuka.
          </li>
          <li>
            Kirim <code>/start</code> ke bot. Chat kamu otomatis dikunci jadi satu-satunya pemilik.
          </li>
        </ol>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Status ikatan chat:{" "}
          <strong>{getSetting("telegram_chat_id", "") || "belum terikat"}</strong>. Kosongkan token
          kalau ingin mematikan bot sepenuhnya. Bot hanya jalan saat komputer menyala.
        </p>
      </div>

      <div className="card" style={{ maxWidth: 520, marginTop: 14 }}>
        <h2>Catatan versi</h2>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Versi lokal: satu pengguna, tanpa login, data di SQLite. Sync MT5 dipakai sekali untuk
          riwayat lama. Trade baru diisi lewat bot Telegram dan dihitung P/L-nya dari spesifikasi
          simbol yang disimpan saat sync.
        </p>
      </div>
    </>
  );
}
