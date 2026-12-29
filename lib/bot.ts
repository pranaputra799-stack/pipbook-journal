import sharp from "sharp";
import { revalidatePath, revalidateTag } from "next/cache";
import { getSetting, loadSettings, query, queryOne, setSetting } from "./db";
import {
  deleteTrade,
  getTrade,
  insertTrade,
  symbolDigits,
  topSymbols,
  updateBotTrade,
} from "./trades";
import { calcProfit } from "./pnl";
import { money, price, signed } from "./format";
import { EMOTIONS, netPnl, type Trade } from "./types";
import { renderPnlCard } from "./pnl-card";
import { uploadChart } from "./storage";

const SETUPS = [
  "Breakout",
  "Pullback",
  "Support/Resistance",
  "Trend follow",
  "Range",
  "News",
  "Scalping",
];

const MAX_WIDTH = 1280;
const WEBP_QUALITY = 78;

/** Amankan teks bebas pengguna sebelum dikirim dengan parse_mode HTML. */
function esc(text: string | null | undefined) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Tanggal YYYY-MM-DD di WIB untuk hari ini (offset hari opsional). */
function wibDay(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

// ------------------------------------------------------------------ setup

async function getCustomSetups(): Promise<string[]> {
  try {
    const raw = await getSetting("custom_setups", "");
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

/** Semua setup: bawaan + tambahan dari pengguna, tanpa duplikat. */
async function allSetups(): Promise<string[]> {
  const custom = await getCustomSetups();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...SETUPS, ...custom]) {
    const key = s.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(s.trim());
  }
  return out;
}

/** Simpan setup baru supaya muncul di pilihan berikutnya. */
async function addCustomSetup(rawName: string) {
  const name = rawName.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return "";
  const custom = await getCustomSetups();
  const exists = [...SETUPS, ...custom].some((s) => s.toLowerCase() === name.toLowerCase());
  if (!exists) {
    custom.push(name);
    await setSetting("custom_setups", JSON.stringify(custom));
    revalidateTag("settings");
  }
  return name;
}

// Bisa diarahkan ke server tiruan saat uji lokal.
const API_BASE = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/$/, "");

type Data = {
  photo?: string;
  caption?: string;
  symbol?: string;
  direction?: "buy" | "sell";
  is_open?: boolean;
  open_price?: number;
  close_price?: number;
  sl?: number;
  tp?: number;
  volume?: number;
  setup?: string;
  emotion?: string;
  plan_followed?: number;
  notes?: string;
  profit?: number;
  profit_note?: string;
  edit_id?: number;
  recalc?: boolean;
};

type Keyboard = { inline_keyboard: { text: string; callback_data: string }[][] };

function kb(rows: [string, string][] | [string, string][][]): Keyboard {
  const norm = rows.map((r) => (Array.isArray(r[0]) ? r : [r])) as [string, string][][];
  return {
    inline_keyboard: norm.map((row) => row.map(([text, data]) => ({ text, callback_data: data }))),
  };
}

async function token() {
  return (await getSetting("telegram_token", "")) || process.env.TELEGRAM_BOT_TOKEN || "";
}

