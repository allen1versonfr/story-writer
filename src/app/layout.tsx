import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/literata";
import "@fontsource-variable/literata/wght-italic.css";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { RoomDialog } from "@/components/RoomDialog";
import { SetupBanner } from "@/components/SetupBanner";
import { UpdateNotice } from "@/components/UpdateNotice";

export const metadata: Metadata = {
  title: { default: "Story Writer", template: "%s | Story Writer" },
  icons: { icon: "data:," },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="wordmark">
            Story Writer
          </Link>
          <Nav />
        </header>
        <SetupBanner />
        <UpdateNotice />
        <main>{children}</main>
        <RoomDialog />
      </body>
    </html>
  );
}
