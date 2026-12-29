r"""Baca trade terbuka dan trade tertutup dari terminal MT5, cetak JSON ke stdout.

Tidak menyentuh database. Data JSON diimpor oleh scripts/sync-to-pg.mjs (sekali)
atau dikirim ke endpoint /api/mt5/sync oleh scripts/watch-mt5.mjs (otomatis).

Pakai: .venv/Scripts/python.exe scripts/mt5_sync.py [--days 365]
       [--terminal "C:\path\terminal64.exe"] [--account 123456]
"""

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timedelta

import MetaTrader5 as mt5

TERMINALS = [
    r"C:\Program Files\MetaTrader 5\terminal64.exe",
    r"C:\Program Files\WeMasterTrade MT5 Terminal\terminal64.exe",
    r"C:\Program Files\MetaTrader 5 EXNESS\terminal64.exe",
]

ENTRY_IN = 0
ENTRY_OUT = (1, 2, 3)  # OUT, INOUT, OUT_BY


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def connect(terminal=""):
    """Hubungkan ke terminal MT5. Kalau terminal diisi, pakai terminal itu saja."""
    if terminal:
        if not os.path.exists(terminal):
            log(f"Path terminal tidak ditemukan: {terminal}")
            return False
        if mt5.initialize(path=terminal, timeout=90000):
            return True
        log(f"Gagal terhubung ke {terminal}: {mt5.last_error()}")
        return False
    if mt5.initialize():
        return True
    log("Terminal MT5 belum terbuka, mencoba menjalankan...")
    for path in TERMINALS:
        if os.path.exists(path):
            if mt5.initialize(path=path, timeout=90000):
                return True
            log(f"Gagal membuka {path}: {mt5.last_error()}")
    return False


def running_terminals():
    """Cari terminal64.exe yang sedang terbuka (Windows)."""
    paths = []
    if os.name == "nt":
        try:
            out = subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-Command",
                    "Get-Process terminal64 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path -Unique",
                ],
                capture_output=True,
                text=True,
                timeout=15,
            ).stdout
            for line in out.splitlines():
                line = line.strip()
                if line and os.path.exists(line):
                    paths.append(line)
        except Exception as e:
            log(f"gagal membaca proses terminal: {e}")
    # Hanya terminal yang sedang terbuka; jangan buka terminal baru.
    seen = set()
    uniq = []
    for p in paths:
        key = os.path.normcase(os.path.normpath(p))
        if key not in seen:
            seen.add(key)
            uniq.append(p)
    return uniq


def list_terminals():
    """Daftar terminal MT5 terbuka beserta akunnya."""
    items = []
    for path in running_terminals():
        account = None
        company = None
        server = None
        if mt5.initialize(path=path, timeout=5000):
            info = mt5.account_info()
            if info:
                account = str(info.login)
                company = info.company
                server = info.server
            mt5.shutdown()
        items.append(
            {"path": path, "account": account, "company": company, "server": server}
        )
    return items


def iso(ts):
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%dT%H:%M:%S")


def open_positions(open_ids):
    """Posisi yang masih terbuka sekarang (entry saja, belum ada exit)."""
    raw = mt5.positions_get()
    if not raw:
        return []
    out = []
    for pos in raw:
        pid = getattr(pos, "identifier", None) or pos.ticket
        pid = str(pid)
        open_ids.add(pid)
        sl = getattr(pos, "sl", 0) or None
        tp = getattr(pos, "tp", 0) or None
        out.append(
            {
                "ticket": pid,
                "symbol": pos.symbol,
                "direction": "buy" if pos.type == mt5.POSITION_TYPE_BUY else "sell",
                "volume": round(pos.volume, 4),
                "open_price": pos.price_open,
                "close_price": None,
                "sl": sl,
                "tp": tp,
                "open_time": iso(pos.time),
                "close_time": iso(pos.time),
                "commission": 0,
                "swap": 0,
                "profit": 0,
            }
        )
    return out


def build_positions(deals, skip_ids=None):
    """Gabungkan deal per posisi (satu posisi bisa ditutup bertahap)."""
    skip_ids = skip_ids or set()
    groups = {}
    for d in deals:
        if d.type not in (mt5.DEAL_TYPE_BUY, mt5.DEAL_TYPE_SELL):
            continue  # lewati deposit/withdraw
        groups.setdefault(d.position_id, []).append(d)

    positions = []
    for pid, items in groups.items():
        if str(pid) in skip_ids:
            continue  # masih terbuka; sudah masuk daftar open_positions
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


def symbol_specs():
    specs = mt5.symbols_get()
    if not specs:
        return []
    now = datetime.now().isoformat(timespec="seconds")
    return [
        {
            "name": s.name,
            "digits": int(s.digits),
            "tick_size": float(s.point),
            "tick_value": float(s.trade_tick_value) or None,
            "contract_size": float(s.trade_contract_size) or None,
            "volume_min": float(s.volume_min) or None,
            "volume_step": float(s.volume_step) or None,
            "currency_profit": s.currency_profit,
            "updated_at": now,
        }
        for s in specs
    ]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=365, help="rentang riwayat yang dibaca")
    ap.add_argument(
        "--terminal",
        default=os.environ.get("MT5_TERMINAL", ""),
        help="path terminal64.exe yang ingin dipakai (mis. C:\\Program Files\\MetaTrader 5 EXNESS\\terminal64.exe)",
    )
    ap.add_argument(
        "--account",
        default=os.environ.get("MT5_ACCOUNT", ""),
        help="nomor akun yang diharapkan; kalau beda, sync dibatalkan",
    )
    ap.add_argument("--list", action="store_true", help="tampilkan MT5 yang terbuka beserta akunnya")
    args = ap.parse_args()

    if args.list:
        print(json.dumps({"ok": True, "terminals": list_terminals()}))
        return 0

    if not connect(args.terminal.strip()):
        print(
            json.dumps(
                {
                    "ok": False,
                    "error": "Tidak bisa terhubung ke terminal MT5. Buka MT5 dan login dulu, lalu jalankan lagi.",
                }
            )
        )
        return 1
    try:
        info = mt5.account_info()
        if args.account.strip() and (not info or str(info.login) != args.account.strip()):
            print(
                json.dumps(
                    {
                        "ok": False,
                        "error": f"Akun tidak cocok: diminta {args.account.strip()}, terminal berisi {info.login if info else '-'}. Cek path terminal atau login MT5.",
                    }
                )
            )
            return 1
        open_ids = set()
        open_list = open_positions(open_ids)
        since = datetime.now() - timedelta(days=args.days)
        deals = mt5.history_deals_get(since, datetime.now() + timedelta(days=1))
        if deals is None:
            print(json.dumps({"ok": False, "error": f"history_deals_get gagal: {mt5.last_error()}"}))
            return 1

        payload = {
            "ok": True,
            "account": str(info.login) if info else None,
            "company": (info.company if info else None),
            "balance": round(info.balance, 2) if info else None,
            "currency": (info.currency if info else "USD"),
            "server": (info.server if info else None),
            "positions": build_positions(deals, open_ids),
            "open_positions": open_list,
            "symbols": symbol_specs(),
            "synced_at": datetime.now().isoformat(timespec="seconds"),
        }
        print(json.dumps(payload))
        return 0
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    sys.exit(main())
