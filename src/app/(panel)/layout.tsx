import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/auth";
import { getConfig } from "@/lib/store";
import Shell from "@/components/Shell";
import { getUiLang } from "@/lib/ui-lang";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const cfg = await getConfig();
  const role = cfg.role === "iran" ? "Portal" : "Bridges";
  return { title: `WinNet Tunnel - ${role}` };
}

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const [admin, cfg, lang] = await Promise.all([requireAdmin(), getConfig(), getUiLang()]);
  return (
    <Shell role={cfg.role} username={admin.username} serverName={cfg.serverName} lang={lang}>
      {children}
    </Shell>
  );
}