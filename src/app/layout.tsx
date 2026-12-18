import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { UIProvider } from "@/components/ui";
import PwaBoot from "@/components/PwaBoot";
import { getUiLang } from "@/lib/ui-lang";
import { setServerLang } from "@/lib/i18n";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "WinNet Tunnel",
  description: "WinNet Tunnel — Xray reverse tunnel management panel",
  applicationName: "WinNet Tunnel",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "WinNet Tunnel", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = { themeColor: "#09090b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await getUiLang();
  setServerLang(lang);
  return (
    <html lang={lang} dir={lang === "fa" ? "rtl" : "ltr"} suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <UIProvider>{children}</UIProvider>
        <PwaBoot />
      </body>
    </html>
  );
}