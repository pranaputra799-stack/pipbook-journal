import { countTrades } from "@/lib/trades";
import { loadSettings } from "@/lib/db";
import { ImportForm } from "@/components/import-form";

export const dynamic = "force-dynamic";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const total = await countTrades();
  const { lastSync } = await loadSettings();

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
          <h2>Sync langsung dari MT5</h2>
          <p className="small muted">
            Untuk menarik riwayat sekaligus (beserta spesifikasi simbol), jalankan di laptop:
          </p>
          <p className="small">
            <code>npm run sync</code>
          </p>
          <p className="small muted">
            Sync membaca terminal MT5 yang sedang login di laptop, lalu menulis langsung ke database
            Supabase. Cukup <strong>sekali</strong>. Terakhir sync:{" "}
            <strong>{lastSync ? lastSync.replace("T", " ").slice(0, 16) : "belum pernah"}</strong>
          </p>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Setelah itu jurnal diisi lewat bot Telegram. Spesifikasi simbol ikut disimpan saat sync,
            supaya bot bisa hitung P/L tanpa MT5.
          </p>
        </div>
      </div>

      <ImportForm />
    </>
  );
}