async function api(method: string, params: Record<string, unknown> = {}) {
  const t = await token();
  if (!t) throw new Error("token bot kosong");
  const res = await fetch(`${API_BASE}/bot${t}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params),
  });
  const json = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
  if (!json.ok) throw new Error(`${method}: ${json.description ?? "gagal"}`);
  return json.result;
}

async function send(chatId: string | number, text: string, keyboard?: Keyboard) {
  try {
    await api("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      ...(keyboard ? { reply_markup: keyboard } : {}),
    });
  } catch (e) {
    console.error("sendMessage gagal:", (e as Error).message);
  }
}

/** Kirim gambar PnL ke chat Telegram. Melempar error kalau gagal. */
async function sendPhoto(chatId: string | number, image: Buffer, caption: string) {
  const t = await token();
  if (!t) throw new Error("token bot kosong");
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  form.append("parse_mode", "HTML");
  form.append("photo", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "pnl.jpg");
  const res = await fetch(`${API_BASE}/bot${t}/sendPhoto`, { method: "POST", body: form });
  const json = (await res.json()) as { ok: boolean; description?: string };
  if (!json.ok) throw new Error(`sendPhoto: ${json.description ?? "gagal"}`);
}

/** Konfirmasi trade tersimpan. Kalau trade sudah tutup, kirim gambar PnL. */
async function notifySaved(chatId: string, id: number, isEdit: boolean, withPhoto: boolean) {
  const base = (await getSetting("app_url", "")) || process.env.APP_URL || "";
  const text = isEdit
    ? `✅ Perubahan trade #${id} tersimpan.${base ? `\n${base}/trades/${id}` : ""}`
    : `✅ Tersimpan sebagai trade #${id}.${base ? `\n${base}/trades/${id}` : ""}`;

  if (withPhoto) {
    try {
      const trade = await queryOne<Trade>("select * from trades where id = $1", [id]);
      if (trade && trade.close_price !== null && trade.close_price !== undefined) {
        const { currency, accountLabel } = await loadSettings();
        const digits = (await symbolDigits())[trade.symbol] ?? 2;
        const image = await renderPnlCard(trade, currency, digits, accountLabel);
        const caption = `${text}\nNET P/L: <b>${signed(netPnl(trade), currency)}</b>`;
        await sendPhoto(chatId, image, caption);
        return;
      }
    } catch (e) {
      console.error("gagal kirim gambar PnL:", (e as Error).message);
    }
  }
  await send(chatId, text);
}

/** Notif Telegram saat sync MT5 menemukan posisi entry baru. */
export async function notifySyncEntry(trade: Trade) {
  const chatId = await getSetting("telegram_chat_id", "");
  if (!chatId) return;
  const base = (await getSetting("app_url", "")) || process.env.APP_URL || "";
  const digits = (await symbolDigits())[trade.symbol] ?? 2;
  const lines = [
    `🔔 <b>Entry baru</b> · #${trade.id}`,
    `<b>${esc(trade.symbol)} ${trade.direction.toUpperCase()}</b> · ${trade.volume} lot`,
    `Entry: <b>${price(trade.open_price, digits)}</b>`,
    `SL: ${price(trade.sl, digits)} · TP: ${price(trade.tp, digits)}`,
  ];
  if (base) lines.push(`${base}/trades/${trade.id}`);
  await send(chatId, lines.join("\n"));
}

/** Notif Telegram saat sync MT5 melihat posisi tutup: kirim gambar PnL. */
export async function notifySyncClosed(trade: Trade) {
  const chatId = await getSetting("telegram_chat_id", "");
  if (!chatId) return;
  const base = (await getSetting("app_url", "")) || process.env.APP_URL || "";
  const { currency, accountLabel } = await loadSettings();
  const digits = (await symbolDigits())[trade.symbol] ?? 2;
  const lines = [
    `✅ <b>Trade selesai</b> · #${trade.id}`,
    `<b>${esc(trade.symbol)} ${trade.direction.toUpperCase()}</b> · ${trade.volume} lot`,
    `NET P/L: <b>${signed(netPnl(trade), currency)}</b>`,
  ];
  if (base) lines.push(`${base}/trades/${trade.id}`);
  const caption = lines.join("\n");
  try {
    const image = await renderPnlCard(trade, currency, digits, accountLabel);
    await sendPhoto(chatId, image, caption);
  } catch (e) {
    console.error("gagal kirim gambar PnL sync:", (e as Error).message);
    await send(chatId, caption);
  }
}

/** Kirim gambar PnL untuk satu trade. */
async function sendPnlImage(chatId: string, trade: Trade) {
  const { currency, accountLabel } = await loadSettings();
  const digits = (await symbolDigits())[trade.symbol] ?? 2;
  const image = await renderPnlCard(trade, currency, digits, accountLabel);
  const base = (await getSetting("app_url", "")) || process.env.APP_URL || "";
  const dir = trade.direction.toUpperCase();
  const lines = [
    `<b>PnL #${trade.id} · ${esc(trade.symbol)} ${dir}</b>`,
    `NET P/L: <b>${signed(netPnl(trade), currency)}</b>`,
  ];
  if (base) lines.push(`${base}/trades/${trade.id}`);
  await sendPhoto(chatId, image, lines.join("\n"));
}

/** Kirim gambar PnL untuk trade dengan id tertentu. */
async function sendPnlById(chatId: string, id: number) {
  const trade = await queryOne<Trade>("select * from trades where id = $1", [id]);
  if (!trade) {
    await send(chatId, `Trade #${id} tidak ditemukan.`);
    return;
  }
  if (trade.close_price === null || trade.close_price === undefined) {
    await send(chatId, `Trade #${trade.id} masih terbuka. Gambar PnL hanya untuk trade yang sudah tutup.`);
    return;
  }
  try {
    await sendPnlImage(chatId, trade);
  } catch (e) {
    console.error("gagal kirim gambar PnL:", (e as Error).message);
    await send(chatId, "Gagal membuat gambar PnL. Coba lagi sebentar.");
  }
}

/** Label tanggal WIB, contoh "28 Des 2026". */
function dayLabel(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

/** /pnl tanpa argumen: pilih tanggal yang punya trade tertutup. */
async function showPnlDays(chatId: string) {
  const rows = await query<{ day: string; n: number }>(
    `select to_char(close_time::timestamp, 'YYYY-MM-DD') as day, count(*)::int as n
     from trades where close_price is not null
     group by 1 order by 1 desc limit 12`,
  );
  if (!rows.length) {
    await send(chatId, "Belum ada trade tertutup untuk dibuatkan gambar PnL.");
    return;
  }
  const buttons: [string, string][] = rows.map((r) => [
    `${dayLabel(r.day)} · ${r.n} trade`,
    `pnlday:${r.day}`,
  ]);
  await send(
    chatId,
    "<b>Gambar PnL</b>\nPilih tanggal:",
    kb(chunkPairs(buttons)),
  );
}

/** Callback tanggal: pilih trade pada tanggal itu. */
async function showPnlDayTrades(chatId: string, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const rows = await query<Trade>(
    `select * from trades
     where close_price is not null
       and close_time::timestamp::date = $1::date
     order by close_time desc, id desc limit 20`,
    [day],
  );
  if (!rows.length) {
    await send(chatId, `Tidak ada trade tertutup pada ${dayLabel(day)}.`);
    return;
  }
  const currency = await getSetting("currency", "USD");
  const buttons: [string, string][] = rows.map((t) => [
    `#${t.id} ${t.symbol} ${t.direction.toUpperCase()} · ${signed(netPnl(t), currency)}`,
    `pnltrade:${t.id}`,
  ]);
  buttons.push(["Kembali ke pilih tanggal", "pnlday:__back__"]);
  await send(
    chatId,
    `<b>Gambar PnL · ${dayLabel(day)}</b>\nPilih trade:`,
    kb(buttons),
  );
}

/** /pnl atau /pnl <id>: pilih tanggal → pilih trade → gambar PnL dikirim. */
async function showPnl(chatId: string, idArg?: string) {
  if (!idArg) {
    await showPnlDays(chatId);
    return;
  }
  const id = Number(idArg);
  if (!Number.isInteger(id) || id <= 0) {
    await send(chatId, "Format: <code>/pnl</code>, atau <code>/pnl 123</code> untuk trade tertentu.");
    return;
  }
  await sendPnlById(chatId, id);
}

// ------------------------------------------------------------------ sesi

async function loadSession(chatId: string) {
  const row = await queryOne<{ state: string; data: string }>(
    "select state, data from bot_sessions where chat_id = $1",
    [chatId],
  );
  if (!row) return null;
  return { state: row.state, data: JSON.parse(row.data || "{}") as Data };
}

async function saveSession(chatId: string, state: string, data: Data) {
  await query(
    `insert into bot_sessions (chat_id, state, data, updated_at) values ($1,$2,$3,$4)
     on conflict (chat_id) do update set state = excluded.state, data = excluded.data,
     updated_at = excluded.updated_at`,
    [chatId, state, JSON.stringify(data), new Date().toISOString()],
  );
}

async function dropSession(chatId: string) {
  await query("delete from bot_sessions where chat_id = $1", [chatId]);
}

// ------------------------------------------------------------------ foto

async function downloadPhoto(fileId: string, chatId: string, messageId: number) {
  const info = (await api("getFile", { file_id: fileId })) as { file_path: string };
  const t = await token();
  const res = await fetch(`${API_BASE}/file/bot${t}/${info.file_path}`);
  const raw = Buffer.from(await res.arrayBuffer());

  let body = raw;
  try {
    const out = await sharp(raw)
      .rotate()
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    if (out.length < raw.length) body = out;
  } catch (e) {
    console.error("gagal kecilkan foto:", (e as Error).message);
  }

  const name = `tg_${chatId}_${messageId}.webp`;
  return uploadChart(body, name);
}

// ------------------------------------------------------------------ P/L (lihat lib/pnl.ts)

// ------------------------------------------------------------------ wizard

async function askSymbol(chatId: string) {
  const syms = await topSymbols(9);
  const rows = syms.map((s) => [s, `symbol:${s}`] as [string, string]);
  rows.push(["Lainnya (ketik)", "symbol:__other__"]);
  await send(chatId, "<b>1/8</b> Simbol apa?", kb(rows));
}

async function askDirection(chatId: string) {
  await send(chatId, "<b>2/8</b> Arah posisi?", kb([["BUY", "dir:buy"], ["SELL", "dir:sell"]]));
}

async function askStatus(chatId: string) {
  await send(
    chatId,
    "<b>3/8</b> Posisi sekarang?",
    kb([["Sudah tutup", "status:closed"], ["Masih terbuka", "status:open"]]),
  );
}

function totalSteps(data: Data) {
  return data.is_open ? 9 : 10;
}

async function askEntry(chatId: string, data: Data) {
  await send(
    chatId,
    `<b>4/${totalSteps(data)}</b> Harga entry? Ketik angka, contoh <code>2640.50</code>`,
  );
}

async function askSl(chatId: string, data: Data) {
  await send(
    chatId,
    `<b>5/${totalSteps(data)}</b> Harga SL (stop loss)? Ketik angka, contoh <code>2635.00</code>`,
    kb([["Lewati", "sl:__skip__"]]),
  );
}

async function askTp(chatId: string, data: Data) {
  await send(
    chatId,
    `<b>6/${totalSteps(data)}</b> Harga TP (take profit)? Ketik angka, contoh <code>2660.00</code>`,
    kb([["Lewati", "tp:__skip__"]]),
  );
}

async function askExit(chatId: string, data: Data) {
  await send(
    chatId,
    `<b>7/${totalSteps(data)}</b> Harga keluar (exit)? Ketik angka, contoh <code>2650.10</code>`,
  );
}

async function askLot(chatId: string, data: Data) {
  const num = data.is_open ? 7 : 8;
  await send(
    chatId,
    `<b>${num}/${totalSteps(data)}</b> Lot? Ketik angka, contoh <code>0.01</code>`,
  );
}

async function askSetup(chatId: string, data: Data) {
  const num = data.is_open ? 8 : 9;
  const setups = await allSetups();
  const rows: [string, string][] = setups.map((s) => [s, `setup:${s}`]);
  rows.push(["+ Tambah setup baru", "setup:__new__"]);
  await send(
    chatId,
    `<b>${num}/${totalSteps(data)}</b> Alasan entry / setup?`,
    kb(chunkPairs(rows)),
  );
}

async function askEmotion(chatId: string, data: Data) {
  const num = data.is_open ? 9 : 10;
  const rows = EMOTIONS.map((e) => [e, `emo:${e}`] as [string, string]);
  await send(
    chatId,
    `<b>${num}/${totalSteps(data)}</b> Perasaan saat entry?`,
    kb(chunkPairs(rows)),
  );
}

async function askPlan(chatId: string) {
  await send(
    chatId,
    "Ikut trading plan?",
    kb([["Ya, sesuai plan", "plan:yes"], ["Tidak, ikut feeling", "plan:no"]]),
  );
}

async function askNotes(chatId: string) {
  await send(
    chatId,
    "Catatan atau kesalahan? Ketik bebas, atau tekan tombol.",
    kb([["Lewati", "notes:__skip__"]]),
  );
}

async function showSummary(chatId: string, data: Data) {
  const currency = await getSetting("currency", "USD");
  const isEdit = Boolean(data.edit_id);
  const title = isEdit ? `<b>Edit jurnal #${data.edit_id}</b>` : "<b>Ringkasan jurnal</b>";
  const lines = [
    title,
    `Simbol: <b>${esc(data.symbol)}</b> ${(data.direction ?? "").toUpperCase()}`,
    `Entry: ${data.open_price}`,
    `SL: ${data.sl ?? "-"}`,
    `TP: ${data.tp ?? "-"}`,
  ];
  if (data.close_price !== undefined && data.close_price !== null) {
    const p = data.profit ?? 0;
    lines.push(`Exit: ${data.close_price}`);
    if (data.profit_note === "tidak diketahui") {
      lines.push(
        "P/L: <b>tidak diketahui</b> (spesifikasi simbol belum ada di data MT5 — isi manual lewat web)",
      );
    } else {
      lines.push(`P/L: <b>${money(p, currency)}</b> (${esc(data.profit_note) || "-"})`);
    }
  } else {
    lines.push("Exit: belum (posisi terbuka)");
    lines.push("P/L: dicatat 0, bisa diisi nanti lewat tombol Edit");
  }
  lines.push(
    `Lot: ${data.volume}`,
    `Setup: ${esc(data.setup) || "-"}`,
    `Emosi: ${esc(data.emotion) || "-"}`,
    `Ikut plan: ${data.plan_followed === 1 ? "Ya" : data.plan_followed === 0 ? "Tidak" : "-"}`,
    `Catatan: ${esc(data.notes) || "-"}`,
  );
  await send(
    chatId,
    lines.join("\n"),
    kb([[`Batal`, "final:cancel"], ["Edit", "edit:menu"], ["Simpan", "final:save"]]),
  );
}

async function showEditMenu(chatId: string, data: Data) {
  await saveSession(chatId, "edit_menu", data);
  await send(
    chatId,
    "<b>Edit bagian mana?</b>\nPilih salah satu, lalu ikuti pesannya.",
    kb([
      [["Simbol", "edit:symbol"], ["Arah", "edit:dir"], ["Status", "edit:status"]],
      [["Entry", "edit:entry"], ["Exit", "edit:exit"], ["Lot", "edit:lot"]],
      [["SL", "edit:sl"], ["TP", "edit:tp"], ["Setup", "edit:setup"]],
      [["Emosi", "edit:emotion"], ["Ikut plan", "edit:plan"], ["Catatan", "edit:notes"]],
      [["Kembali ke ringkasan", "edit:back"]],
    ]),
  );
}

function chunkPairs<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += 2) out.push(items.slice(i, i + 2));
  return out;
}

