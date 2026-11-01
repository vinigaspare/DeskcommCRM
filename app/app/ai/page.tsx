import type { Metadata } from "next";
import { NavHub } from "@/components/shell/NavHub";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { modulosLigados } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";
import { hubSections } from "@/lib/navigation/registry";
import { interfaceNovaDaEmpresa } from "@/lib/nautilus/interface-nova-da-empresa";
import { reagruparHubDaIa } from "@/lib/nautilus/hub-da-ia";
import { TELAS_DA_INTERFACE_NOVA } from "@/lib/nautilus/menu-novo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Agente de IA" };

/**
 * Hub da área de IA.
 *
 * Substitui as abas que só apareciam para quem JÁ estava dentro de `/app/ai/*`:
 * Conhecimento, Credenciais, Uso, Casos e Alertas eram invisíveis de qualquer
 * outro lugar do sistema. Aqui as dez telas aparecem juntas, na jornada de quem
 * opera um agente — montar, ensinar, acompanhar.
 *
 * Passa `locale` (o padrão do `NavHub` é pt-BR): sem isso o hub inteiro ficava
 * em português mesmo com idioma=es — títulos, seções e descrições.
 */
export default async function AiHubPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  const idioma = user.idioma;
  const isPlatformAdmin = user.is_platform_admin && !user.support;
  const modulos = await modulosLigados(createAdminClient());

  // Nautilus (Etapa 9): com a interface nova o hub vira montar, acompanhar e um
  // "Avançado" recolhido. A tela Acompanhar só entra para quem vê a de uso.
  let secoesProntas: ReturnType<typeof reagruparHubDaIa> | undefined;
  if (activeOrg) {
    if (await interfaceNovaDaEmpresa(activeOrg.orgId)) {
      const secoes = hubSections("ia", isPlatformAdmin, activeOrg.role, activeOrg.interface_settings, modulos);
      const veUso = secoes.some((s) => s.items.some((d) => d.href === "/app/ai/usage"));
      const acompanhar = TELAS_DA_INTERFACE_NOVA.find((d) => d.href === "/app/ai/acompanhar") ?? null;
      secoesProntas = reagruparHubDaIa(secoes, veUso ? acompanhar : null);
    }
  }

  return (
    <NavHub
      secoesProntas={secoesProntas}
      group="ia"
      isPlatformAdmin={isPlatformAdmin}
      role={activeOrg?.role ?? null}
      interfaceSettings={activeOrg?.interface_settings}
      modulosLigados={modulos}
      title={traduzir("Agente de IA", idioma)}
      subtitle={traduzir(
        "Tudo que define quem atende por você — e como acompanhar o que ele faz.",
        idioma,
      )}
      locale={idioma}
    />
  );
}
