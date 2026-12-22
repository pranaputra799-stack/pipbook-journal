"""Sync SEKALI: ambil riwayat trade tertutup dari terminal MT5, simpan ke jurnal,
lalu simpan spesifikasi simbol (untuk hitung P/L bot Telegram tanpa akses MT5 lagi).

Pakai: .venv/Scripts/python.exe scripts/mt5_sync.py [--days 365]
Output: satu baris JSON untuk dibaca web.
"""

import argparse
import json
import os
import sqlite3
import sys
from datetime import datetime, timedelta

import MetaTrader5 as mt5

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DB_PATH = os.path.join(ROOT, "data", "pipbook.db")

TERMINALS = [
    r"C:\Program Files\MetaTrader 5\terminal64.exe",
    r"C:\Program Files\MetaTrader 5 EXNESS\terminal64.exe",
]

ENTRY_IN = 0
ENTRY_OUT = (1, 2, 3)  # OUT, INOUT, OUT_BY


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def connect():
    if mt5.initialize():
        return True
    log("Terminal MT5 belum terbuka, mencoba menjalankan...")
    for path in TERMINALS:
        if os.path.exists(path):
            if mt5.initialize(path=path, timeout=90000):
                return True
            log(f"Gagal membuka {path}: {mt5.last_error()}")
    return False


