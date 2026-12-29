/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pg", "sharp", "@napi-rs/canvas"],
  // File yang dibaca saat runtime oleh pembuat kartu PnL di bot.
  outputFileTracingIncludes: {
    "/api/telegram": [
      "./lib/fonts/**",
      "./public/profit_pnl.jpg",
      "./public/minus_pnl.jpg",
      "./public/logo-nexus-white.png",
    ],
    "/api/mt5/sync": [
      "./lib/fonts/**",
      "./public/profit_pnl.jpg",
      "./public/minus_pnl.jpg",
      "./public/logo-nexus-white.png",
    ],
  },
  poweredByHeader: false,
  experimental: {
    // Simpan hasil navigasi di cache router browser sebentar,
    // jadi pindah tab terasa instan tanpa fetch ulang tiap klik.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
};

export default nextConfig;
