// Uji cepat web lokal: login, lalu buka semua halaman.
// Pakai: node --env-file=.env.local scripts/test-web.mjs
const base = process.env.TEST_BASE ?? "http://localhost:3000";
const pass = process.env.APP_PASSWORD ?? "";

const noAuth = await fetch(`${base}/`, { redirect: "manual" });
console.log("tanpa login /:", noAuth.status, noAuth.headers.get("location"));

const login = await fetch(`${base}/api/login`, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: `password=${encodeURIComponent(pass)}`,
  redirect: "manual",
});
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
console.log("login:", login.status, cookie ? "dapat cookie" : "TANPA COOKIE");

const pages = ["/", "/trades", "/jurnal", "/calendar", "/calendar?u=pct", "/import", "/settings", "/trades/1"];
for (const p of pages) {
  const res = await fetch(base + p, { headers: { cookie }, redirect: "manual" });
  const body = await res.text();
  const hit = body.includes("Pipbook");
  console.log(`${p} -> ${res.status}${hit ? "" : " (tanpa judul)"}`);
}

const tg = await fetch(`${base}/api/telegram`);
console.log("/api/telegram GET:", tg.status, await tg.text());

const bad = await fetch(`${base}/api/telegram?secret=salah`, { method: "POST" });
console.log("webhook secret salah:", bad.status);
