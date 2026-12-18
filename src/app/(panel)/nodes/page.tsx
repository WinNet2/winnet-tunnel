import { listNodes, nextSocksPort, trafficTotals } from "@/lib/store";
import NodesView from "./NodesView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [nodes, next, traffic] = await Promise.all([listNodes(), nextSocksPort(), trafficTotals()]);
  return <NodesView nodes={nodes} nextPort={next} traffic={traffic} />;
}
