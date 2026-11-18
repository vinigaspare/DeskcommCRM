import type { Metadata } from "next";
import { NavHub } from "@/components/shell/NavHub";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { modulosLigados } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";
import { IndiceDosAjustes } from "@/components/settings/IndiceDosAjustes";
import { NAV_DESTINATIONS } from "@/lib/navigation/registry";
import { destinosDaInterface } from "@/lib/navigation/interface";
import { carregarConfiguracaoGuiada } from "@/lib/nautilus/configuracao-guiada";
import { agruparAjustes } from "@/lib/nautilus/indice-de-ajustes";
import { secaoDoEndereco } from "@/lib/nautilus/menu-novo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Configurações" };

/**
 * Hub de Organização.
 *
 * A lista de cards que vivia aqui era uma segunda navegação escrita à mão, e
 * divergia do sidebar — Funis, Conexões e Audit Log apareciam como se fossem
 * configuração, quando são CRM, Canais e Análise. Agora o conteúdo vem do
 * registro, e o que sobra aqui é o que de fato é organização: sua conta, sua
 * empresa, e quem tem acesso ao quê.
 *
 * O card-ponte para "Canal oficial (Meta) e templates" que a `main` manteve
 * aqui NÃO foi perdido no merge — ele foi promovido. A ponte existia porque
 * conectar canal tinha duas respostas dependendo do WhatsApp, e quem já sabia
 * procurar em Configurações precisava continuar achando. Com o registro, o
 * grupo CANAIS fica visível no sidebar para todo admin e o ⌘K acha "canal
 * oficial" por nome — a pergunta passa a ter um lugar só, que é o que a ponte
 * tentava ensinar apontando para outro.
 */
export default async function SettingsHubPage({ searchParams }: { searchParams: Promise<{ secao?: string }> }) {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  const idioma = user.idioma;
  const isPlatformAdmin = user.is_platform_admin && !user.support;
  const modulos = await modulosLigados(createAdminClient());

  // Nautilus (Etapa 11): o índice em seis grupos com busca. Os destinos são os
  // MESMOS que o hub mostraria a este papel, mais Conexões.
  if (activeOrg) {
    const podeVer = new Set(
      destinosDaInterface(activeOrg.interface_settings, isPlatformAdmin, activeOrg.role, modulos).map((d) => d.href),
    );
    const visiveis = NAV_DESTINATIONS.filter(
      (d) => podeVer.has(d.href) && (d.group === "organizacao" || d.href === "/app/connections"),
    ).map((d) => d.href);
    const secao = secaoDoEndereco((await searchParams).secao);
    // O anel e o "Falta configurar" vêm da mesma lista da configuração guiada,
    // e só para quem pode abri-la. Leitura que falha não vira pendência falsa:
    // o cartão some.
    const guiada = visiveis.includes("/app/settings/configuracao-guiada")
      ? await carregarConfiguracaoGuiada(createAdminClient(), activeOrg.orgId)
      : null;
    const progresso = guiada
      ? {
          feitos: guiada.feitos,
          total: guiada.total,
          pendentes: guiada.itens
            .filter((i) => !i.feito)
            .sort((a, b) => Number(b.essencial) - Number(a.essencial))
            .slice(0, 2)
            .map((i) => ({ id: i.id, titulo: i.titulo, detalhe: i.detalhe, onde: i.onde })),
        }
      : null;
    // O valor atual de cada linha, só o que esta página já conhece.
    const valores: Record<string, string> = {};
    if (user.full_name) valores["/app/settings/profile"] = user.full_name;
    if (activeOrg.name && activeOrg.name !== "—") valores["/app/settings/tenant"] = activeOrg.name;
    return (
      // Base E (Etapa 9): o título "Ajustes" é da casca; o índice começa na busca.
      <div className="flex h-full flex-col gap-6">
        <h2 className="sr-only">{traduzir("Configurações", idioma)}</h2>
        <IndiceDosAjustes grupos={agruparAjustes(visiveis)} secao={secao} valores={valores} progresso={progresso} />
      </div>
    );
  }

  return (
    <NavHub
      group="organizacao"
      isPlatformAdmin={isPlatformAdmin}
      role={null}
      interfaceSettings={undefined}
      // A porta do banco externo mora neste hub, e só existe com o módulo ligado.
      modulosLigados={modulos}
      semTitulo
      emLista
      title={traduzir("Configurações", idioma)}
      subtitle={traduzir("Sua conta, os dados da empresa e quem tem acesso ao quê.", idioma)}
      locale={idioma}
    />
  );
}
