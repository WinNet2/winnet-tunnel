import { requireAdmin } from "@/lib/auth";
import { getSslInfo } from "@/lib/ssl";
import { getAccountSecurityAction } from "@/app/account-actions";
import AccountView from "./AccountView";

export const dynamic = "force-dynamic";

export default async function Page() {
  const a = await requireAdmin();
  const ssl = await getSslInfo();
  const sec = await getAccountSecurityAction();
  return <AccountView username={a.username} ssl={ssl} initialSecurity={sec.ok && sec.data ? sec.data : { admins: [], sessions: [], totpEnabled: false, selfId: a.id }} />;
}
