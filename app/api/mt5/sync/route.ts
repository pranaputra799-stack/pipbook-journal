import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { query, queryOne } from "@/lib/db";
import { notifySyncClosed, notifySyncEntry } from "@/lib/bot";
import type { Trade } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type SyncItem = {
  ticket: string | number;
  symbol: string;
  direction: "buy" | "sell";
  volume: number;
  open_price: number | null;
  close_price?: number | null;
  sl?: number | null;
  tp?: number | null;
  open_time?: string | null;
  close_time?: string | null;
  commission?: number;
  swap?: number;
  profit?: number;
};

type SymbolSpec = {
  name: string;
  digits: number | null;
  tick_size: number | null;
  tick_value: number | null;
  contract_size: number | null;
  volume_min: number | null;
  volume_step: number | null;
  currency_profit: string | null;
  updated_at: string | null;
};

type Payload = {
  ok?: boolean;
  error?: string;
  account?: string | null;
  company?: string | null;
  balance?: number | null;
  currency?: string | null;
  positions?: SyncItem[];
  open_positions?: SyncItem[];
  symbols?: SymbolSpec[];
  synced_at?: string;
  notify?: boolean;
};

async function findExisting(ticket: string, account: string | null) {
  return queryOne<{ id: number; source: string; close_price: number | null }>(
    `select id, source, close_price from trades
     where ticket = $1 and (account = $2 or account is null)
     order by (account = $2) desc nulls last, id asc
     limit 1`,
    [ticket, account],
  );
}

async function setIfEmpty(key: string, value: string) {
  if (!value) return;
  await query(
    `insert into settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value
     where settings.value = ''`,
    [key, value],
  );
}

