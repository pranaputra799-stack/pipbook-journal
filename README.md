# Pipbook

Jurnal trading MT5. Riwayat lama ditarik sekali dari MT5, trade baru diisi lewat bot Telegram,
lalu semua tampil di web: dashboard, kalender P/L ($ dan %), jurnal bergambar, review.

Versi online: **Next.js di Vercel + Postgres & Storage Supabase + bot Telegram webhook**.

## Isi

- Web: `/` dashboard, `/trades`, `/trades/[id]`, `/jurnal`, `/calendar`, `/import`, `/settings`, `/login`.
- Bot Telegram: `/api/telegram` (webhook, bukan polling). Foto chart → 8 pertanyaan → P/L dihitung → simpan.
- Sync MT5 sekali: `scripts/mt5_sync.py` (baca terminal MT5) + `scripts/sync-to-pg.mjs` (tulis ke Postgres).

## Environment (Vercel dan `.env.local`)

| Variabel | Keterangan |
| --- | --- |
| `DATABASE_URL` | Supabase → Connect → Session pooler (port 5432) |
| `SUPABASE_URL` | Supabase → Project Settings → API |
| `SUPABASE_SECRET_KEY` | Secret key (dulu `service_role`). Jangan pakai publishable key |
| `APP_PASSWORD` | Password untuk masuk ke web |
| `TELEGRAM_WEBHOOK_SECRET` | Rahasia bebas di URL webhook |
| `SYNC_SECRET` | Rahasia untuk endpoint sync MT5 (opsional; kalau kosong pakai `TELEGRAM_WEBHOOK_SECRET`) |

Salin `.env.example` menjadi `.env.local` untuk lokal.

## Deploy Vercel (sekali)

1. Vercel → **Add New → Project** → import repo GitHub `pipbook-journal`.
2. Isi 5 environment variable di atas (Production).
3. Deploy. Buka web-nya, masuk pakai `APP_PASSWORD`.
4. Pengaturan → isi token bot dari @BotFather dan **alamat web** (URL Vercel) → Simpan.
5. Tekan **Daftarkan webhook**.
6. Kirim `/start` ke bot. Chat pertama yang mengirim `/start` jadi pemilik bot.

Setelah ini Vercel yang menjalankan bot. Laptop tidak perlu menyala.

## Data awal dari MT5 (sekali)

Butuh laptop dengan terminal MT5 (misal WeMasterTrade), Python di `.venv`, dan `.env.local` berisi
`DATABASE_URL`.

```
npm run sync
```

Skrip membaca riwayat trade tertutup dari terminal MT5 yang sedang login, menyimpan trade beserta
spesifikasi simbol ke Postgres Supabase. Duplikat (ticket sama) diperbarui, bukan digandakan.

## Sync otomatis (laptop 24/7)

Laptop yang terus menyala dengan terminal MT5 terbuka dan sudah login bisa memantau trade otomatis:

```
npm run watch
```

### Pilih MT5 kalau ada lebih dari satu terminal

Kalau di laptop ada beberapa MT5 terbuka (mis. dua akun Exness + satu lagi), tentukan terminal yang
mau di-sync dengan `--terminal` (path ke `terminal64.exe`):

```
npm run watch -- --terminal "C:\Program Files\MetaTrader 5 EXNESS\terminal64.exe"
```

Cara tahu path-nya: klik kanan shortcut MT5 yang biasa dibuka → *Properties* → lihat *Target*.
Bisa juga isi `MT5_TERMINAL=...` di `.env.local` supaya tidak perlu ditulis tiap kali.
Tambahkan `--account 123456` (atau `MT5_ACCOUNT` di `.env.local`) untuk memastikan hanya akun itu
yang di-sync; kalau terminal yang terhubung berisi akun lain, sync dibatalkan. Saat startup,
watcher menampilkan terminal dan akun yang dipakai, jadi bisa dicek di log.

Yang terjadi tiap 15 detik:

1. `scripts/watch-mt5.mjs` membaca posisi **terbuka** dan trade **tutup** dari MT5.
2. Data dikirim ke `POST /api/mt5/sync` di web (Vercel), lalu disimpan ke database.
3. Posisi baru masuk jurnal sebagai trade terbuka dan bot Telegram mengirim **notif entry**.
4. Saat posisi tutup, baris yang sama diperbarui dengan harga tutup dan profit, lalu bot
   mengirim **gambar PnL**.

Syarat di `.env.local` laptop: `DATABASE_URL` (untuk membaca alamat web dari Pengaturan) dan
`TELEGRAM_WEBHOOK_SECRET` (atau `SYNC_SECRET`). Alamat web diambil dari Pengaturan web; bisa juga
diisi lewat env `APP_URL` di `.env.local`.

Agar jalan sendiri setelah laptop restart, buat tugas di **Windows Task Scheduler**: Trigger
*At log on*, Action *Start a program* → program `cmd.exe`, argument `/c cd /d C:\path\pipbook && npm run watch`.
Biarkan terminal MT5 tetap terbuka (boleh diminimize).

## Database

Skema: `db/schema.sql` (tabel `trades`, `settings`, `symbols`, `bot_sessions`).
Dari SQLite lama: `npm run migrate`.

## Uji lokal

```
npm run dev            # web di http://localhost:3000
node scripts/test-web.mjs   # login + buka semua halaman (butuh .env.local)
node scripts/mock-telegram.mjs   # server Telegram tiruan di :4010
TELEGRAM_API_BASE=http://localhost:4010 npm run dev
node scripts/test-bot.mjs    # uji alur bot sampai simpan trade + upload foto
```

Hapus setting `telegram_chat_id` di Pengaturan kalau ingin mengikat ulang chat bot.