function toNumber(text: string) {
  const v = Number(text.replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(v) ? v : null;
}

async function finishAndSummarize(chatId: string, data: Data) {
  if (data.close_price !== undefined && data.close_price !== null) {
    // Saat mengedit trade lama, hanya hitung ulang P/L kalau harga/lot/arah diubah.
    if (!data.edit_id || data.recalc) {
      const { profit, note } = await calcProfit(
        data.symbol!,
        data.direction!,
        data.volume!,
        data.open_price!,
        data.close_price,
      );
      data.profit = profit;
      data.profit_note = note;
      data.recalc = false;
    }
  } else {
    data.profit = 0;
  }
  await saveSession(chatId, "confirm", data);
  await showSummary(chatId, data);
}

async function saveTrade(data: Data) {
  const now = new Date().toISOString().slice(0, 19);
  if (data.edit_id) {
    await updateBotTrade(data.edit_id, {
      symbol: data.symbol!,
      direction: data.direction!,
      volume: data.volume!,
      open_price: data.open_price!,
      close_price: data.close_price ?? null,
      sl: data.sl ?? null,
      tp: data.tp ?? null,
      profit: data.close_price != null ? (data.profit ?? 0) : 0,
      setup: data.setup ?? null,
      emotion: data.emotion ?? null,
      plan_followed: data.plan_followed ?? null,
      notes: data.notes ?? null,
    });
    return data.edit_id;
  }
  return insertTrade({
    symbol: data.symbol!,
    direction: data.direction!,
    volume: data.volume!,
    open_price: data.open_price!,
    close_price: data.close_price ?? null,
    sl: data.sl ?? null,
    tp: data.tp ?? null,
    open_time: now,
    close_time: now,
    profit: data.close_price != null ? (data.profit ?? 0) : 0,
    setup: data.setup ?? null,
    emotion: data.emotion ?? null,
    plan_followed: data.plan_followed ?? null,
    notes: data.notes || data.caption || null,
    screenshot: data.photo ?? null,
    source: "telegram",
  });
}

async function startEditTrade(chatId: string, id: number) {
  const trade = await getTrade(id);
  if (!trade) {
    await send(chatId, `Trade #${id} tidak ditemukan.`);
    return;
  }
  const isOpen = trade.close_price === null || trade.close_price === undefined;
  const data: Data = {
    edit_id: trade.id,
    symbol: trade.symbol,
    direction: trade.direction,
    is_open: isOpen,
    open_price: trade.open_price ?? 0,
    close_price: isOpen ? undefined : (trade.close_price ?? undefined),
    sl: trade.sl ?? undefined,
    tp: trade.tp ?? undefined,
    volume: trade.volume,
    setup: trade.setup ?? undefined,
    emotion: trade.emotion ?? undefined,
    plan_followed: trade.plan_followed ?? undefined,
    notes: trade.notes ?? undefined,
    profit: trade.profit,
    profit_note: isOpen ? undefined : "nilai tersimpan",
  };
  await saveSession(chatId, "confirm", data);
  await send(chatId, `Mengedit trade #${trade.id} (${esc(trade.symbol)}).`);
  await showSummary(chatId, data);
}

async function showRecentForEdit(chatId: string) {
  const rows = await query<{
    id: number;
    symbol: string;
    direction: string;
    close_price: number | null;
    profit: number;
    commission: number;
    swap: number;
    close_time: string;
  }>(
    `select id, symbol, direction, close_price, profit, commission, swap, close_time
     from trades order by close_time desc, id desc limit 8`,
  );
  if (!rows.length) {
    await send(chatId, "Belum ada trade yang tersimpan.");
    return;
  }
  const buttons = rows.map((t) => {
    const net = t.profit + t.commission + t.swap;
    const pnl = `${net >= 0 ? "+" : ""}${net.toFixed(2)}`;
    const status = t.close_price === null ? " (terbuka)" : "";
    return [
      `#${t.id} · ${esc(t.symbol)} · ${pnl}${status}`,
      `edittrade:${t.id}`,
    ] as [string, string];
  });
  await send(
    chatId,
    "<b>Edit trade tersimpan</b>\nPilih trade yang mau diedit (atau ketik <code>/edit ID</code>):",
    kb(buttons),
  );
}

async function onPhoto(chatId: string, msg: TgMessage) {
  if (await loadSession(chatId)) {
    await send(chatId, "Masih ada jurnal yang belum selesai. Selesaikan dulu, atau kirim /batal.");
    return;
  }
  const photos = [...(msg.photo ?? [])].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  const photo = photos.find((p) => (p.width ?? 0) <= 1280) ?? photos[photos.length - 1];
  if (!photo) return;
  let url: string;
  try {
    url = await downloadPhoto(photo.file_id, chatId, msg.message_id);
  } catch (e) {
    await send(chatId, "Gagal menyimpan foto. Coba kirim ulang.");
    console.error("foto gagal:", (e as Error).message);
    return;
  }
  const data: Data = { photo: url, caption: (msg.caption ?? "").trim() };
  await saveSession(chatId, "symbol", data);
  await send(chatId, "Foto tersimpan. Isi jurnalnya ya, sebentar saja.");
  await askSymbol(chatId);
}


// ------------------------------------------------------------------ rekap

type StatRow = {
  id: number;
  symbol: string;
  direction: "buy" | "sell";
  volume: number;
  profit: number;
  commission: number;
  swap: number;
  close_price: number | null;
  close_time: string;
};

function summariseRows(rows: StatRow[]) {
  let wins = 0;
  let losses = 0;
  let net = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let best: number | null = null;
  let worst: number | null = null;
  for (const r of rows) {
    const v = r.profit + r.commission + r.swap;
    net += v;
    if (v > 0) {
      wins += 1;
      grossWin += v;
    } else if (v < 0) {
      losses += 1;
      grossLoss += Math.abs(v);
    }
    best = best === null ? v : Math.max(best, v);
    worst = worst === null ? v : Math.min(worst, v);
  }
  const decided = wins + losses;
  return {
    count: rows.length,
    wins,
    losses,
    net,
    winRate: decided ? (wins / decided) * 100 : null,
    avgWin: wins ? grossWin / wins : null,
    avgLoss: losses ? grossLoss / losses : null,
    best,
    worst,
  };
}

async function tradesSince(day: string, untilDay: string = wibDay()) {
  return query<StatRow>(
    `select id, symbol, direction, volume, profit, commission, swap, close_price, close_time
     from trades
     where close_price is not null
       and close_time::timestamp::date between $1::date and $2::date
     order by close_time desc, id desc`,
    [day, untilDay],
  );
}

async function showRekap(chatId: string, period: "hari" | "minggu" | "bulan") {
  const currency = await getSetting("currency", "USD");
  const today = wibDay();
  const from =
    period === "hari" ? today : period === "minggu" ? wibDay(-6) : `${today.slice(0, 7)}-01`;
  const rows = await tradesSince(from, today);
  const s = summariseRows(rows);
  const label =
    period === "hari"
      ? `Hari ini (${today})`
      : period === "minggu"
        ? "7 hari terakhir"
        : `Bulan ${today.slice(0, 7)}`;

  const lines = [
    `<b>Rekap ${label}</b>`,
    `Trade tertutup: <b>${s.count}</b>${s.count ? ` (${s.wins}W / ${s.losses}L)` : ""}`,
    `Net P/L: <b>${money(s.net, currency)}</b>`,
  ];
  if (s.count > 0) {
    lines.push(
      `Win rate: <b>${s.winRate === null ? "-" : `${s.winRate.toFixed(0)}%`}</b>`,
      `Rata-rata menang: ${s.avgWin === null ? "-" : money(s.avgWin, currency)}`,
      `Rata-rata kalah: ${s.avgLoss === null ? "-" : money(-s.avgLoss, currency)}`,
      `Terbaik: ${s.best === null ? "-" : signed(s.best, currency)} · Terburuk: ${
        s.worst === null ? "-" : signed(s.worst, currency)
      }`,
    );
  }
  if (rows.length) {
    lines.push("");
    for (const r of rows.slice(0, 5)) {
      const v = r.profit + r.commission + r.swap;
      lines.push(
        `#${r.id} ${esc(r.symbol)} ${r.direction.toUpperCase()} ${r.volume} → <b>${signed(
          v,
          currency,
        )}</b>`,
      );
    }
    if (rows.length > 5) lines.push(`… dan ${rows.length - 5} trade lain`);
  }
  await send(chatId, lines.join("\n"));
}

async function askDeleteLast(chatId: string) {
  const row = await queryOne<StatRow>(
    `select id, symbol, direction, volume, profit, commission, swap, close_price, close_time
     from trades order by id desc limit 1`,
  );
  if (!row) {
    await send(chatId, "Belum ada trade yang tersimpan.");
    return;
  }
  const currency = await getSetting("currency", "USD");
  const v = row.profit + row.commission + row.swap;
  await send(
    chatId,
    `Hapus trade terakhir?\n<b>#${row.id} ${esc(row.symbol)} ${row.direction.toUpperCase()} ${row.volume}</b> · ${signed(
      v,
      currency,
    )}\n\nTindakan ini tidak bisa dibatalkan.`,
    kb([[["Ya, hapus", `hapusok:${row.id}`], ["Batal", "hapusno"]]]),
  );
}

// ------------------------------------------------------------------ /setting


async function showSettingsMenu(chatId: string) {
  await saveSession(chatId, "settings_menu", {});
  const s = await loadSettings();
  const token = await getSetting("telegram_token", "");
  const setups = await getCustomSetups();
  const lines = [
    "<b>Pengaturan Pipbook</b>",
    `Modal awal: <b>${s.initialBalance}</b>`,
    `Mata uang: <b>${s.currency}</b>`,
    `Label akun: <b>${esc(s.accountLabel) || "-"}</b>`,
    `Alamat web: <b>${s.appUrl || "-"}</b>`,
    `Token bot: <b>${token ? `tersimpan (••••${token.slice(-4)})` : "belum diisi"}</b>`,
    `Setup tambahan: ${setups.length ? setups.map(esc).join(", ") : "-"}`,
    "",
    "Pilih yang mau diubah:",
  ];
  await send(
    chatId,
    lines.join("\n"),
    kb([
      [["Modal awal", "setting:balance"], ["Mata uang", "setting:currency"]],
      [["Label akun", "setting:label"], ["Alamat web", "setting:url"]],
      [["Token bot", "setting:token"], ["Setup", "setting:setups"]],
      [["Tutup", "setting:close"]],
    ]),
  );
}

async function showSetupsMenu(chatId: string) {
  await saveSession(chatId, "settings_menu", {});
  const custom = await getCustomSetups();
  const rows: [string, string][] = custom.map((s, i) => [`🗑 ${esc(s)}`, `setting_delsetup:${i}`]);
  rows.push(["+ Tambah setup baru", "setting:addsetup"], ["Kembali", "setting:menu"]);
  const lines = [
    "<b>Setup tambahan</b>",
    custom.length
      ? "Tekan nama setup untuk menghapusnya dari pilihan."
      : "Belum ada setup tambahan.",
    "",
    `Setup bawaan: ${SETUPS.join(", ")}`,
  ];
  await send(chatId, lines.join("\n"), kb(rows));
}

async function refreshSettings() {
  revalidateTag("settings");
  revalidatePath("/");
  revalidatePath("/settings");
  revalidatePath("/calendar");
  revalidatePath("/trades");
}

async function handleSettingCallback(chatId: string, step: string, value: string) {
  if (step === "setting") {
    if (value === "menu") {
      await showSettingsMenu(chatId);
    } else if (value === "close") {
      await dropSession(chatId);
      await send(chatId, "Pengaturan ditutup.");
    } else if (value === "balance") {
      await saveSession(chatId, "setting_balance", {});
      await send(
        chatId,
        "Ketik modal awal baru (angka), contoh <code>10000</code>.",
        kb([["Kembali", "setting:menu"]]),
      );
    } else if (value === "currency") {
      await saveSession(chatId, "settings_menu", {});
      await send(
        chatId,
        "Pilih mata uang:",
        kb([
          ["USD ($)", "setting_currency:USD"],
          ["IDR", "setting_currency:IDR"],
          ["EUR", "setting_currency:EUR"],
          ["USC (cent)", "setting_currency:USC"],
          ["Kembali", "setting:menu"],
        ]),
      );
    } else if (value === "label") {
      await saveSession(chatId, "setting_label", {});
      await send(
        chatId,
        "Ketik label akun baru, atau <code>-</code> untuk mengosongkan.",
        kb([["Kembali", "setting:menu"]]),
      );
    } else if (value === "url") {
      await saveSession(chatId, "setting_url", {});
      await send(
        chatId,
        "Ketik alamat web Pipbook, contoh <code>https://pipbook-journal.vercel.app</code>.",
        kb([["Kembali", "setting:menu"]]),
      );
    } else if (value === "token") {
      await saveSession(chatId, "setting_token", {});
      await send(
        chatId,
        "Ketik token bot baru dari @BotFather.\nPesan ini akan tetap ada di riwayat chat, hati-hati.",
        kb([["Kembali", "setting:menu"]]),
      );
    } else if (value === "setups") {
      await showSetupsMenu(chatId);
    } else if (value === "addsetup") {
      await saveSession(chatId, "setting_setup_new", {});
      await send(
        chatId,
        "Ketik nama setup baru (maks 40 huruf).",
        kb([["Kembali", "setting:setups"]]),
      );
    }
    return;
  }

  if (step === "setting_currency") {
    const cur = ["USD", "EUR", "IDR", "USC"].includes(value) ? value : "USD";
    await setSetting("currency", cur);
    await refreshSettings();
    await send(chatId, `Mata uang disimpan: <b>${cur}</b>.`);
    await showSettingsMenu(chatId);
    return;
  }

  if (step === "setting_delsetup") {
    const idx = Number(value);
    const custom = await getCustomSetups();
    if (Number.isInteger(idx) && idx >= 0 && idx < custom.length) {
      const removed = custom.splice(idx, 1)[0];
      await setSetting("custom_setups", JSON.stringify(custom));
      revalidateTag("settings");
      await send(chatId, `Setup <b>${esc(removed)}</b> dihapus dari pilihan.`);
    }
    await showSetupsMenu(chatId);
  }
}

async function onText(chatId: string, rawText: string) {
  const text = rawText.trim();
  if (text === "/batal" || text === "/cancel") {
    await dropSession(chatId);
    await send(chatId, "Dibatalkan.");
    return;
  }
  if (text === "/start" || text === "/help") {
    await send(
      chatId,
      "<b>Jurnal trading Pipbook</b>\n\n" +
        "1. Kirim foto chart.\n" +
        "2. Jawab pertanyaan singkat dari bot.\n" +
        "3. Bot hitung P/L dan simpan ke web jurnal.\n\n" +
        "<b>Perintah</b>\n" +
        "/hari — rekap hari ini\n" +
        "/minggu — rekap 7 hari terakhir\n" +
        "/bulan — rekap bulan ini\n" +
        "/terakhir — lihat &amp; edit trade terakhir\n" +
        "/pnl — gambar PnL: pilih tanggal, lalu pilih trade (atau /pnl 123)\n" +
        "/hapus — hapus trade terakhir\n" +
        "/edit — ubah trade tersimpan\n" +
        "/setting — pengaturan bot\n" +
        "/batal — batalkan jurnal yang sedang diisi",
    );
    return;
  }

  if (text === "/hari") {
    await showRekap(chatId, "hari");
    return;
  }
  if (text === "/minggu") {
    await showRekap(chatId, "minggu");
    return;
  }
  if (text === "/bulan") {
    await showRekap(chatId, "bulan");
    return;
  }
  if (text === "/hapus") {
    await askDeleteLast(chatId);
    return;
  }
  if (text === "/terakhir") {
    await showRecentForEdit(chatId);
    return;
  }

  const pnlCmd = text.match(/^\/(pnl|gambar)(?:@\w+)?(?:\s+(\S+))?$/i);
  if (pnlCmd) {
    try {
      await showPnl(chatId, pnlCmd[2]);
    } catch (e) {
      console.error("pnl gagal:", (e as Error).message);
      await send(chatId, "Gagal memuat daftar trade. Coba lagi sebentar.");
    }
    return;
  }

  const editCmd = text.match(/^\/(edit|ubah)(?:\s+(\d+))?$/i);
  if (editCmd) {
    if (editCmd[2]) await startEditTrade(chatId, Number(editCmd[2]));
    else await showRecentForEdit(chatId);
    return;
  }

  const settingCmd = text.match(/^\/(setting|setelan|pengaturan)$/i);
  if (settingCmd) {
    await showSettingsMenu(chatId);
    return;
  }

  const session = await loadSession(chatId);
  if (!session) {
    await send(chatId, "Kirim foto chart dulu untuk mulai jurnal.");
    return;
  }
  const { state, data } = session;

  if (state === "symbol_other") {
    data.symbol = text.toUpperCase().slice(0, 20);
    await saveSession(chatId, "direction", data);
    await askDirection(chatId);
  } else if (state === "entry") {
    const value = toNumber(text);
    if (value === null) {
      await send(chatId, "Angka tidak terbaca. Contoh: <code>2640.50</code>");
      return;
    }
    data.open_price = value;
    await saveSession(chatId, "sl", data);
    await askSl(chatId, data);
  } else if (state === "sl") {
    if (text.toLowerCase() === "lewati" || text === "-") {
      delete data.sl;
    } else {
      const value = toNumber(text);
      if (value === null) {
        await send(chatId, "Angka tidak terbaca. Contoh: <code>2635.00</code>, atau tekan Lewati.");
        return;
      }
      data.sl = value;
    }
    await saveSession(chatId, "tp", data);
    await askTp(chatId, data);
  } else if (state === "tp") {
    if (text.toLowerCase() === "lewati" || text === "-") {
      delete data.tp;
    } else {
      const value = toNumber(text);
      if (value === null) {
        await send(chatId, "Angka tidak terbaca. Contoh: <code>2660.00</code>, atau tekan Lewati.");
        return;
      }
      data.tp = value;
    }
    if (data.is_open) {
      await saveSession(chatId, "lot", data);
      await askLot(chatId, data);
    } else {
      await saveSession(chatId, "exit", data);
      await askExit(chatId, data);
    }
  } else if (state === "exit") {
    const value = toNumber(text);
    if (value === null) {
      await send(chatId, "Angka tidak terbaca. Contoh: <code>2650.10</code>");
      return;
    }
    data.close_price = value;
    await saveSession(chatId, "lot", data);
    await askLot(chatId, data);
  } else if (state === "lot") {
    const value = toNumber(text);
    if (value === null || value <= 0) {
      await send(chatId, "Lot harus angka lebih dari 0. Contoh: <code>0.01</code>");
      return;
    }
    data.volume = value;
    await saveSession(chatId, "setup", data);
    await askSetup(chatId, data);
  } else if (state === "setting_balance") {
    const value = toNumber(text);
    if (value === null || value < 0) {
      await send(chatId, "Modal awal harus angka 0 atau lebih. Contoh: <code>10000</code>");
      return;
    }
    await setSetting("initial_balance", String(value));
    await refreshSettings();
    await send(chatId, `Modal awal disimpan: <b>${value}</b>.`);
    await showSettingsMenu(chatId);
  } else if (state === "setting_label") {
    const label = text === "-" ? "" : text.replace(/\s+/g, " ").slice(0, 60);
    await setSetting("account_label", label);
    await refreshSettings();
    await send(chatId, `Label akun disimpan: <b>${esc(label) || "(kosong)"}</b>.`);
    await showSettingsMenu(chatId);
  } else if (state === "setting_url") {
    const url = text === "-" ? "" : text.trim().replace(/\/+$/, "");
    if (url && !/^https?:\/\//i.test(url)) {
      await send(chatId, "Alamat web harus diawali <code>http://</code> atau <code>https://</code>.");
      return;
    }
    await setSetting("app_url", url);
    await refreshSettings();
    await send(chatId, `Alamat web disimpan: <b>${esc(url) || "(kosong)"}</b>.`);
    await showSettingsMenu(chatId);
  } else if (state === "setting_token") {
    const token = text.trim();
    if (!/^[0-9]+:[A-Za-z0-9_-]+$/.test(token)) {
      await send(chatId, "Format token bot tidak dikenali. Contoh: <code>123456:ABC-DEF...</code>");
      return;
    }
    await setSetting("telegram_token", token);
    await refreshSettings();
    await send(chatId, "Token bot disimpan.");
    await showSettingsMenu(chatId);
  } else if (state === "setting_setup_new") {
    const name = await addCustomSetup(text);
    if (!name) {
      await send(chatId, "Nama setup tidak boleh kosong. Ketik nama setup, maks 40 huruf.");
      return;
    }
    await send(chatId, `Setup <b>${esc(name)}</b> ditambahkan ke pilihan.`);
    await showSetupsMenu(chatId);
  } else if (state === "setup_new" || state === "setup_other") {
    const name = await addCustomSetup(text);
    if (!name) {
      await send(chatId, "Nama setup tidak boleh kosong. Ketik nama setup, maks 40 huruf.");
      return;
    }
    data.setup = name;
    await send(chatId, `Setup <b>${esc(name)}</b> ditambahkan ke pilihan.`);
    await saveSession(chatId, "emotion", data);
    await askEmotion(chatId, data);
  } else if (state === "notes") {
    data.notes = text.slice(0, 500);
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_symbol") {
    data.symbol = text.toUpperCase().slice(0, 20);
    data.recalc = true;
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_entry") {
    const value = toNumber(text);
    if (value === null) {
      await send(chatId, "Angka tidak terbaca. Contoh: <code>2640.50</code>");
      return;
    }
    data.open_price = value;
    data.recalc = true;
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_exit") {
    const value = toNumber(text);
    if (value === null) {
      await send(chatId, "Angka tidak terbaca. Contoh: <code>2650.10</code>");
      return;
    }
    data.close_price = value;
    data.is_open = false;
    data.recalc = true;
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_lot") {
    const value = toNumber(text);
    if (value === null || value <= 0) {
      await send(chatId, "Lot harus angka lebih dari 0. Contoh: <code>0.01</code>");
      return;
    }
    data.volume = value;
    data.recalc = true;
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_sl") {
    if (text.toLowerCase() === "kosong" || text === "-") {
      delete data.sl;
    } else {
      const value = toNumber(text);
      if (value === null) {
        await send(chatId, "Angka tidak terbaca. Contoh: <code>2635.00</code>, atau tekan Kosongkan.");
        return;
      }
      data.sl = value;
    }
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_tp") {
    if (text.toLowerCase() === "kosong" || text === "-") {
      delete data.tp;
    } else {
      const value = toNumber(text);
      if (value === null) {
        await send(chatId, "Angka tidak terbaca. Contoh: <code>2660.00</code>, atau tekan Kosongkan.");
        return;
      }
      data.tp = value;
    }
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_setup_other") {
    const name = await addCustomSetup(text);
    if (!name) {
      await send(chatId, "Nama setup tidak boleh kosong. Ketik nama setup, maks 40 huruf.");
      return;
    }
    data.setup = name;
    await send(chatId, `Setup <b>${esc(name)}</b> ditambahkan ke pilihan.`);
    await finishAndSummarize(chatId, data);
  } else if (state === "edit_notes") {
    data.notes = text.slice(0, 500);
    await finishAndSummarize(chatId, data);
  } else {
    await send(chatId, "Pakai tombol di atas ya, atau /batal untuk mulai ulang.");
  }
}

async function onCallback(
  chatId: string,
  cb: { id: string; data?: string },
) {
  try {
    await api("answerCallbackQuery", { callback_query_id: cb.id });
  } catch {
    // diabaikan
  }
  const raw = cb.data ?? "";
  const [step, ...rest] = raw.split(":");
  const value = rest.join(":");

  if (step === "edittrade") {
    const id = Number(value);
    if (Number.isFinite(id)) await startEditTrade(chatId, id);
    return;
  }

  if (step === "pnlday") {
    if (value === "__back__") await showPnlDays(chatId);
    else await showPnlDayTrades(chatId, value);
    return;
  }

  if (step === "pnltrade") {
    const id = Number(value);
    if (Number.isInteger(id) && id > 0) await sendPnlById(chatId, id);
    return;
  }

  if (step === "setting" || step === "setting_currency" || step === "setting_delsetup") {
    await handleSettingCallback(chatId, step, value);
    return;
  }

  if (step === "hapusok") {
    const id = Number(value);
    if (Number.isFinite(id)) {
      await deleteTrade(id);
      revalidatePath("/");
      revalidatePath("/trades");
      revalidatePath("/calendar");
      revalidatePath("/jurnal");
      await send(chatId, `🗑 Trade #${id} dihapus.`);
    }
    return;
  }
  if (step === "hapusno") {
    await send(chatId, "Dibatalkan. Tidak ada data yang dihapus.");
    return;
  }

  const session = await loadSession(chatId);
  if (!session) {
    await send(chatId, "Sesi sudah hilang. Kirim foto chart lagi, atau ketik /edit untuk mengubah trade tersimpan.");
    return;
  }
  const { state, data } = session;

  if (step === "final") {
    if (value === "save") {
      const isEdit = Boolean(data.edit_id);
      const id = await saveTrade(data);
      await dropSession(chatId);
      revalidatePath("/");
      revalidatePath("/trades");
      revalidatePath("/calendar");
      revalidatePath("/jurnal");
      revalidatePath(`/trades/${id}`);
      await notifySaved(
        chatId,
        id,
        isEdit,
        data.close_price != null && data.profit_note !== "tidak diketahui",
      );
    } else if (data.edit_id) {
      await dropSession(chatId);
      await send(chatId, "Edit dibatalkan. Data trade tidak berubah.");
    } else {
      await dropSession(chatId);
      await send(chatId, "Dibatalkan. Foto tidak disimpan.");
    }
    return;
  }

  if (step === "edit") {
    if (value === "menu") {
      await showEditMenu(chatId, data);
    } else if (value === "back") {
      await finishAndSummarize(chatId, data);
    } else if (value === "symbol") {
      await saveSession(chatId, "edit_symbol", data);
      await send(chatId, "Ketik simbol baru, contoh <code>XAUUSD</code>");
    } else if (value === "dir") {
      await saveSession(chatId, "edit_menu", data);
      await send(
        chatId,
        "Pilih arah baru:",
        kb([["BUY", "edit_dir:buy"], ["SELL", "edit_dir:sell"], ["Kembali", "edit:menu"]]),
      );
    } else if (value === "status") {
      await saveSession(chatId, "edit_menu", data);
      await send(
        chatId,
        "Status posisi sekarang:",
        kb([
          ["Sudah tutup", "edit_status:closed"],
          ["Masih terbuka", "edit_status:open"],
          ["Kembali", "edit:menu"],
        ]),
      );
    } else if (value === "entry") {
      await saveSession(chatId, "edit_entry", data);
      await send(chatId, "Ketik harga entry baru, contoh <code>2640.50</code>");
    } else if (value === "exit") {
      await saveSession(chatId, "edit_exit", data);
      await send(chatId, "Ketik harga keluar (exit) baru.");
    } else if (value === "lot") {
      await saveSession(chatId, "edit_lot", data);
      await send(chatId, "Ketik lot baru, contoh <code>0.01</code>");
    } else if (value === "sl") {
      await saveSession(chatId, "edit_sl", data);
      await send(
        chatId,
        "Ketik harga SL baru, contoh <code>2635.00</code>, atau kosongkan.",
        kb([["Kosongkan", "edit_sl:__clear__"], ["Kembali", "edit:menu"]]),
      );
    } else if (value === "tp") {
      await saveSession(chatId, "edit_tp", data);
      await send(
        chatId,
        "Ketik harga TP baru, contoh <code>2660.00</code>, atau kosongkan.",
        kb([["Kosongkan", "edit_tp:__clear__"], ["Kembali", "edit:menu"]]),
      );
    } else if (value === "setup") {
      await saveSession(chatId, "edit_menu", data);
      const setups = await allSetups();
      const rows: [string, string][] = setups.map((s) => [s, `edit_setup:${s}`]);
      rows.push(["+ Tambah setup baru", "edit_setup:__new__"], ["Kembali", "edit:menu"]);
      await send(chatId, "Pilih setup baru:", kb(chunkPairs(rows)));
    } else if (value === "emotion") {
      await saveSession(chatId, "edit_menu", data);
      const rows: [string, string][] = EMOTIONS.map((e) => [e, `edit_emo:${e}`]);
      rows.push(["Kembali", "edit:menu"]);
      await send(chatId, "Pilih emosi baru:", kb(chunkPairs(rows)));
    } else if (value === "plan") {
      await saveSession(chatId, "edit_menu", data);
      await send(
        chatId,
        "Ikut trading plan?",
        kb([
          ["Ya, sesuai plan", "edit_plan:yes"],
          ["Tidak, ikut feeling", "edit_plan:no"],
          ["Kembali", "edit:menu"],
        ]),
      );
    } else if (value === "notes") {
      await saveSession(chatId, "edit_notes", data);
      await send(
        chatId,
        "Ketik catatan baru, atau kosongkan.",
        kb([["Kosongkan", "edit_notes:__clear__"], ["Kembali", "edit:menu"]]),
      );
    }
    return;
  }

  if (step === "edit_dir") {
    data.direction = value === "buy" ? "buy" : "sell";
    data.recalc = true;
    await finishAndSummarize(chatId, data);
    return;
  }
  if (step === "edit_status") {
    if (value === "open") {
      data.is_open = true;
      delete data.close_price;
      delete data.profit_note;
      await finishAndSummarize(chatId, data);
    } else {
      await saveSession(chatId, "edit_exit", data);
      await send(chatId, "Ketik harga keluar (exit) untuk posisi yang sudah tutup.");
    }
    return;
  }
  if (step === "edit_sl") {
    if (value === "__clear__") {
      delete data.sl;
      await finishAndSummarize(chatId, data);
    }
    return;
  }
  if (step === "edit_tp") {
    if (value === "__clear__") {
      delete data.tp;
      await finishAndSummarize(chatId, data);
    }
    return;
  }
  if (step === "edit_setup") {
    if (value === "__new__" || value === "__other__") {
      await saveSession(chatId, "edit_setup_other", data);
      await send(chatId, "Ketik nama setup baru (maks 40 huruf). Nanti ikut tersimpan di pilihan setup.");
    } else {
      data.setup = value;
      await finishAndSummarize(chatId, data);
    }
    return;
  }
  if (step === "edit_emo") {
    data.emotion = value;
    await finishAndSummarize(chatId, data);
    return;
  }
  if (step === "edit_plan") {
    data.plan_followed = value === "yes" ? 1 : 0;
    await finishAndSummarize(chatId, data);
    return;
  }
  if (step === "edit_notes") {
    if (value === "__clear__") {
      delete data.notes;
      await finishAndSummarize(chatId, data);
    }
    return;
  }

  if (step === "symbol") {
    if (value === "__other__") {
      await saveSession(chatId, "symbol_other", data);
      await send(chatId, "Ketik simbolnya, contoh <code>XAUUSD</code>");
      return;
    }
    data.symbol = value;
    await saveSession(chatId, "direction", data);
    await askDirection(chatId);
  } else if (step === "dir") {
    if (state !== "direction") return;
    data.direction = value === "buy" ? "buy" : "sell";
    await saveSession(chatId, "status", data);
    await askStatus(chatId);
  } else if (step === "status") {
    if (state !== "status") return;
    data.is_open = value === "open";
    await saveSession(chatId, "entry", data);
    await askEntry(chatId, data);
  } else if (step === "sl") {
    if (value === "__skip__") {
      delete data.sl;
      await saveSession(chatId, "tp", data);
      await askTp(chatId, data);
    }
  } else if (step === "tp") {
    if (value === "__skip__") {
      delete data.tp;
      if (data.is_open) {
        await saveSession(chatId, "lot", data);
        await askLot(chatId, data);
      } else {
        await saveSession(chatId, "exit", data);
        await askExit(chatId, data);
      }
    }
  } else if (step === "setup") {
    if (value === "__new__" || value === "__other__") {
      await saveSession(chatId, "setup_new", data);
      await send(chatId, "Ketik nama setup baru (maks 40 huruf). Nanti ikut tersimpan di pilihan setup.");
      return;
    }
    data.setup = value;
    await saveSession(chatId, "emotion", data);
    await askEmotion(chatId, data);
  } else if (step === "emo") {
    data.emotion = value;
    await saveSession(chatId, "plan", data);
    await askPlan(chatId);
  } else if (step === "plan") {
    data.plan_followed = value === "yes" ? 1 : 0;
    await saveSession(chatId, "notes", data);
    await askNotes(chatId);
  } else if (step === "notes") {
    data.notes = data.caption || undefined;
    await finishAndSummarize(chatId, data);
  }
}

type TgMessage = {
  message_id: number;
  chat: { id: number };
  text?: string;
  caption?: string;
  photo?: { file_id: string; width?: number }[];
};

type TgUpdate = {
  message?: TgMessage;
  edited_message?: TgMessage;
  callback_query?: { id: string; data?: string; message?: TgMessage };
};

async function chatAllowed(chatId: string, text = "") {
  const bound = await getSetting("telegram_chat_id", "");
  if (bound) return chatId === bound;
  // Belum terikat: chat pertama yang mengirim /start jadi pemilik bot.
  if (text.trim() === "/start" || text.trim() === "/help") {
    await setSetting("telegram_chat_id", chatId);
    await send(chatId, `Bot ini sekarang terikat ke chat ini (id ${chatId}).`);
    return true;
  }
  await send(chatId, "Ketik /start dulu untuk mengaktifkan bot ini.");
  return false;
}

export async function handleUpdate(update: TgUpdate) {
  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat.id ?? "");
    if (!chatId) return;
    if (!(await chatAllowed(chatId))) return;
    await onCallback(chatId, cb);
    return;
  }
  const msg = update.message ?? update.edited_message;
  if (!msg) return;
  const chatId = String(msg.chat.id);
  if (!(await chatAllowed(chatId, msg.text ?? ""))) return;
  if (msg.photo?.length) await onPhoto(chatId, msg);
  else if (msg.text) await onText(chatId, msg.text);
}
