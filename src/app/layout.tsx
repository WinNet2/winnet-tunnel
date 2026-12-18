import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { UIProvider } from "@/components/ui";
import "./globals.css";

export const metadata: Metadata = {
  title: "WinNet Tunnel",
  description: "پنل مدیریت تانل معکوس Xray",
};

export const viewport: Viewport = { themeColor: "#060912", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-screen antialiased">
        <UIProvider>{children}</UIProvider>
      </body>
    </html>
  );
}
