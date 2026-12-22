# Pipbook (versi lokal)

Jurnal trading: riwayat lama dari MT5 (sync sekali), trade baru dari bot Telegram,
lalu statistik, kurva ekuitas, kalender P/L, dan review per trade di web.

## Pasang

```bash
npm install
python -m venv .venv
.venv/Scripts/python.exe -m pip install MetaTrader5
npm run dev      # http://localhost:3000
```

Data: `data/pipbook.db` (SQLite). Foto dari Telegram: `data/uploads/`.

## 1. Sync MT5 (sekali saja)

```bash
npm run sync                                   # default 1 tahun
.venv/Scripts/python.exe scripts/mt5_sync.py --days 90
```

Atau klik **Sync sekarang** di halaman Import MT5.

Yang dilakukan: ambil semua trade tertutup dari terminal MT5 yang sedang login, simpan
sebagai riwayat, simpan modal awal dari saldo akun, dan simpan **spesifikasi semua simbol**
(tick size, tick value, contract size). Spesifikasi itu yang dipakai bot untuk hitung P/L,
jadi bot tidak perlu akses MT5 lagi.

Syarat: terminal MT5 terbuka dan login. Kalau file `data/` dihapus, sync harus diulang.

## 2. Bot Telegram (jurnal harian)

1. Buka @BotFather di Telegram, kirim `/newbot`, salin token.
2. Buka web -> Pengaturan -> tempel token -> Simpan.
3. Jalankan `npm run bot`. Biarkan terminal terbuka.
4. Kirim `/start` ke bot. Chat kamu otomatis dikunci jadi satu-satunya pengguna bot.

Alur: kirim foto chart -> bot tanya 8 hal (simbol, arah, status, harga entry, harga exit,
lot, setup, emosi) + plan dan catatan -> bot hitung P/L -> tombol **Simpan**.

- Foto dikecilkan otomatis lalu disimpan sebagai WebP (lebar maks 1280 px, kualitas 78).
  Ukuran turun 40-70%, angka chart tetap terbaca. File asli tetap ada di chat Telegram.
- P/L dihitung dari selisih harga x lot x nilai per tick simbol. Kalau simbol tidak ada di
  tabel `symbols`, bot pakai contract size dan menandai hasilnya "perkiraan".
- Posisi yang masih terbuka disimpan dengan P/L 0. Isi exit nanti di web.
- Waktu entry dicatat dari jam kirim foto.
- Jawaban tengah jalan disimpan di database, jadi laptop mati sebentar tidak menghapus sesi.
- Perintah: `/batal` untuk membatalkan.
- Foto dan catatan tampil di halaman **Jurnal**.

## 3. Import file (cadangan)

Ekspor dari MT5: Toolbox -> History -> klik kanan -> **Report** (HTML) atau **Export** (CSV).
Unggah di halaman Import MT5. Duplikat (ticket sama) dilewati.

```bash
npx tsx scripts/check-parse.ts      # cek parser
```

## Supaya web bisa dibuka dari HP

- **Sementara, gratis**: Cloudflare Tunnel. Jalankan `next start` lalu
  `cloudflared tunnel --url http://localhost:3000`. Dapat link https. Laptop harus nyala.
- **24/7**: sewa VPS atau pakai mesin gratis (misalnya Oracle Cloud Always Free).
  Pasang Node.js, jalankan `npm run start` dan `npm run bot` dengan pm2.

## Belum ada

- Login / multi pengguna.
- Upload foto langsung dari web (sekarang foto datang dari bot).
