import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/auth";
import { getConfig } from "@/lib/store";
import Shell from "@/components/Shell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const cfg = await getConfig();
  const role = cfg.role === "iran" ? "Portal" : "Bridges";
  return { title: `WinNet Tunnel - ${role}` };
}

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdmin();
  const cfg = await getConfig();
  return (
    <Shell role={cfg.role} username={admin.username} serverName={cfg.serverName}>
      {children}
    </Shell>
  );
}
