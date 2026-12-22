import { countTrades } from "@/lib/trades";
import { getSetting } from "@/lib/db";
import { syncNow } from "@/app/actions";
import { ImportForm } from "@/components/import-form";

export const dynamic = "force-dynamic";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const total = countTrades();
  const lastSync = getSetting("last_sync", "");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Import riwayat MT5</h1>
          <p className="sub">
            {total} trade sudah ada di jurnal. Duplikat (ticket sama) dilewati otomatis.
          </p>
        </div>
      </div>

      {sp.ok ? <div className="banner">{sp.ok}</div> : null}
      {sp.err ? <div className="banner warn">{sp.err}</div> : null}

      <div className="grid cols-2" style={{ marginBottom: 14 }}>
        <div className="card">
          <h2>Cara ekspor dari MT5</h2>
          <ol className="small muted" style={{ paddingLeft: 18, margin: 0, lineHeight: 1.9 }}>
            <li>Buka MT5 → tab <strong>Toolbox</strong> → klik kanan → <strong>History</strong>.</li>
            <li>Atur rentang tanggal, lalu klik kanan di daftar → <strong>Report</strong> (HTML) atau <strong>Export</strong> (CSV/Excel).</li>
            <li>Unggah file hasil ekspor di halaman ini.</li>
          </ol>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Parser membaca kolom Ticket, Waktu, Tipe, Lot/Size, Simbol/Item, Harga, Komisi, Swap, dan
            Profit. Baris deposit/withdraw dilewati.
          </p>
        </div>
        <div className="card">
          <h2>AutoSync dari terminal MT5</h2>
          <p className="small muted">
            Sync membaca riwayat dari terminal MT5 yang sedang login di PC ini (akun yang aktif di
            terminal). Tanpa EA, tanpa investor password, tanpa export file.
          </p>
          <p className="small muted">
            Terakhir sync: <strong>{lastSync ? lastSync.replace("T", " ").slice(0, 16) : "belum pernah"}</strong>
          </p>
          <form action={syncNow}>
            <button className="primary" type="submit">
              Sync sekarang
            </button>
          </form>
          <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
            Sync cukup <strong>sekali</strong> untuk menarik riwayat lama. Setelah itu jurnal diisi
            lewat bot Telegram (<code>npm run bot</code>), tanpa akses MT5 lagi. Spesifikasi simbol
            ikut disimpan saat sync, supaya bot bisa hitung P/L.
          </p>
        </div>
      </div>

      <ImportForm />
    </>
  );
}
