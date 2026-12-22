// Server Telegram tiruan untuk uji bot tanpa internet.
// Pakai: node scripts/mock-telegram.mjs  (dengar di port 4010)
import http from "node:http";
import sharp from "sharp";

const PNG = await sharp({
  create: { width: 1400, height: 800, channels: 3, background: { r: 16, g: 23, b: 36 } },
})
  .composite([
    {
      input: Buffer.from(
        `<svg width="1400" height="800"><polyline points="0,600 200,500 400,560 600,380 800,420 1000,260 1200,300 1400,180" fill="none" stroke="#35d07f" stroke-width="8"/></svg>`,
      ),
    },
  ])
  .png()
  .toBuffer();

const log = [];

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const method = url.pathname.split("/").pop();

  if (url.pathname.includes("/file/")) {
    res.writeHead(200, { "content-type": "image/png" });
    res.end(PNG);
    return;
  }

  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    let params = {};
    try {
      params = body ? JSON.parse(body) : {};
    } catch {
      params = Object.fromEntries(new URLSearchParams(body));
    }
    log.push({ method, text: params.text ?? params.callback_query_id ?? "" });
    const json = { ok: true, result: {} };
    if (method === "getFile") json.result = { file_path: "photos/chart.png" };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(json));
  });
});

server.listen(4010, () => console.log("mock telegram di :4010"));
process.on("SIGTERM", () => server.close());