def connect_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=20)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS trades (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ticket TEXT, account TEXT, symbol TEXT NOT NULL, direction TEXT NOT NULL,
          volume REAL NOT NULL DEFAULT 0, open_price REAL, close_price REAL, sl REAL, tp REAL,
          open_time TEXT, close_time TEXT NOT NULL, commission REAL NOT NULL DEFAULT 0,
          swap REAL NOT NULL DEFAULT 0, profit REAL NOT NULL DEFAULT 0, setup TEXT, session TEXT,
          rating INTEGER, plan_followed INTEGER, mistakes TEXT, notes TEXT, screenshot TEXT,
          emotion TEXT, source TEXT NOT NULL DEFAULT 'manual', created_at TEXT NOT NULL
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_trades_close ON trades(close_time)")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS symbols (
          name TEXT PRIMARY KEY, digits INTEGER, tick_size REAL, tick_value REAL,
          contract_size REAL, volume_min REAL, volume_step REAL, currency_profit TEXT,
          updated_at TEXT
        )
        """
    )
    cols = [r[1] for r in conn.execute("PRAGMA table_info(trades)")]
    if "emotion" not in cols:
        conn.execute("ALTER TABLE trades ADD COLUMN emotion TEXT")
    return conn


def iso(ts):
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%dT%H:%M:%S")


def build_positions(deals):
    """Gabungkan deal per posisi (satu posisi bisa ditutup bertahap)."""
    groups = {}
    for d in deals:
        if d.type not in (mt5.DEAL_TYPE_BUY, mt5.DEAL_TYPE_SELL):
            continue  # lewati deposit/withdraw
        groups.setdefault(d.position_id, []).append(d)

    positions = []
    for pid, items in groups.items():
        items.sort(key=lambda x: x.time)
        entry = next((d for d in items if d.entry == ENTRY_IN), None)
        if entry is None:
            continue
        closes = [d for d in items if d.entry in ENTRY_OUT]
        if not closes:
            continue  # posisi masih terbuka
        volume = sum(d.volume for d in closes)
        if volume <= 0:
            continue
        close_price = sum(d.price * d.volume for d in closes) / volume
        positions.append(
            {
                "ticket": str(pid),
                "symbol": entry.symbol,
                "direction": "buy" if entry.type == mt5.DEAL_TYPE_BUY else "sell",
                "volume": round(volume, 4),
                "open_price": entry.price,
                "close_price": round(close_price, 6),
                "sl": getattr(entry, "sl", 0) or None,
                "tp": getattr(entry, "tp", 0) or None,
                "open_time": iso(entry.time),
                "close_time": iso(max(d.time for d in closes)),
                "commission": round(sum(d.commission for d in items), 4),
                "swap": round(sum(d.swap for d in items), 4),
                "profit": round(sum(d.profit for d in closes), 4),
            }
        )
    return positions


def save_symbols(conn):
    """Simpan spesifikasi semua simbol, supaya bot bisa hitung P/L tanpa MT5."""
    specs = mt5.symbols_get()
    if not specs:
        return 0
    now = datetime.now().isoformat(timespec="seconds")
    rows = [
        (
            s.name,
            int(s.digits),
            float(s.point),
            float(s.trade_tick_value) or None,
            float(s.trade_contract_size) or None,
            float(s.volume_min) or None,
            float(s.volume_step) or None,
            s.currency_profit,
            now,
        )
        for s in specs
    ]
    conn.executemany(
        """INSERT INTO symbols (name, digits, tick_size, tick_value, contract_size,
               volume_min, volume_step, currency_profit, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)
           ON CONFLICT(name) DO UPDATE SET digits=excluded.digits, tick_size=excluded.tick_size,
               tick_value=excluded.tick_value, contract_size=excluded.contract_size,
               volume_min=excluded.volume_min, volume_step=excluded.volume_step,
               currency_profit=excluded.currency_profit, updated_at=excluded.updated_at""",
        rows,
    )
    return len(rows)


def sync(days):
    conn = connect_db()
    now = datetime.now().isoformat(timespec="seconds")
    try:
        info = mt5.account_info()
        account = str(info.login) if info else None
        since = datetime.now() - timedelta(days=days)
        deals = mt5.history_deals_get(since, datetime.now() + timedelta(days=1))
        if deals is None:
            return {"ok": False, "error": f"history_deals_get gagal: {mt5.last_error()}"}

        positions = build_positions(deals)
        added = updated = skipped = 0
        for p in positions:
            row = conn.execute(
                "SELECT id, source FROM trades WHERE ticket = ?", (p["ticket"],)
            ).fetchone()
            if row is None:
                conn.execute(
                    """INSERT INTO trades (ticket, account, symbol, direction, volume, open_price,
                        close_price, sl, tp, open_time, close_time, commission, swap, profit, source, created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'sync',?)""",
                    (
                        p["ticket"], account, p["symbol"], p["direction"], p["volume"],
                        p["open_price"], p["close_price"], p["sl"], p["tp"], p["open_time"],
                        p["close_time"], p["commission"], p["swap"], p["profit"], now,
                    ),
                )
                added += 1
            elif row[1] == "sync":
                conn.execute(
                    """UPDATE trades SET symbol=?, direction=?, volume=?, open_price=?, close_price=?,
                        sl=?, tp=?, open_time=?, close_time=?, commission=?, swap=?, profit=?,
                        account=COALESCE(account, ?) WHERE id=?""",
                    (
                        p["symbol"], p["direction"], p["volume"], p["open_price"], p["close_price"],
                        p["sl"], p["tp"], p["open_time"], p["close_time"], p["commission"],
                        p["swap"], p["profit"], account, row[0],
                    ),
                )
                updated += 1
            else:
                skipped += 1

        symbol_count = save_symbols(conn)
        for key, value in (
            ("last_sync", now),
            ("sync_done", now),
            ("account", account or ""),
            ("currency", "USD"),
        ):
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (key, value),
            )
        if info:
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('account_label', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (f"{info.company} {info.login}".strip(),),
            )
            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('initial_balance', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(round(info.balance, 2)),),
            )
        conn.commit()
        return {
            "ok": True,
            "added": added,
            "updated": updated,
            "skipped": skipped,
            "symbols": symbol_count,
            "account": account,
            "last_sync": now,
        }
    finally:
        conn.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=365, help="rentang riwayat yang dibaca")
    args = ap.parse_args()

    if not connect():
        print(json.dumps({"ok": False, "error": "Tidak bisa terhubung ke terminal MT5. "
                          "Buka MT5 dan login dulu, lalu jalankan lagi."}))
        return 1
    try:
        result = sync(args.days)
        print(json.dumps(result))
        return 0 if result.get("ok") else 1
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    sys.exit(main())
