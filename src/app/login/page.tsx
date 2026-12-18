import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentAdmin, hasAdmin } from "@/lib/auth";
import { getUiLang } from "@/lib/ui-lang";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  // A Server Action that sets the session cookie makes Next re-render this page.
  // Do not issue a second, unprefixed redirect during that action request; the
  // login form navigates to the secret panel path itself after the action returns.
  const isAction = !!(await headers()).get("next-action");
  if (!isAction && (await currentAdmin())) redirect("/");
  const [setup, lang] = await Promise.all([hasAdmin().then((has) => !has), getUiLang()]);
  return <LoginForm setup={setup} lang={lang} />;
}