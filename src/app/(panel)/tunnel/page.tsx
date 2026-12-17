import { getConfig } from "@/lib/store";
import TunnelView from "./TunnelView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const cfg = await getConfig();
  return <TunnelView initial={cfg} />;
}
