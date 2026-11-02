import { redirect } from "next/navigation";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { homeDaInterface } from "@/lib/navigation/interface";
export default async function AppHome() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  // Nautilus (Etapa 5): a casa de quem tem empresa é a tela Início.
  if (org) redirect("/app/inicio");
  // Sem empresa (o admin da plataforma): a régua de sempre.
  redirect(homeDaInterface(undefined, user.is_platform_admin && !user.support, null));
}
