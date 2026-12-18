import { listForwards, listNodes } from "@/lib/store";
import ForwardsView from "./ForwardsView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [f, n] = await Promise.all([listForwards(), listNodes()]);
  return <ForwardsView forwards={f} nodes={n} />;
}
