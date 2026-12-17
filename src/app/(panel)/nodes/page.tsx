import { listNodes, nextSocksPort } from "@/lib/store";
import NodesView from "./NodesView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [nodes, next] = await Promise.all([listNodes(), nextSocksPort()]);
  return <NodesView nodes={nodes} nextPort={next} />;
}
