import { redirect } from "next/navigation";
import { currentAdmin, hasAdmin } from "@/lib/auth";
import { getUiLang } from "@/lib/ui-lang";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentAdmin()) redirect("/");
  const [setup, lang] = await Promise.all([hasAdmin().then((has) => !has), getUiLang()]);
  return <LoginForm setup={setup} lang={lang} />;
}