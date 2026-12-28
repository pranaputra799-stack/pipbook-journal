import fs from "node:fs";
import path from "node:path";
import { createCanvas, GlobalFonts, Image } from "@napi-rs/canvas";
import type { Trade } from "./types";
import { netPnl } from "./types";

const W = 1080;
const H = 1440;
const PAD = 64;
const FAMILY = "Poppins, sans-serif";

function publicFile(name: string) {
  return path.join(process.cwd(), "public", name);
}

let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  fontsReady = true;
  try {
    const dir = path.join(process.cwd(), "lib", "fonts");
    for (const file of fs.readdirSync(dir)) {
      if (/\.(ttf|otf)$/i.test(file)) GlobalFonts.registerFromPath(path.join(dir, file));
    }
  } catch (e) {
    console.error("font PnL gagal dimuat:", (e as Error).message);
  }
}

function loadImage(name: string): Image | null {
  try {
    const img = new Image();
    img.src = fs.readFileSync(publicFile(name));
    return img;
  } catch {
    return null;
  }
}

function tradeRoi(trade: Trade): number | null {
  if (!trade.open_price || !trade.close_price) return null;
  const diff =
    trade.direction === "buy"
      ? (trade.close_price - trade.open_price) / trade.open_price
      : (trade.open_price - trade.close_price) / trade.open_price;
  return diff * 100;
}

function pctText(roi: number) {
  return `${roi >= 0 ? "+" : ""}${roi.toFixed(2).replace(".", ",")}%`;
}

function moneyText(value: number, currency: string) {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const body = abs.toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sym = currency === "USD" ? "$" : "";
  return `${sign}${sym}${body}${currency === "USD" ? "" : " " + currency}`;
}

function priceText(value: number | null, digits: number) {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("id-ID", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fitFont(ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>, text: string, maxWidth: number, weight: number, size: number) {
  let s = size;
  while (s > 56) {
    ctx.font = `${weight} ${s}px ${FAMILY}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    s -= 2;
  }
  ctx.font = `${weight} ${s}px ${FAMILY}`;
}

function roundRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Gambar kartu PnL di server (versi bot Telegram dari kartu "Bagikan PnL"). */
export async function renderPnlCard(
  trade: Trade,
  currency = "USD",
  digits = 2,
  account?: string,
): Promise<Buffer> {
  ensureFonts();
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const v = netPnl(trade);
  const roi = tradeRoi(trade);
  const isProfit = v >= 0;
  const tone = isProfit ? "#3ddc8a" : "#f4685e";

  // Background gambar (profit/minus), fallback ke gradasi gelap.
  const bg = loadImage(isProfit ? "profit_pnl.jpg" : "minus_pnl.jpg");
  if (bg && bg.width > 0 && bg.height > 0) {
    const scale = Math.max(W / bg.width, H / bg.height);
    const bw = bg.width * scale;
    const bh = bg.height * scale;
    ctx.drawImage(bg, (W - bw) / 2, (H - bh) / 2, bw, bh);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#050810");
    grad.addColorStop(1, "#080b11");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // Lapisan gelap supaya teks selalu terbaca.
  ctx.fillStyle = "rgba(0,0,0,0.26)";
  ctx.fillRect(0, 0, W, H);
  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, "rgba(4,7,12,0.62)");
  shade.addColorStop(0.6, "rgba(4,7,12,0.22)");
  shade.addColorStop(1, "rgba(4,7,12,0.08)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  // Logo + nama brand.
  const logoTop = 44;
  const logoH = 68;
  let brandX = PAD;
  const logo = loadImage("logo-nexus-white.png");
  if (logo && logo.width > 0 && logo.height > 0) {
    const logoW = (logo.width / logo.height) * logoH;
    ctx.drawImage(logo, PAD, logoTop, logoW, logoH);
    brandX = PAD + logoW + 16;
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `700 30px ${FAMILY}`;
  ctx.fillText("Pipbook", brandX, logoTop + 41);

  // Simbol + badge arah.
  const symBaseline = 240;
  ctx.font = `800 66px ${FAMILY}`;
  ctx.fillStyle = "#f1f5fb";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillText(trade.symbol, PAD, symBaseline);
  const symW = ctx.measureText(trade.symbol).width;
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  const isBuy = trade.direction === "buy";
  const dirLabel = isBuy ? "Buy" : "Sell";
  const pillText = isBuy ? "#8fdcff" : "#ff9d8c";
  const pillBg = isBuy ? "rgba(125,211,252,0.16)" : "rgba(244,104,94,0.18)";
  const pillBorder = isBuy ? "rgba(125,211,252,0.55)" : "rgba(244,104,94,0.6)";
  ctx.font = `700 28px ${FAMILY}`;
  const pillPad = 22;
  const pillH = 54;
  const pillW = ctx.measureText(dirLabel).width + pillPad * 2;
  const pillX = Math.min(PAD + symW + 24, W - PAD - pillW);
  const pillY = symBaseline - 22 - pillH / 2 + 6;
  roundRect(ctx, pillX, pillY, pillW, pillH, 14);
  ctx.fillStyle = pillBg;
  ctx.fill();
  ctx.strokeStyle = pillBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = pillText;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(dirLabel, pillX + pillW / 2, pillY + pillH / 2 + 1);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // Angka PnL besar + ROI.
  const bigText = moneyText(v, currency);
  ctx.fillStyle = "#a9b6ca";
  ctx.font = `600 24px ${FAMILY}`;
  ctx.fillText("NET P/L", PAD, 330);
  fitFont(ctx, bigText, W - PAD * 2, 800, 116);
  ctx.fillStyle = tone;
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  ctx.fillText(bigText, PAD, 464);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.font = `700 34px ${FAMILY}`;
  ctx.fillStyle = roi === null ? "#a9b6ca" : roi >= 0 ? "#3ddc8a" : "#f4685e";
  ctx.fillText(roi === null ? "ROI —" : `ROI ${pctText(roi)}`, PAD, 540);

  // Harga buka & harga tutup.
  const rows: [string, string][] = [
    ["Harga buka", priceText(trade.open_price, digits)],
    ["Harga tutup", priceText(trade.close_price, digits)],
  ];
  let ry = 650;
  for (const [label, val] of rows) {
    ctx.shadowColor = "rgba(0,0,0,0.7)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.font = `500 34px ${FAMILY}`;
    ctx.fillStyle = "#dbe4f0";
    ctx.textAlign = "left";
    ctx.fillText(label, PAD, ry);
    ctx.font = `700 34px ${FAMILY}`;
    ctx.fillStyle = "#ffc266";
    ctx.fillText(val, PAD + 300, ry);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ry += 72;
  }

  // Footer.
  const footShade = ctx.createLinearGradient(0, H - 190, 0, H);
  footShade.addColorStop(0, "rgba(0,0,0,0)");
  footShade.addColorStop(1, "rgba(0,0,0,0.62)");
  ctx.fillStyle = footShade;
  ctx.fillRect(0, H - 190, W, 190);

  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PAD, H - 104);
  ctx.lineTo(W - PAD, H - 104);
  ctx.stroke();

  ctx.fillStyle = "rgba(236,243,252,0.86)";
  ctx.font = `500 22px ${FAMILY}`;
  ctx.textAlign = "left";
  ctx.fillText(account?.trim() ? account.trim() : "Pipbook · Jurnal Trading MT5", PAD, H - 58);
  ctx.textAlign = "right";
  ctx.fillText("© 2026 Nexus", W - PAD, H - 58);
  ctx.textAlign = "left";

  return canvas.encode("jpeg", 92);
}
