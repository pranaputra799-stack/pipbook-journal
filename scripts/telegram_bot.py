"""Bot Telegram jurnal trading PTrack.

Alur: kirim foto chart -> bot tanya-jawab singkat -> hitung P/L -> simpan ke database.
Tidak memakai MT5. Harga dan P/L dihitung dari tabel `symbols` hasil sync sekali.

Pakai: .venv/Scripts/python.exe scripts/telegram_bot.py
Token: isi di halaman Pengaturan web, atau env TELEGRAM_BOT_TOKEN.
"""

import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DB_PATH = os.path.join(ROOT, "data", "pipbook.db")
UPLOAD_DIR = os.path.join(ROOT, "data", "uploads")
TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
API = os.environ.get("TELEGRAM_API_BASE", "https://api.telegram.org").rstrip("/")

SETUPS = ["Breakout", "Pullback", "Support/Resistance", "Trend follow", "Range", "News", "Scalping"]
EMOTIONS = [
    "Percaya diri", "Tenang", "Ragu-ragu", "Bingung", "Takut",
    "Serakah", "Marah", "Balas dendam", "Senang", "Bosan",
]


# ---------------------------------------------------------------- database

def connect_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=20)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.row_factory = sqlite3.Row
    conn.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    conn.execute(
        """CREATE TABLE IF NOT EXISTS bot_sessions (
             chat_id TEXT PRIMARY KEY, state TEXT NOT NULL,
             data TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL)"""
    )
    conn.execute(
        """CREATE TABLE IF NOT EXISTS symbols (
             name TEXT PRIMARY KEY, digits INTEGER, tick_size REAL, tick_value REAL,
             contract_size REAL, volume_min REAL, volume_step REAL, currency_profit TEXT,
             updated_at TEXT)"""
    )
    cols = [r[1] for r in conn.execute("PRAGMA table_info(trades)")]
    if cols and "emotion" not in cols:
        conn.execute("ALTER TABLE trades ADD COLUMN emotion TEXT")
    conn.commit()
    return conn


def get_setting(conn, key, fallback=""):
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else fallback


def set_setting(conn, key, value):
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value)),
    )
    conn.commit()


def load_session(conn, chat_id):
    row = conn.execute("SELECT * FROM bot_sessions WHERE chat_id = ?", (str(chat_id),)).fetchone()
    if not row:
        return None
    return {"state": row["state"], "data": json.loads(row["data"] or "{}")}


def save_session(conn, chat_id, state, data):
    conn.execute(
        "INSERT INTO bot_sessions (chat_id, state, data, updated_at) VALUES (?,?,?,?) "
        "ON CONFLICT(chat_id) DO UPDATE SET state=excluded.state, data=excluded.data, "
        "updated_at=excluded.updated_at",
        (str(chat_id), state, json.dumps(data, ensure_ascii=False), datetime.now().isoformat(timespec="seconds")),
    )
    conn.commit()


def drop_session(conn, chat_id):
    conn.execute("DELETE FROM bot_sessions WHERE chat_id = ?", (str(chat_id),))
    conn.commit()


def top_symbols(conn, limit=9):
    rows = conn.execute(
        "SELECT symbol, COUNT(*) n FROM trades GROUP BY symbol ORDER BY n DESC LIMIT ?", (limit,)
    ).fetchall()
    return [r["symbol"] for r in rows]


# ---------------------------------------------------------------- telegram

def api(method, params=None):
    url = f"{API}/bot{TOKEN}/{method}"
    data = urllib.parse.urlencode(params or {}).encode()
    req = urllib.request.Request(url, data=data)
    with urllib.request.urlopen(req, timeout=70) as res:
        return json.loads(res.read().decode())


def keyboard(rows):
    """rows: [[(text, callback_data), ...], ...]"""
    return {"inline_keyboard": [[{"text": t, "callback_data": d} for t, d in row] for row in rows]}


