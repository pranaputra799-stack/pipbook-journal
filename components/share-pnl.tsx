"use client";

import { useState } from "react";
import type { Trade } from "@/lib/types";

type Props = {
  trade: Trade;
  currency?: string;
  digits?: number;
  account?: string;
};

type Mode = "usd" | "pct" | "both";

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

function money(value: number, currency: string) {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const body = abs.toLocaleString("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sym = currency === "USD" ? "$" : "";
  return `${sign}${sym}${body}${currency === "USD" ? "" : " " + currency}`;
}

function price(value: number | null, digits: number) {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("id-ID", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#050810");
  grad.addColorStop(0.45, "#0a0f1a");
  grad.addColorStop(1, "#080b11");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  function nebula(x: number, y: number, r: number, color: string) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  nebula(W * 0.72, H * 0.32, 280, "rgba(120,80,200,0.20)");
  nebula(W * 0.22, H * 0.58, 240, "rgba(60,120,220,0.16)");
  nebula(W * 0.48, H * 0.78, 300, "rgba(180,100,200,0.14)");

  ctx.fillStyle = "#ffffff";
  for (let i = 0; i < 200; i++) {
    const x = Math.random() * W;
    const y = Math.random() * H * 0.88;
    const s = Math.random() * 1.6 + 0.3;
    ctx.globalAlpha = Math.random() * 0.7 + 0.3;
    ctx.fillRect(x, y, s, s);
  }
  ctx.globalAlpha = 1;

  const moonGrad = ctx.createLinearGradient(0, H * 0.78, 0, H);
  moonGrad.addColorStop(0, "#2a1f3d");
  moonGrad.addColorStop(1, "#0f0a1a");
  ctx.fillStyle = moonGrad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, H * 0.82);
  ctx.quadraticCurveTo(W * 0.5, H * 0.72, W, H * 0.82);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
}

/** Kecilkan ukuran font sampai teks muat di lebar yang tersedia. */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  weight: number,
  size: number,
  family = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  min = 28,
) {
  let s = size;
  while (s > min) {
    ctx.font = `${weight} ${s}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    s -= 2;
  }
  ctx.font = `${weight} ${s}px ${family}`;
  return s;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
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

async function renderCard(
  trade: Trade,
  currency: string,
  digits: number,
  mode: Mode,
  account?: string,
) {
  const W = 1080;
  const H = 1440;
  const PAD = 64;
  const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const v = trade.profit + (trade.commission ?? 0) + (trade.swap ?? 0);
  const roi = tradeRoi(trade);
  const isProfit = mode === "pct" && roi !== null ? roi >= 0 : v >= 0;
  const tone = isProfit ? "#3ddc8a" : "#f4685e";

  // Background
  let bgLoaded = false;
  try {
    const bg = await loadImage(isProfit ? "/profit_pnl.jpg" : "/minus_pnl.jpg");
    const scale = Math.max(W / bg.width, H / bg.height);
    const bw = bg.width * scale;
    const bh = bg.height * scale;
    ctx.drawImage(bg, (W - bw) / 2, (H - bh) / 2, bw, bh);
    bgLoaded = true;
  } catch {
    // fallback
  }
  if (!bgLoaded) drawBackground(ctx, W, H);

  // Dark overlay supaya teks selalu terbaca
  ctx.fillStyle = "rgba(0,0,0,0.26)";
  ctx.fillRect(0, 0, W, H);
  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, "rgba(4,7,12,0.62)");
  shade.addColorStop(0.6, "rgba(4,7,12,0.22)");
  shade.addColorStop(1, "rgba(4,7,12,0.08)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  // ===== Logo (pojok kiri atas, ruang sendiri, tidak tertimpa teks) =====
  const logoTop = 44;
  const logoH = 68;
  let brandX = PAD;
  try {
    const logo = await loadImage("/logo-nexus-white.png");
    const logoW = (logo.width / logo.height) * logoH;
    ctx.drawImage(logo, PAD, logoTop, logoW, logoH);
    brandX = PAD + logoW + 16;
  } catch {
    // ignore
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = `700 30px ${SANS}`;
  ctx.fillText("Pipbook", brandX, logoTop + 41);

  // ===== Symbol + badge arah =====
  const symBaseline = 240;
  const symSize = 66;
  ctx.font = `800 ${symSize}px ${SANS}`;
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
  ctx.font = `700 28px ${SANS}`;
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

  // ===== Label + angka PnL besar =====
  const bigText =
    mode === "pct" ? (roi === null ? "—" : pctText(roi)) : money(v, currency);
  const bigLabel = mode === "pct" ? "ROI" : "NET P/L";
  ctx.fillStyle = "#a9b6ca";
  ctx.font = `600 24px ${SANS}`;
  const prevSpacing = ctx.letterSpacing;
  ctx.letterSpacing = "2px";
  ctx.fillText(bigLabel, PAD, 330);
  ctx.letterSpacing = prevSpacing;

  fitFont(ctx, bigText, W - PAD * 2, 800, 116, SANS, 56);
  ctx.fillStyle = tone;
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  ctx.fillText(bigText, PAD, 464);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Mode "keduanya": persentase ROI di bawah angka utama
  if (mode === "both") {
    ctx.font = `700 34px ${SANS}`;
    ctx.fillStyle = roi === null ? "#a9b6ca" : (roi >= 0 ? "#3ddc8a" : "#f4685e");
    ctx.fillText(roi === null ? "ROI —" : `ROI ${pctText(roi)}`, PAD, 540);
  }

  // ===== Keterangan di bawah PnL: hanya harga buka & harga tutup =====
  const rows: [string, string][] = [
    ["Harga buka", price(trade.open_price, digits)],
    ["Harga tutup", price(trade.close_price, digits)],
  ];
  let ry = mode === "both" ? 650 : 570;
  for (const [label, val] of rows) {
    ctx.shadowColor = "rgba(0,0,0,0.7)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.font = `500 34px ${SANS}`;
    ctx.fillStyle = "#dbe4f0";
    ctx.textAlign = "left";
    ctx.fillText(label, PAD, ry);

    // Nilai didekatkan ke label (tidak ditarik ke kanan jauh)
    ctx.font = `700 34px ${SANS}`;
    ctx.fillStyle = "#ffc266";
    ctx.fillText(val, PAD + 300, ry);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ry += 72;
  }

  // ===== Footer kecil =====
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
  ctx.font = `500 22px ${SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(account?.trim() ? account.trim() : "Pipbook · Jurnal Trading MT5", PAD, H - 58);
  ctx.textAlign = "right";
  ctx.fillText("© 2026 Nexus", W - PAD, H - 58);
  ctx.textAlign = "left";

  return canvas;
}

const MODES: { id: Mode; label: string; title: string }[] = [
  { id: "usd", label: "$", title: "Tampilkan PnL dalam dollar" },
  { id: "pct", label: "%", title: "Tampilkan PnL dalam persen" },
  { id: "both", label: "Keduanya", title: "Tampilkan dollar dan persen" },
];

export default function SharePnlButton({ trade, currency = "USD", digits = 2, account }: Props) {
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>("both");

  async function generate() {
    setBusy(true);
    try {
      const canvas = await renderCard(trade, currency, digits, mode, account);
      if (!canvas) return;
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], `pnl-${trade.symbol}-${trade.id}.png`, {
          type: "image/png",
        });
        // Di HP pakai share sheet bawaan (bisa simpan ke galeri);
        // di desktop langsung unduh file PNG.
        const isMobile =
          typeof navigator !== "undefined" &&
          /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
        if (
          isMobile &&
          typeof navigator !== "undefined" &&
          typeof navigator.share === "function" &&
          typeof navigator.canShare === "function" &&
          navigator.canShare({ files: [file] })
        ) {
          try {
            await navigator.share({ files: [file], title: `PnL ${trade.symbol}` });
          } catch {
            // user cancelled
          }
        } else {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = file.name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        }
      }, "image/png");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="share-pnl">
      <div className="share-seg" role="group" aria-label="Format PnL pada gambar">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={mode === m.id ? "on" : ""}
            title={m.title}
            aria-pressed={mode === m.id}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <button className="btn" type="button" onClick={generate} disabled={busy}>
        {busy ? "Membuat..." : "Bagikan PnL"}
      </button>
    </div>
  );
}
