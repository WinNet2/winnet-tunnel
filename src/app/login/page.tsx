import { redirect } from "next/navigation";
import { currentAdmin, hasAdmin } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentAdmin()) redirect("/");
  const setup = !(await hasAdmin());
  return <LoginForm setup={setup} />;
}