def send(chat_id, text, kb=None):
    params = {"chat_id": chat_id, "text": text, "parse_mode": "HTML"}
    if kb:
        params["reply_markup"] = json.dumps(kb)
    try:
        api("sendMessage", params)
    except urllib.error.HTTPError as e:
        print(f"sendMessage gagal: {e.read().decode()[:300]}", file=sys.stderr)


MAX_WIDTH = 1280
WEBP_QUALITY = 78


def shrink(data, max_width=MAX_WIDTH, quality=WEBP_QUALITY):
    """Kecilkan foto chart dan simpan sebagai WebP. Kalau gagal, pakai data asli."""
    try:
        from io import BytesIO

        from PIL import Image

        img = Image.open(BytesIO(data))
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        if img.width > max_width:
            height = round(img.height * max_width / img.width)
            img = img.resize((max_width, height), Image.LANCZOS)
        out = BytesIO()
        img.save(out, format="WEBP", quality=quality, method=4)
        result = out.getvalue()
        if len(result) < len(data):
            return result, ".webp"
        return data, ".jpg"
    except Exception as e:
        print(f"gagal kecilkan foto: {e}", file=sys.stderr, flush=True)
        return data, ".jpg"


def download_photo(file_id, chat_id, message_id):
    info = api("getFile", {"file_id": file_id})
    path = info["result"]["file_path"]
    url = f"{API}/file/bot{TOKEN}/{path}"
    with urllib.request.urlopen(url, timeout=60) as res:
        raw = res.read()
    body, ext = shrink(raw)
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    name = f"tg_{chat_id}_{message_id}{ext}"
    with open(os.path.join(UPLOAD_DIR, name), "wb") as f:
        f.write(body)
    print(f"foto {len(raw)} -> {len(body)} byte ({ext})", file=sys.stderr, flush=True)
    return f"/media/{name}"


# ---------------------------------------------------------------- P/L

def calc_profit(conn, symbol, direction, volume, open_price, close_price):
    row = conn.execute("SELECT * FROM symbols WHERE name = ?", (symbol,)).fetchone()
    diff = (close_price - open_price) if direction == "buy" else (open_price - close_price)
    if row and row["tick_size"] and row["tick_value"]:
        est = diff / row["tick_size"] * row["tick_value"] * volume
        return round(est, 2), "akurat"
    if row and row["contract_size"]:
        return round(diff * row["contract_size"] * volume, 2), "perkiraan"
    return 0.0, "tidak diketahui"


# ---------------------------------------------------------------- wizard

def ask_symbol(chat_id, conn):
    syms = top_symbols(conn)
    rows = [[(s, f"symbol:{s}")] for s in syms]
    rows.append([("Lainnya (ketik)", "symbol:__other__")])
    send(chat_id, "<b>1/8</b> Simbol apa?", keyboard(rows))


def ask_direction(chat_id):
    send(chat_id, "<b>2/8</b> Arah posisi?", keyboard([[("BUY", "dir:buy"), ("SELL", "dir:sell")]]))


def ask_status(chat_id):
    send(
        chat_id,
        "<b>3/8</b> Posisi sekarang?",
        keyboard([[("Sudah tutup", "status:closed"), ("Masih terbuka", "status:open")]]),
    )


def ask_entry(chat_id):
    send(chat_id, "<b>4/8</b> Harga entry? Ketik angka, contoh <code>2640.50</code>")


def ask_exit(chat_id):
    send(chat_id, "<b>5/8</b> Harga keluar (exit)? Ketik angka.")


def ask_lot(chat_id):
    send(chat_id, "<b>6/8</b> Lot? Ketik angka, contoh <code>0.01</code>")


def ask_setup(chat_id):
    rows = [[(s, f"setup:{s}")] for s in SETUPS[:6]]
    rows.append([(SETUPS[6], f"setup:{SETUPS[6]}"), ("Lainnya (ketik)", "setup:__other__")])
    send(chat_id, "<b>7/8</b> Alasan entry / setup?", keyboard(rows))


