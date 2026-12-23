"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const places = [
  { href: "/", label: "Chats", match: /^\/($|stories)/ },
  { href: "/characters", label: "Characters", match: /^\/characters/ },
  { href: "/vault", label: "Vault", match: /^\/(vault|prompts|styles|world)/ },
  { href: "/rules", label: "Rules", match: /^\/rules/ },
  { href: "/settings", label: "Settings", match: /^\/settings/ },
];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main">
      {places.map(({ href, label, match }) => (
        <Link key={href} href={href} aria-current={match.test(path) ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
