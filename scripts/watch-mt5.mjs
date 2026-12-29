// Pantau MT5 terus-menerus (laptop 24/7): baca posisi terbuka + trade tutup,
// lalu kirim ke endpoint /api/mt5/sync. Endpoint menyimpan ke database dan
// mengirim notif Telegram (entry baru & gambar PnL saat trade tutup).
//
// Pakai: npm run watch   (butuh .env.local: DATABASE_URL dan SYNC_SECRET atau
// TELEGRAM_WEBHOOK_SECRET; alamat web diambil dari Pengaturan atau env APP_URL)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import pg from "pg";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  return fallback;
}

const intervalSec = Math.max(5, Number(arg("interval", "15")) || 15);
const baseDays = Math.max(1, Number(arg("days", "7")) || 7);
const account = arg("account", process.env.MT5_ACCOUNT || "");
const secret = process.env.SYNC_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "";
const choiceFile = path.join(process.cwd(), ".mt5-terminal.json");

function pythonPath() {
  const candidates = [
    path.join(process.cwd(), ".venv", "Scripts", "python.exe"),
    path.join(process.cwd(), ".venv", "bin", "python"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return "python";
}

async function resolveAppUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL kosong. Isi .env.local dulu.");
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const res = await client.query("select value from settings where key = 'app_url'");
    const appUrl = (res.rows[0]?.value ?? "").trim().replace(/\/+$/, "");
    if (!appUrl) {
      throw new Error("Alamat web belum diisi. Isi di halaman Pengaturan web, atau set APP_URL di .env.local.");
    }
    return appUrl;
  } finally {
    await client.end();
  }
}

function runPy(args, timeout = 120000) {
  const py = pythonPath();
  const script = path.join(process.cwd(), "scripts", "mt5_sync.py");
  const run = spawnSync(py, [script, ...args], { encoding: "utf8", timeout });
  const out = (run.stdout ?? "").trim();
  if (!out) {
    const err = (run.stderr ?? "").trim().slice(-500);
    return { ok: false, error: err || "tidak ada output dari Python" };
  }
  try {
    return JSON.parse(out.split("\n").filter(Boolean).pop());
  } catch {
    return { ok: false, error: `output Python tidak terbaca: ${out.slice(0, 200)}` };
  }
}

let terminal = arg("terminal", process.env.MT5_TERMINAL || "");

// Tentukan terminal sekali di awal: pakai --terminal / MT5_TERMINAL, atau pilihan
// yang tersimpan di .mt5-terminal.json, atau tanya user kalau MT5 terbuka lebih dari satu.
async function pickTerminal() {
  if (terminal) return;
  try {
    const saved = JSON.parse(fs.readFileSync(choiceFile, "utf8"));
    if (saved?.terminal && fs.existsSync(saved.terminal)) {
      terminal = saved.terminal;
      return;
    }
  } catch {}
  const res = runPy(["--list"], 60000);
  const list = res.ok ? res.terminals ?? [] : [];
  if (list.length === 0) return; // biarkan Python pilih otomatis
  if (list.length === 1) {
    terminal = list[0].path;
    saveTerminal();
    return;
  }
  console.log("Ada beberapa MT5 terbuka. Pilih yang mau di-sync:");
  list.forEach((t, i) => {
    const info = [t.company, t.account ? `akun ${t.account}` : "akun ?", t.server]
      .filter(Boolean)
      .join(" · ");
    console.log(`  ${i + 1}. ${info} · ${t.path}`);
  });
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  for (;;) {
    const ans = (await rl.question(`Pilih nomor (1-${list.length}): `)).trim();
    const idx = Number(ans) - 1;
    if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
      terminal = list[idx].path;
      break;
    }
    console.log("Nomor tidak valid.");
  }
  rl.close();
  saveTerminal();
  console.log(`MT5 dipilih: ${terminal} (disimpan, tidak perlu ditanya lagi)`);
}

function saveTerminal() {
  try {
    fs.writeFileSync(choiceFile, JSON.stringify({ terminal }, null, 2));
  } catch {}
}

function readMt5(days) {
  const args = ["--days", String(days)];
  if (terminal) args.push("--terminal", terminal);
  if (account) args.push("--account", account);
  return runPy(args);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stamp() {
  return new Date().toLocaleTimeString("id-ID", { hour12: false });
}

await pickTerminal();
const appUrl = await resolveAppUrl();
const target = `${appUrl}/api/mt5/sync${secret ? `?secret=${encodeURIComponent(secret)}` : ""}`;
console.log(
  `[${stamp()}] watch MT5 mulai · ${target} · tiap ${intervalSec} detik · terminal ${terminal || "(otomatis)"}${account ? ` · akun ${account}` : ""} (Ctrl+C untuk stop)`,
);

let lastOpenTimes = new Map();
let lastSymbolsAt = 0;
let lastLogAt = 0;

for (;;) {
  try {
    const now = Date.now();
    // Perpanjang jendela riwayat kalau ada posisi lama yang masih terbuka,
    // supaya deal entry-nya tetap ikut terbaca saat posisi itu tutup.
    let days = baseDays;
    for (const openTime of lastOpenTimes.values()) {
      const openMs = Date.parse(openTime ?? "");
      if (!Number.isNaN(openMs)) {
        const d = Math.ceil((now - openMs) / 86400000) + 1;
        if (d > days) days = d;
      }
    }
    days = Math.min(days, 3650);

    const payload = readMt5(days);
    if (!payload.ok) {
      console.error(`[${stamp()}] MT5 belum siap: ${payload.error}`);
    } else {
      // Simpan daftar posisi terbuka walau pengiriman ke server gagal,
      // supaya jendela riwayat tetap cukup saat posisi itu tutup nanti.
      lastOpenTimes = new Map(
        (payload.open_positions ?? []).map((p) => [String(p.ticket), p.open_time]),
      );
      const sendSymbols = now - lastSymbolsAt >= 5 * 60 * 1000;
      const body = { ...payload, notify: true };
      if (!sendSymbols) body.symbols = [];

      const res = await fetch(target, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
      const text = await res.text();
      if (!res.ok) {
        console.error(`[${stamp()}] sync ditolak (${res.status}): ${text.slice(0, 200)}`);
      } else {
        if (sendSymbols && (payload.symbols?.length ?? 0) > 0) lastSymbolsAt = now;
        const summary = JSON.parse(text);
        const changed =
          summary.inserted || summary.updated || summary.updated_open || summary.opened || summary.closed;
        if (changed || now - lastLogAt >= 60000) {
          console.log(
            `[${stamp()}] ok · entry ${summary.opened ?? 0} baru · tutup ${summary.closed ?? 0} baru · ` +
              `diperbarui ${(summary.updated ?? 0) + (summary.updated_open ?? 0)} · ` +
              `${lastOpenTimes.size} posisi terbuka · akun ${payload.account ?? "-"}`,
          );
          lastLogAt = now;
        }
      }
    }
  } catch (e) {
    console.error(`[${stamp()}] error: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`);
  }
  await sleep(intervalSec * 1000);
}
