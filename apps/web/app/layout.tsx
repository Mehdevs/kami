import type { Metadata, Viewport } from "next";
import { Shippori_Mincho, Zen_Kaku_Gothic_New } from "next/font/google";
import { Toaster } from "@/components/client/toast";
import "./globals.css";

export const dynamic = "force-dynamic";

const mincho = Shippori_Mincho({ weight: ["700", "800"], subsets: ["latin"], variable: "--font-mincho", display: "swap" });
const zen = Zen_Kaku_Gothic_New({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-zen", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Kami — Dashboard", template: "%s · Kami" },
  description: "Dashboard de gestion du bot Discord Kami",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#141210",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${mincho.variable} ${zen.variable}`}>
      <body className="min-h-dvh">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
