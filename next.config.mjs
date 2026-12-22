/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["pg", "sharp"],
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
