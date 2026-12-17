import { requireAdmin } from "@/lib/auth";
import { getSslInfo } from "@/lib/ssl";
import AccountView from "./AccountView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const a = await requireAdmin();
  const ssl = await getSslInfo();
  return <AccountView username={a.username} ssl={ssl} />;
}