def ask_emotion(chat_id):
    rows = [[(e, f"emo:{e}")] for e in EMOTIONS]
    send(chat_id, "<b>8/8</b> Perasaan saat entry?", keyboard(rows))


def ask_plan(chat_id):
    send(
        chat_id,
        "Ikut trading plan?",
        keyboard([[("Ya, sesuai plan", "plan:yes"), ("Tidak, ikut feeling", "plan:no")]]),
    )


def ask_notes(chat_id):
    send(
        chat_id,
        "Catatan atau kesalahan? Ketik bebas, atau tekan tombol.",
        keyboard([[("Lewati", "notes:__skip__")]]),
    )


def show_summary(chat_id, conn, data):
    balance = get_setting(conn, "currency", "USD")
    lines = [
        "<b>Ringkasan jurnal</b>",
        f"Simbol: <b>{data['symbol']}</b> {data['direction'].upper()}",
        f"Entry: {data['open_price']}",
    ]
    if data.get("close_price") is not None:
        lines.append(f"Exit: {data['close_price']}")
        lines.append(f"P/L: <b>{data['profit']:+.2f} {balance}</b> ({data.get('profit_note', '-')})")
    else:
        lines.append("Exit: belum (posisi terbuka)")
        lines.append("P/L: dicatat 0, isi nanti di web")
    lines += [
        f"Lot: {data['volume']}",
        f"Setup: {data.get('setup') or '-'}",
        f"Emosi: {data.get('emotion') or '-'}",
        f"Ikut plan: {'Ya' if data.get('plan_followed') == 1 else 'Tidak' if data.get('plan_followed') == 0 else '-'}",
        f"Catatan: {data.get('notes') or '-'}",
    ]
    send(
        chat_id,
        "\n".join(lines),
        keyboard([[("Simpan", "final:save")], [("Batal", "final:cancel")]]),
    )


def save_trade(conn, data, chat_id):
    now = datetime.now().isoformat(timespec="seconds")
    open_time = data.get("open_time") or now
    cur = conn.execute(
        """INSERT INTO trades (symbol, direction, volume, open_price, close_price, open_time,
             close_time, commission, swap, profit, setup, emotion, plan_followed, notes,
             screenshot, source, created_at)
           VALUES (?,?,?,?,?,?,?,0,0,?,?,?,?,?,?, 'telegram', ?)""",
        (
            data["symbol"], data["direction"], data["volume"], data["open_price"],
            data.get("close_price"), open_time, now, data.get("profit", 0.0),
            data.get("setup"), data.get("emotion"), data.get("plan_followed"),
            data.get("notes"), data.get("photo"), now,
        ),
    )
    conn.commit()
    return cur.lastrowid


def on_photo(conn, chat_id, msg):
    if get_setting(conn, "telegram_chat_id") and str(chat_id) != get_setting(conn, "telegram_chat_id"):
        return
    if load_session(conn, chat_id):
        send(chat_id, "Masih ada jurnal yang belum selesai. Selesaikan dulu, atau kirim /batal.")
        return
    # Pilih ukuran sedang (maks 1280 px) supaya file kecil tapi angka chart tetap terbaca.
    sized = sorted(msg["photo"], key=lambda p: p.get("width", 0))
    photo = next((p for p in sized if p.get("width", 0) <= 1280), sized[-1])
    path = download_photo(photo["file_id"], chat_id, msg["message_id"])
    data = {"photo": path, "caption": (msg.get("caption") or "").strip()}
    save_session(conn, chat_id, "symbol", data)
    send(chat_id, "Foto tersimpan. Isi jurnalnya ya, sebentar saja.")
    ask_symbol(chat_id, conn)


