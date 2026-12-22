"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb, getSetting, setSetting } from "@/lib/db";
import { insertTrade, getTrade } from "@/lib/trades";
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

  insertTrade({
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

  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
  redirect("/trades?ok=Trade%20tersimpan");
}

export async function saveReview(fd: FormData) {
  const id = Number(str(fd, "id"));
  if (!getTrade(id)) redirect("/trades");
  getDb()
    .prepare(
      `UPDATE trades SET setup = ?, session = ?, emotion = ?, rating = ?, plan_followed = ?, mistakes = ?, notes = ?, screenshot = ? WHERE id = ?`,
    )
    .run(
      str(fd, "setup") || null,
      str(fd, "session") || null,
      str(fd, "emotion") || null,
      numOrNull(fd, "rating"),
      str(fd, "plan_followed") === "yes" ? 1 : str(fd, "plan_followed") === "no" ? 0 : null,
      str(fd, "mistakes") || null,
      str(fd, "notes") || null,
      str(fd, "screenshot") || null,
      id,
    );
  revalidatePath(`/trades/${id}`);
  revalidatePath("/");
  redirect(`/trades/${id}?ok=Review%20disimpan`);
}

export async function deleteTrade(fd: FormData) {
  const id = Number(str(fd, "id"));
  getDb().prepare("DELETE FROM trades WHERE id = ?").run(id);
  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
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

  const existing = new Set(
    (getDb().prepare("SELECT ticket FROM trades WHERE ticket IS NOT NULL").all() as {
      ticket: string;
    }[]).map((r) => r.ticket),
  );

  let added = 0;
  let duplicate = 0;
  for (const t of result.trades) {
    if (t.ticket && existing.has(t.ticket)) {
      duplicate++;
      continue;
    }
    insertTrade({ ...t, account: t.account ?? account });
    if (t.ticket) existing.add(t.ticket);
    added++;
  }

  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
  const msg = `Import selesai: ${added} trade ditambah, ${duplicate} duplikat dilewati, ${result.skipped} baris bukan trade.`;
  redirect(`/import?ok=${encodeURIComponent(msg)}`);
}

export async function syncNow() {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(".venv/Scripts/python.exe", ["scripts/mt5_sync.py"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 180000,
    windowsHide: true,
  });

  revalidatePath("/");
  revalidatePath("/trades");
  revalidatePath("/calendar");
  revalidatePath("/import");

  const line = (result.stdout ?? "")
    .split("\n")
    .reverse()
    .find((l) => l.trim().startsWith("{"));
  if (!line) {
    const err = (result.stderr ?? "").trim().split("\n").slice(-3).join(" ");
    redirect(`/import?err=${encodeURIComponent("Sync gagal: " + (err || "tidak ada output"))}`);
  }
  let parsed: { ok?: boolean; error?: string; added?: number; updated?: number; account?: string } = {};
  try {
    parsed = JSON.parse(line);
  } catch {
    redirect(`/import?err=${encodeURIComponent("Output sync tidak terbaca")}`);
  }
  if (!parsed.ok) {
    redirect(`/import?err=${encodeURIComponent(parsed.error ?? "Sync gagal")}`);
  }
  redirect(
    `/import?ok=${encodeURIComponent(
      `Sync selesai akun ${parsed.account}: ${parsed.added} trade baru, ${parsed.updated} diperbarui.`,
    )}`,
  );
}

export async function saveSettings(fd: FormData) {
  setSetting("initial_balance", String(numOr(fd, "initial_balance", 0)));
  setSetting("currency", str(fd, "currency") || "USD");
  setSetting("account_label", str(fd, "account_label"));
  setSetting("telegram_token", str(fd, "telegram_token"));
  setSetting("app_url", str(fd, "app_url"));
  revalidatePath("/");
  revalidatePath("/settings");
  redirect("/settings?ok=Pengaturan%20disimpan");
}

export async function currentSettings() {
  return {
    initialBalance: Number(getSetting("initial_balance", "0")) || 0,
    currency: getSetting("currency", "USD") || "USD",
    accountLabel: getSetting("account_label", ""),
  };
}
