import { loadDashboard } from "@/lib/dashboard";
import { getConfig } from "@/lib/store";
import DashboardView from "./DashboardView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [data, cfg] = await Promise.all([loadDashboard(), getConfig()]);
  const hasDomain = Object.values(cfg.cdn.providers).some((p) => p.enabled && p.domain);
  return <DashboardView initial={data} hasDomain={hasDomain} fouOn={false} />;
}