def on_text(conn, chat_id, text):
    text = text.strip()
    if text in ("/batal", "/cancel"):
        drop_session(conn, chat_id)
        send(chat_id, "Dibatalkan.")
        return
    if text in ("/start", "/help"):
        send(
            chat_id,
            "<b>Jurnal trading via Telegram</b>\n\n"
            "1. Kirim foto chart.\n"
            "2. Jawab pertanyaan singkat dari bot.\n"
            "3. Bot hitung P/L dan simpan ke web jurnal.\n\n"
            "Perintah: /batal untuk membatalkan.",
        )
        return

    session = load_session(conn, chat_id)
    if not session:
        send(chat_id, "Kirim foto chart dulu untuk mulai jurnal.")
        return

    state, data = session["state"], session["data"]

    if state == "symbol_other":
        data["symbol"] = text.upper()
        save_session(conn, chat_id, "direction", data)
        ask_direction(chat_id)
    elif state == "entry":
        value = to_number(text)
        if value is None:
            send(chat_id, "Angka tidak terbaca. Contoh: <code>2640.50</code>")
            return
        data["open_price"] = value
        if data.get("is_open"):
            save_session(conn, chat_id, "lot", data)
            ask_lot(chat_id)
        else:
            save_session(conn, chat_id, "exit", data)
            ask_exit(chat_id)
    elif state == "exit":
        value = to_number(text)
        if value is None:
            send(chat_id, "Angka tidak terbaca. Contoh: <code>2650.10</code>")
            return
        data["close_price"] = value
        save_session(conn, chat_id, "lot", data)
        ask_lot(chat_id)
    elif state == "lot":
        value = to_number(text)
        if value is None or value <= 0:
            send(chat_id, "Lot harus angka lebih dari 0. Contoh: <code>0.01</code>")
            return
        data["volume"] = value
        save_session(conn, chat_id, "setup", data)
        ask_setup(chat_id)
    elif state == "setup_other":
        data["setup"] = text[:60]
        save_session(conn, chat_id, "emotion", data)
        ask_emotion(chat_id)
    elif state == "notes":
        data["notes"] = text[:500]
        finish_and_summarize(conn, chat_id, data)
    else:
        send(chat_id, "Pakai tombol di atas ya, atau /batal untuk mulai ulang.")


def finish_and_summarize(conn, chat_id, data):
    if data.get("close_price") is not None:
        profit, note = calc_profit(
            conn, data["symbol"], data["direction"], data["volume"],
            data["open_price"], data["close_price"],
        )
        data["profit"] = profit
        data["profit_note"] = note
    else:
        data["profit"] = 0.0
    save_session(conn, chat_id, "confirm", data)
    show_summary(chat_id, conn, data)


def on_callback(conn, chat_id, cb):
    data_str = cb.get("data", "")
    try:
        api("answerCallbackQuery", {"callback_query_id": cb["id"]})
    except Exception:
        pass

    session = load_session(conn, chat_id)
    if not session:
        send(chat_id, "Sesi sudah hilang. Kirim foto chart lagi.")
        return
    state, data = session["state"], session["data"]
    step, _, value = data_str.partition(":")

    if step == "final":
        if value == "save":
            trade_id = save_trade(conn, data, chat_id)
            drop_session(conn, chat_id)
            base = get_setting(conn, "app_url", "http://localhost:3000")
            send(chat_id, f"✅ Tersimpan sebagai trade #{trade_id}.\n{base}/trades/{trade_id}")
        else:
            drop_session(conn, chat_id)
            send(chat_id, "Dibatalkan. Foto tidak disimpan.")
        return

    if step == "symbol":
        if value == "__other__":
            save_session(conn, chat_id, "symbol_other", data)
            send(chat_id, "Ketik simbolnya, contoh <code>XAUUSDc</code>")
            return
        data["symbol"] = value
        save_session(conn, chat_id, "direction", data)
        ask_direction(chat_id)
    elif step == "dir":
        if state != "direction":
            return
        data["direction"] = "buy" if value == "buy" else "sell"
        save_session(conn, chat_id, "status", data)
        ask_status(chat_id)
    elif step == "status":
        if state != "status":
            return
        data["is_open"] = value == "open"
        save_session(conn, chat_id, "entry", data)
        ask_entry(chat_id)
    elif step == "setup":
        if value == "__other__":
            save_session(conn, chat_id, "setup_other", data)
            send(chat_id, "Ketik setup / alasan entry (maks 60 huruf).")
            return
        data["setup"] = value
        save_session(conn, chat_id, "emotion", data)
        ask_emotion(chat_id)
    elif step == "emo":
        data["emotion"] = value
        save_session(conn, chat_id, "plan", data)
        ask_plan(chat_id)
    elif step == "plan":
        data["plan_followed"] = 1 if value == "yes" else 0
        save_session(conn, chat_id, "notes", data)
        ask_notes(chat_id)
    elif step == "notes":
        data["notes"] = data.get("caption") or None
        finish_and_summarize(conn, chat_id, data)


