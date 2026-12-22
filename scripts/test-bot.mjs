// Uji bot webhook lokal dengan server Telegram tiruan.
// Jalankan: node --env-file=.env.local scripts/test-bot.mjs
import pg from "pg";

const base = process.env.TEST_BASE ?? "http://localhost:3000";
const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();

const CHAT = 777001;
await db.query("delete from bot_sessions where chat_id = $1", [String(CHAT)]);
await db.query("delete from settings where key in ('telegram_chat_id','telegram_token')");
await db.query("insert into settings (key, value) values ('telegram_token','TEST') on conflict (key) do update set value='TEST'");
await db.query(
  "insert into settings (key, value) values ('app_url','http://localhost:3000') on conflict (key) do update set value='http://localhost:3000'",
);

let updateId = 7000;
async function send(payload) {
  updateId++;
  const res = await fetch(`${base}/api/telegram${secret ? `?secret=${secret}` : ""}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ update_id: updateId, ...payload }),
  });
  if (!res.ok) throw new Error(`webhook ${res.status}`);
}

const msg = (body) => ({ message: { message_id: updateId + 1, chat: { id: CHAT }, ...body } });
const cb = (data) => ({ callback_query: { id: `cb${updateId}`, data, message: { message_id: 1, chat: { id: CHAT } } } });

await send(msg({ text: "/start" }));
await send(
  msg({
    photo: [
      { file_id: "small", width: 320, height: 200 },
      { file_id: "big", width: 1280, height: 800 },
    ],
    caption: "Breakout M15",
  }),
);
for (const data of ["symbol:XAUUSDc", "dir:buy", "status:closed"]) await send(cb(data));
await send(msg({ text: "2640.50" }));
await send(msg({ text: "2650.10" }));
await send(msg({ text: "0.01" }));
for (const data of ["setup:Breakout", "emo:Tenang", "plan:yes", "notes:__skip__", "final:save"]) {
  await send(cb(data));
}

const row = await db.query(
  "select id, symbol, direction, profit, volume, emotion, setup, plan_followed, screenshot from trades where source='telegram' order by id desc limit 1",
);
console.log("trade tersimpan:", row.rows[0]);

const sesi = await db.query("select count(*)::int as n from bot_sessions");
console.log("sesi tersisa:", sesi.rows[0].n);

if (row.rows[0]?.screenshot) {
  const img = await fetch(row.rows[0].screenshot);
  console.log("foto:", img.status, img.headers.get("content-type"), img.headers.get("content-length"), "byte");
}

// bersihkan hasil uji
if (row.rows[0]) await db.query("delete from trades where id = $1", [row.rows[0].id]);
await db.query("delete from bot_sessions where chat_id = $1", [String(CHAT)]);
await db.query("delete from settings where key in ('telegram_chat_id','telegram_token')");
await db.end();
console.log("bersih");
