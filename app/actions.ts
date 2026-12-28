"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getSetting, query, setSetting } from "@/lib/db";
import { insertTrade, getTrade } from "@/lib/trades";
import { calcProfit } from "@/lib/pnl";
import { deleteAllCharts } from "@/lib/storage";
import { parseMt5History } from "@/lib/mt5";

function str(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function numOr(fd: FormData, key: string, fallback = 0) {
  const v = Number(str(fd, key).replace(",", "."));
  return Number.isFinite(v) ? v : fallback;
}

function numOrNull(fd: FormData, key: string) {
  const raw = str(fd, key);
  if (!raw) return null;
  const v = Number(raw.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

export async function addTrade(fd: FormData) {
  const symbol = str(fd, "symbol").toUpperCase();
  const closeDate = str(fd, "close_time") || new Date().toISOString().slice(0, 16);
  if (!symbol) redirect("/trades?err=Simbol%20wajib%20diisi");

  await insertTrade({
    symbol,
    direction: str(fd, "direction") === "sell" ? "sell" : "buy",
    volume: numOr(fd, "volume"),
    open_price: numOrNull(fd, "open_price"),
    close_price: numOrNull(fd, "close_price"),
    sl: numOrNull(fd, "sl"),
    tp: numOrNull(fd, "tp"),
    open_time: str(fd, "open_time") || null,
    close_time: closeDate,
    commission: numOr(fd, "commission"),
    swap: numOr(fd, "swap"),
    profit: numOr(fd, "profit"),
    setup: str(fd, "setup") || null,
    session: str(fd, "session") || null,
    notes: str(fd, "notes") || null,
    source: "manual",
  });

  revalidateTag("trades");
  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
  redirect("/trades?ok=Trade%20tersimpan");
}

export async function saveTradeEdit(fd: FormData) {
  const id = Number(str(fd, "id"));
  if (!id) redirect("/trades");
  const symbol = str(fd, "symbol").slice(0, 20);
  if (!symbol) redirect(`/trades/${id}?err=Simbol%20wajib%20diisi`);
  const direction = str(fd, "direction") === "sell" ? "sell" : "buy";
  const volume = numOr(fd, "volume", 0);
  const open_price = numOrNull(fd, "open_price");
  const close_price = numOrNull(fd, "close_price");
  let profit = numOr(fd, "profit", 0);
  let warn = "";

  // Profit selalu dihitung otomatis kalau harga & lot lengkap dan spesifikasi simbol ada.
  if (close_price === null) {
    // Posisi masih terbuka: belum ada realized P/L.
    profit = 0;
  } else if (open_price !== null && volume > 0) {
    const calc = await calcProfit(symbol, direction, volume, open_price, close_price);
    if (calc.note === "tidak diketahui") {
      warn = `Spesifikasi simbol ${symbol} tidak ditemukan di data MT5, jadi profit tidak bisa dihitung otomatis. Silakan isi kolom Profit (gross) manual lalu Simpan lagi.`;
    } else {
      profit = calc.profit;
    }
  }

  const closeTime = str(fd, "close_time") || new Date().toISOString().slice(0, 16);
  await query(
    `update trades set symbol = $1, direction = $2, volume = $3, open_price = $4,
       close_price = $5, sl = $6, tp = $7, open_time = $8, close_time = $9,
       profit = $10, commission = $11, swap = $12
     where id = $13`,
    [
      symbol,
      direction,
      volume,
      open_price,
      close_price,
      numOrNull(fd, "sl"),
      numOrNull(fd, "tp"),
      str(fd, "open_time") || null,
      closeTime,
      profit,
      numOr(fd, "commission", 0),
      numOr(fd, "swap", 0),
      id,
    ],
  );
  revalidateTag("trades");
  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath(`/trades/${id}`);
  revalidatePath("/calendar");
  revalidatePath("/jurnal");
  const okMsg =
    close_price !== null && !warn
      ? "Data trade diperbarui · Profit dihitung otomatis"
      : "Data trade diperbarui";
  redirect(`/trades/${id}?ok=${encodeURIComponent(okMsg)}${warn ? `&warn=${encodeURIComponent(warn)}` : ""}`);
}

export async function saveReview(fd: FormData) {
  const id = Number(str(fd, "id"));
  const trade = await getTrade(id);
  if (!trade) redirect("/trades");
  await query(
    `update trades set setup = $1, session = $2, emotion = $3, rating = $4,
      plan_followed = $5, mistakes = $6, notes = $7, screenshot = $8 where id = $9`,
    [
      str(fd, "setup") || null,
      str(fd, "session") || null,
      str(fd, "emotion") || null,
      numOrNull(fd, "rating"),
      str(fd, "plan_followed") === "yes" ? 1 : str(fd, "plan_followed") === "no" ? 0 : null,
      str(fd, "mistakes") || null,
      str(fd, "notes") || null,
      str(fd, "screenshot") || null,
      id,
    ],
  );
  revalidateTag("trades");
  revalidatePath(`/trades/${id}`);
  revalidatePath("/");
  redirect(`/trades/${id}?ok=Review%20disimpan`);
}

export async function deleteTrade(fd: FormData) {
  const id = Number(str(fd, "id"));
  await query("delete from trades where id = $1", [id]);
  revalidateTag("trades");
  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
  revalidatePath("/jurnal");
  redirect("/trades?ok=Trade%20dihapus");
}

export async function importMt5(fd: FormData) {
  const text = str(fd, "payload");
  const account = str(fd, "account") || null;
  if (!text) redirect("/import?err=Tidak%20ada%20isi%20file");

  const result = parseMt5History(text);
  if (result.error) redirect(`/import?err=${encodeURIComponent(result.error)}`);
  if (!result.trades.length) {
    redirect(
      `/import?err=${encodeURIComponent("Tidak ada trade yang bisa dibaca. Pastikan file berisi riwayat trade tertutup.")}`,
    );
  }

  const rows = await query<{ ticket: string }>(
    "select ticket from trades where ticket is not null",
  );
  const existing = new Set(rows.map((r) => r.ticket));

  let added = 0;
  let duplicate = 0;
  for (const t of result.trades) {
    if (t.ticket && existing.has(t.ticket)) {
      duplicate++;
      continue;
    }
    await insertTrade({ ...t, account: t.account ?? account });
    if (t.ticket) existing.add(t.ticket);
    added++;
  }

  revalidateTag("trades");
  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
  const msg = `Import selesai: ${added} trade ditambah, ${duplicate} duplikat dilewati, ${result.skipped} baris bukan trade.`;
  redirect(`/import?ok=${encodeURIComponent(msg)}`);
}

export async function deleteAllData(fd: FormData) {
  const confirm = str(fd, "confirm");
  if (confirm.toUpperCase() !== "HAPUS") {
    redirect("/settings?err=" + encodeURIComponent('Konfirmasi salah. Ketik HAPUS untuk menghapus semua data.'));
  }

  await query("truncate table trades, bot_sessions restart identity");
  await deleteAllCharts();

  revalidateTag("trades");
  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/jurnal");
  revalidatePath("/calendar");
  revalidatePath("/import");
  revalidatePath("/settings");
  redirect("/settings?ok=" + encodeURIComponent("Semua data trade, jurnal, sesi bot, dan foto chart sudah dihapus."));
}

export async function saveSettings(fd: FormData) {
  await setSetting("initial_balance", String(numOr(fd, "initial_balance", 0)));
  await setSetting("currency", str(fd, "currency") || "USD");
  await setSetting("account_label", str(fd, "account_label"));
  await setSetting("telegram_token", str(fd, "telegram_token"));
  await setSetting("app_url", str(fd, "app_url"));
  revalidateTag("settings");
  revalidatePath("/");
  revalidatePath("/settings");
  redirect("/settings?ok=Pengaturan%20disimpan");
}

export async function registerWebhook() {
  const token = await getSetting("telegram_token", "");
  const appUrl = (await getSetting("app_url", "") || process.env.APP_URL || "").replace(/\/$/, "");
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (!token) redirect("/settings?ok=" + encodeURIComponent("Isi token bot dulu"));
  if (!appUrl) redirect("/settings?ok=" + encodeURIComponent("Isi alamat web dulu"));

  const target = `${appUrl}/api/telegram${secret ? `?secret=${encodeURIComponent(secret)}` : ""}`;
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: target, allowed_updates: ["message", "callback_query"] }),
  });
  const json = (await res.json()) as { ok?: boolean; description?: string };
  // Daftarkan menu perintah supaya muncul saat menekan tombol "/" di Telegram.
  try {
    await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        commands: [
          { command: "start", description: "Mulai & panduan" },
          { command: "hari", description: "Rekap hari ini" },
          { command: "minggu", description: "Rekap 7 hari terakhir" },
          { command: "bulan", description: "Rekap bulan ini" },
          { command: "terakhir", description: "Lihat & edit trade terakhir" },
          { command: "pnl", description: "Gambar PnL trade terakhir" },
          { command: "edit", description: "Ubah trade tersimpan" },
          { command: "hapus", description: "Hapus trade terakhir" },
          { command: "setting", description: "Pengaturan bot" },
          { command: "batal", description: "Batalkan jurnal berjalan" },
        ],
      }),
    });
  } catch {
    // menu perintah opsional; webhook tetap terdaftar walau ini gagal
  }
  revalidatePath("/settings");
  const msg = json.ok
    ? "Webhook terdaftar. Coba kirim /start ke bot."
    : `Telegram menolak: ${json.description ?? "tidak diketahui"}`;
  redirect("/settings?ok=" + encodeURIComponent(msg));
}

export async function currentSettings() {
  return {
    initialBalance: Number(await getSetting("initial_balance", "0")) || 0,
    currency: (await getSetting("currency", "USD")) || "USD",
    accountLabel: await getSetting("account_label", ""),
  };
}
