import sharp from "sharp";
import { getSetting, query, queryOne, setSetting } from "./db";
import { insertTrade, symbolSpec, topSymbols } from "./trades";
import { EMOTIONS } from "./types";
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
  volume?: number;
  setup?: string;
  emotion?: string;
  plan_followed?: number;
  notes?: string;
  profit?: number;
  profit_note?: string;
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

// ------------------------------------------------------------------ P/L

async function calcProfit(
  symbol: string,
  direction: "buy" | "sell",
  volume: number,
  openPrice: number,
  closePrice: number,
) {
  const spec = await symbolSpec(symbol);
  const diff = direction === "buy" ? closePrice - openPrice : openPrice - closePrice;
  if (spec?.tick_size && spec?.tick_value) {
    return {
      profit: Math.round((diff / spec.tick_size) * spec.tick_value * volume * 100) / 100,
      note: "akurat",
    };
  }
  if (spec?.contract_size) {
    return { profit: Math.round(diff * spec.contract_size * volume * 100) / 100, note: "perkiraan" };
  }
  return { profit: 0, note: "tidak diketahui" };
}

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

async function askEntry(chatId: string) {
  await send(chatId, "<b>4/8</b> Harga entry? Ketik angka, contoh <code>2640.50</code>");
}

async function askExit(chatId: string) {
  await send(chatId, "<b>5/8</b> Harga keluar (exit)? Ketik angka.");
}

async function askLot(chatId: string) {
  await send(chatId, "<b>6/8</b> Lot? Ketik angka, contoh <code>0.01</code>");
}

async function askSetup(chatId: string) {
  const rows = SETUPS.slice(0, 6).map((s) => [s, `setup:${s}`] as [string, string]);
  rows.push([SETUPS[6], `setup:${SETUPS[6]}`], ["Lainnya (ketik)", "setup:__other__"]);
  await send(chatId, "<b>7/8</b> Alasan entry / setup?", kb(rows));
}

async function askEmotion(chatId: string) {
  await send(
    chatId,
    "<b>8/8</b> Perasaan saat entry?",
    kb(EMOTIONS.map((e) => [e, `emo:${e}`] as [string, string])),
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
  const lines = [
    "<b>Ringkasan jurnal</b>",
    `Simbol: <b>${data.symbol}</b> ${(data.direction ?? "").toUpperCase()}`,
    `Entry: ${data.open_price}`,
  ];
  if (data.close_price !== undefined && data.close_price !== null) {
    const p = data.profit ?? 0;
    lines.push(`Exit: ${data.close_price}`);
    lines.push(`P/L: <b>${p >= 0 ? "+" : ""}${p.toFixed(2)} ${currency}</b> (${data.profit_note ?? "-"})`);
  } else {
    lines.push("Exit: belum (posisi terbuka)");
    lines.push("P/L: dicatat 0, isi nanti di web");
  }
  lines.push(
    `Lot: ${data.volume}`,
    `Setup: ${data.setup || "-"}`,
    `Emosi: ${data.emotion || "-"}`,
    `Ikut plan: ${data.plan_followed === 1 ? "Ya" : data.plan_followed === 0 ? "Tidak" : "-"}`,
    `Catatan: ${data.notes || "-"}`,
  );
  await send(chatId, lines.join("\n"), kb([["Simpan", "final:save"], ["Batal", "final:cancel"]]));
}

function toNumber(text: string) {
  const v = Number(text.replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(v) ? v : null;
}

async function finishAndSummarize(chatId: string, data: Data) {
  if (data.close_price !== undefined && data.close_price !== null) {
    const { profit, note } = await calcProfit(
      data.symbol!,
      data.direction!,
      data.volume!,
      data.open_price!,
      data.close_price,
    );
    data.profit = profit;
    data.profit_note = note;
  } else {
    data.profit = 0;
  }
  await saveSession(chatId, "confirm", data);
  await showSummary(chatId, data);
}

async function saveTrade(data: Data) {
  const now = new Date().toISOString().slice(0, 19);
  return insertTrade({
    symbol: data.symbol!,
    direction: data.direction!,
    volume: data.volume!,
    open_price: data.open_price!,
    close_price: data.close_price ?? null,
    open_time: now,
    close_time: now,
    profit: data.profit ?? 0,
    setup: data.setup ?? null,
    emotion: data.emotion ?? null,
    plan_followed: data.plan_followed ?? null,
    notes: data.notes || data.caption || null,
    screenshot: data.photo ?? null,
    source: "telegram",
  });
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
        "Perintah: /batal untuk membatalkan.",
    );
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
    if (data.is_open) {
      await saveSession(chatId, "lot", data);
      await askLot(chatId);
    } else {
      await saveSession(chatId, "exit", data);
      await askExit(chatId);
    }
  } else if (state === "exit") {
    const value = toNumber(text);
    if (value === null) {
      await send(chatId, "Angka tidak terbaca. Contoh: <code>2650.10</code>");
      return;
    }
    data.close_price = value;
    await saveSession(chatId, "lot", data);
    await askLot(chatId);
  } else if (state === "lot") {
    const value = toNumber(text);
    if (value === null || value <= 0) {
      await send(chatId, "Lot harus angka lebih dari 0. Contoh: <code>0.01</code>");
      return;
    }
    data.volume = value;
    await saveSession(chatId, "setup", data);
    await askSetup(chatId);
  } else if (state === "setup_other") {
    data.setup = text.slice(0, 60);
    await saveSession(chatId, "emotion", data);
    await askEmotion(chatId);
  } else if (state === "notes") {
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
  const session = await loadSession(chatId);
  if (!session) {
    await send(chatId, "Sesi sudah hilang. Kirim foto chart lagi.");
    return;
  }
  const { state, data } = session;
  const raw = cb.data ?? "";
  const [step, ...rest] = raw.split(":");
  const value = rest.join(":");

  if (step === "final") {
    if (value === "save") {
      const id = await saveTrade(data);
      await dropSession(chatId);
      const base = (await getSetting("app_url", "")) || process.env.APP_URL || "";
      await send(chatId, `✅ Tersimpan sebagai trade #${id}.${base ? `\n${base}/trades/${id}` : ""}`);
    } else {
      await dropSession(chatId);
      await send(chatId, "Dibatalkan. Foto tidak disimpan.");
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
    await askEntry(chatId);
  } else if (step === "setup") {
    if (value === "__other__") {
      await saveSession(chatId, "setup_other", data);
      await send(chatId, "Ketik setup / alasan entry (maks 60 huruf).");
      return;
    }
    data.setup = value;
    await saveSession(chatId, "emotion", data);
    await askEmotion(chatId);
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