async function upsertSetting(key: string, value: string) {
  await query(
    `insert into settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const secret = process.env.SYNC_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (secret && url.searchParams.get("secret") !== secret) {
    return new NextResponse("forbidden", { status: 403 });
  }

  let payload: Payload;
  try {
    payload = (await req.json()) as Payload;
  } catch {
    return new NextResponse("bad request", { status: 400 });
  }
  if (payload.ok === false) {
    return NextResponse.json({ ok: false, error: payload.error ?? "sync gagal" }, { status: 400 });
  }

  const account = payload.account ?? null;
  const notify = payload.notify !== false;
  const nowIso = new Date().toISOString().slice(0, 19);
  let inserted = 0;
  let updated = 0;
  let updatedOpen = 0;
  let opened = 0;
  let closed = 0;

  // 1. Posisi yang masih terbuka: simpan sebagai trade terbuka (close_price null).
  for (const p of payload.open_positions ?? []) {
    const ticket = String(p.ticket ?? "");
    if (!ticket || !p.symbol) continue;
    const openTime = p.open_time ?? nowIso;
    const direction = p.direction === "sell" ? "sell" : "buy";
    const found = await findExisting(ticket, account);

    if (!found) {
      const row = await queryOne<Trade>(
        `insert into trades (ticket, account, symbol, direction, volume, open_price, close_price,
           sl, tp, open_time, close_time, commission, swap, profit, source, created_at)
         values ($1,$2,$3,$4,$5,$6,null,$7,$8,$9,$10,0,0,0,'sync',$11)
         returning *`,
        [
          ticket,
          account,
          p.symbol,
          direction,
          p.volume ?? 0,
          p.open_price ?? null,
          p.sl ?? null,
          p.tp ?? null,
          openTime,
          openTime,
          nowIso,
        ],
      );
      inserted++;
      opened++;
      if (notify && row) {
        try {
          await notifySyncEntry(row);
        } catch (e) {
          console.error("notif entry gagal:", (e as Error).message);
        }
      }
    } else if (found.source === "sync" && (found.close_price === null || found.close_price === undefined)) {
      // Perbarui data pasar posisi terbuka; catatan jurnal pengguna tidak disentuh.
      await query(
        `update trades set symbol=$1, direction=$2, volume=$3, open_price=$4, sl=$5, tp=$6,
           open_time=$7, account=coalesce(account,$8)
         where id=$9`,
        [
          p.symbol,
          direction,
          p.volume ?? 0,
          p.open_price ?? null,
          p.sl ?? null,
          p.tp ?? null,
          openTime,
          account,
          found.id,
        ],
      );
      updatedOpen++;
    }
  }

  // 2. Posisi yang sudah tutup: isi/perbarui baris yang sama.
  for (const p of payload.positions ?? []) {
    const ticket = String(p.ticket ?? "");
    if (!ticket || !p.symbol) continue;
    const direction = p.direction === "sell" ? "sell" : "buy";
    const fields = [
      p.symbol,
      direction,
      p.volume ?? 0,
      p.open_price ?? null,
      p.close_price ?? null,
      p.sl ?? null,
      p.tp ?? null,
      p.open_time ?? null,
      p.close_time ?? nowIso,
      p.commission ?? 0,
      p.swap ?? 0,
      p.profit ?? 0,
    ];
    const found = await findExisting(ticket, account);

    if (!found) {
      const row = await queryOne<Trade>(
        `insert into trades (ticket, account, symbol, direction, volume, open_price, close_price,
           sl, tp, open_time, close_time, commission, swap, profit, source, created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'sync',$15)
         returning *`,
        [ticket, account, ...fields, nowIso],
      );
      inserted++;
      closed++;
      if (notify && row) {
        try {
          await notifySyncClosed(row);
        } catch (e) {
          console.error("notif tutup gagal:", (e as Error).message);
        }
      }
    } else if (found.source === "sync") {
      const wasOpen = found.close_price === null || found.close_price === undefined;
      const row = await queryOne<Trade>(
        `update trades set symbol=$1, direction=$2, volume=$3, open_price=$4, close_price=$5,
           sl=$6, tp=$7, open_time=$8, close_time=$9, commission=$10, swap=$11, profit=$12,
           account=coalesce(account, $13)
         where id=$14 returning *`,
        [...fields, account, found.id],
      );
      updated++;
      if (wasOpen) {
        closed++;
        if (notify && row) {
          try {
            await notifySyncClosed(row);
          } catch (e) {
            console.error("notif tutup gagal:", (e as Error).message);
          }
        }
      }
    }
  }

  // 3. Spesifikasi simbol (dikirim berkala oleh watcher, bukan tiap tick).
  let symbols = 0;
  for (const s of payload.symbols ?? []) {
    if (!s?.name) continue;
    await query(
      `insert into symbols (name, digits, tick_size, tick_value, contract_size, volume_min,
         volume_step, currency_profit, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (name) do update set digits=excluded.digits, tick_size=excluded.tick_size,
         tick_value=excluded.tick_value, contract_size=excluded.contract_size,
         volume_min=excluded.volume_min, volume_step=excluded.volume_step,
         currency_profit=excluded.currency_profit, updated_at=excluded.updated_at`,
      [
        s.name,
        s.digits,
        s.tick_size,
        s.tick_value,
        s.contract_size,
        s.volume_min,
        s.volume_step,
        s.currency_profit,
        s.updated_at ?? payload.synced_at ?? nowIso,
      ],
    );
    symbols++;
  }

  // 4. Setting akun. Pengaturan yang sudah diisi pengguna tidak ditimpa.
  const syncTime = payload.synced_at ?? nowIso;
  await upsertSetting("last_sync", syncTime);
  await upsertSetting("sync_done", syncTime);
  if (payload.account) await upsertSetting("account", String(payload.account));
  await setIfEmpty("currency", payload.currency || "USD");
  await setIfEmpty("account_label", `${payload.company ?? ""} ${payload.account ?? ""}`.trim());
  if (payload.balance) await setIfEmpty("initial_balance", String(payload.balance));

  if (inserted > 0 || updated > 0 || updatedOpen > 0) revalidateTag("trades");
  if (symbols > 0) revalidateTag("symbols");
  revalidateTag("settings");

  return NextResponse.json({
    ok: true,
    inserted,
    updated,
    updated_open: updatedOpen,
    opened,
    closed,
    symbols,
  });
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "pipbook mt5 sync" });
}
