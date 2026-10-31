import { redirect } from "next/navigation";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { interfaceNovaLigada } from "@/lib/nautilus/interface-nova";
import { homeDaInterface } from "@/lib/navigation/interface";
import { createClient } from "@/lib/supabase/server";
export default async function AppHome() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  // Nautilus (Etapa 5): com a interface nova ligada, a casa é a tela Início.
  if (org) {
    const supabase = await createClient();
    const { data } = await supabase.from("organizations").select("settings").eq("id", org.orgId).maybeSingle();
    if (interfaceNovaLigada(data?.settings)) redirect("/app/inicio");
  }
  redirect(
    homeDaInterface(
      org?.interface_settings,
      user.is_platform_admin && !user.support,
      org?.role ?? null,
    ),
  );
}
