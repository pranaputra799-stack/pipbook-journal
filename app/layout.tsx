import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/nav";

export const metadata: Metadata = {
  title: "Pipbook — Jurnal Trading MT5",
  description:
    "Pipbook: jurnal trading MT5 dengan sync sekali, isi harian lewat bot Telegram, statistik, kalender P/L, dan review trade.",
};

export const viewport: Viewport = {
  themeColor: "#080b11",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <div className="brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="brand-logo" src="/logo-nexus-white.png" alt="Pipbook" />
              <div className="brand-text">
                <span className="brand-name">Pipbook</span>
                <small>Jurnal trading MT5</small>
              </div>
            </div>
            <Nav />
            <div className="sidebar-foot">
              Data di Supabase ·{" "}
              <a href="/api/logout" style={{ textDecoration: "underline" }}>
                Keluar
              </a>
            </div>
          </aside>
          <main className="main">{children}</main>
        </div>
      </body>
    </html>
  );
}
