import sharp from "sharp";
import { revalidatePath } from "next/cache";
import { getSetting, query, queryOne, setSetting } from "./db";
import { getTrade, insertTrade, topSymbols, updateBotTrade } from "./trades";
import { calcProfit } from "./pnl";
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
  const rows = SETUPS.slice(0, 6).map((s) => [s, `setup:${s}`] as [string, string]);
  rows.push([SETUPS[6], `setup:${SETUPS[6]}`], ["Lainnya (ketik)", "setup:__other__"]);
  await send(chatId, `<b>${num}/${totalSteps(data)}</b> Alasan entry / setup?`, kb(rows));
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
    `Simbol: <b>${data.symbol}</b> ${(data.direction ?? "").toUpperCase()}`,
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
      lines.push(`P/L: <b>${p >= 0 ? "+" : ""}${p.toFixed(2)} ${currency}</b> (${data.profit_note ?? "-"})`);
    }
  } else {
    lines.push("Exit: belum (posisi terbuka)");
    lines.push("P/L: dicatat 0, bisa diisi nanti lewat tombol Edit");
  }
  lines.push(
    `Lot: ${data.volume}`,
    `Setup: ${data.setup || "-"}`,
    `Emosi: ${data.emotion || "-"}`,
    `Ikut plan: ${data.plan_followed === 1 ? "Ya" : data.plan_followed === 0 ? "Tidak" : "-"}`,
    `Catatan: ${data.notes || "-"}`,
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
  await send(chatId, `Mengedit trade #${trade.id} (${trade.symbol}).`);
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
      `#${t.id} · ${t.symbol} · ${pnl}${status}`,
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
        "Perintah: /edit untuk mengubah trade tersimpan, /batal untuk membatalkan.",
    );
    return;
  }

  const editCmd = text.match(/^\/(edit|ubah)(?:\s+(\d+))?$/i);
  if (editCmd) {
    if (editCmd[2]) await startEditTrade(chatId, Number(editCmd[2]));
    else await showRecentForEdit(chatId);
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
  } else if (state === "setup_other") {
    data.setup = text.slice(0, 60);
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
    data.setup = text.slice(0, 60);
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
      const base = (await getSetting("app_url", "")) || process.env.APP_URL || "";
      await send(
        chatId,
        isEdit
          ? `✅ Perubahan trade #${id} tersimpan.${base ? `\n${base}/trades/${id}` : ""}`
          : `✅ Tersimpan sebagai trade #${id}.${base ? `\n${base}/trades/${id}` : ""}`,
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
      const rows: [string, string][] = SETUPS.map((s) => [s, `edit_setup:${s}`]);
      rows.push(["Lainnya (ketik)", "edit_setup:__other__"], ["Kembali", "edit:menu"]);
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
    if (value === "__other__") {
      await saveSession(chatId, "edit_setup_other", data);
      await send(chatId, "Ketik setup / alasan entry baru (maks 60 huruf).");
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
    if (value === "__other__") {
      await saveSession(chatId, "setup_other", data);
      await send(chatId, "Ketik setup / alasan entry (maks 60 huruf).");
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
