"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Dashboard", ico: "◧" },
  { href: "/trades", label: "Trade", ico: "⇅" },
  { href: "/jurnal", label: "Jurnal", ico: "✎" },
  { href: "/futures", label: "Futures", ico: "◈" },
  { href: "/cfd", label: "CFD", ico: "◉" },
  { href: "/squad", label: "Squad", ico: "◍" },
  { href: "/instant", label: "Instant Funding", ico: "◎" },
  { href: "/calendar", label: "Kalender", ico: "▦" },
  { href: "/import", label: "Import MT5", ico: "⤓" },
  { href: "/settings", label: "Pengaturan", ico: "⚙" },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav">
      {items.map((it) => {
        const active =
          it.href === "/" ? pathname === "/" : pathname.startsWith(it.href);
        return (
          <Link key={it.href} href={it.href} className={active ? "active" : ""}>
            <span className="ico">{it.ico}</span>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
