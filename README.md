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
