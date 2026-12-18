import { getSetting, setSetting } from "./store";
import { exitValue, type RoutingRule } from "./routing";

export async function getRouting(): Promise<RoutingRule[]> {
  const r = await getSetting<{ rules?: RoutingRule[] }>("routing", {});
  return Array.isArray(r.rules) ? r.rules : [];
}

export async function saveRouting(rules: RoutingRule[]) {
  await setSetting("routing", { rules });
}

/** وقتی یک خروجی حذف می‌شود، قانون‌هایی که به آن اشاره می‌کنند پاک می‌شوند. */
export async function dropExitRules(id: string) {
  const rules = await getRouting();
  await saveRouting(rules.filter((r) => r.outbound !== exitValue(id)));
}