def to_number(text):
    raw = text.replace(",", ".").replace(" ", "")
    try:
        return float(raw)
    except ValueError:
        return None


def handle_update(conn, update):
    if "callback_query" in update:
        cb = update["callback_query"]
        chat_id = cb["message"]["chat"]["id"]
        if not chat_allowed(conn, chat_id):
            return
        on_callback(conn, chat_id, cb)
        return

    msg = update.get("message") or update.get("edited_message")
    if not msg:
        return
    chat_id = msg["chat"]["id"]
    if not chat_allowed(conn, chat_id, msg.get("text") or ""):
        return
    if msg.get("photo"):
        on_photo(conn, chat_id, msg)
    elif msg.get("text"):
        on_text(conn, chat_id, msg["text"])


def chat_allowed(conn, chat_id, text=""):
    bound = get_setting(conn, "telegram_chat_id")
    if bound:
        ok = str(chat_id) == bound
        if not ok:
            print(f"tolak chat {chat_id}", file=sys.stderr)
        return ok
    # Belum terikat: chat pertama yang mengirim /start jadi pemilik bot.
    if text.strip() in ("/start", "/help"):
        set_setting(conn, "telegram_chat_id", chat_id)
        send(chat_id, f"Bot ini sekarang terikat ke chat ini (id {chat_id}).")
        return True
    print(f"tolak chat {chat_id}: belum terikat", file=sys.stderr)
    send(chat_id, "Ketik /start dulu untuk mengaktifkan bot ini.")
    return False


def main():
    if not TOKEN:
        print(json.dumps({"ok": False, "error": "Token bot belum diisi. Isi di halaman Pengaturan web."}))
        return 1
    idle_limit = 0
    if "--idle-limit" in sys.argv:
        idle_limit = int(sys.argv[sys.argv.index("--idle-limit") + 1])

    conn = connect_db()
    offset = int(get_setting(conn, "bot_offset", "0") or 0)
    empty = 0
    print(f"Bot jalan. API={API}", file=sys.stderr, flush=True)

    while True:
        try:
            res = api("getUpdates", {"offset": offset, "timeout": 30, "allowed_updates": '["message","callback_query"]'})
        except Exception as e:
            print(f"getUpdates gagal: {e}", file=sys.stderr, flush=True)
            time.sleep(3)
            continue

        updates = res.get("result", [])
        if not updates:
            empty += 1
            if idle_limit and empty >= idle_limit:
                print("berhenti: tidak ada update.", file=sys.stderr)
                return 0
            continue
        empty = 0
        for u in updates:
            offset = u["update_id"] + 1
            set_setting(conn, "bot_offset", offset)
            try:
                handle_update(conn, u)
            except Exception as e:
                print(f"update {u['update_id']} gagal: {e}", file=sys.stderr, flush=True)


if __name__ == "__main__":
    sys.exit(main())
