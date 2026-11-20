import Link from "next/link";
import { redirect } from "next/navigation";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { WhatsappLogo } from "@/lib/ui/icons";

import { podeAdministrarEmpresa } from "@/lib/auth/pode-administrar-empresa";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { createClient } from "@/lib/supabase/server";
import { FileiraDeCasos } from "../cases/_components/FileiraDeCasos";
import { AgentInboxList } from "./_components/AgentInboxList";
import { LembreteDeCasoParado } from "./_components/LembreteDeCasoParado";

export const dynamic = "force-dynamic";

export default async function AgentInboxPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  const canResolve = ROLE_RANK[activeOrg.role] >= ROLE_RANK.agent;
  const idioma = user.idioma;

  // O cartão do lembrete de caso parado (migration 0766) é de quem administra:
  // é a mesma régua da action que o grava, e mostrá-lo a quem ela recusa seria
  // oferecer um formulário que nunca salva.
  let lembrete: { ligado: boolean; intervaloHoras: number; teto: number } | null = null;
  if (podeAdministrarEmpresa(user, activeOrg)) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("organizations")
      .select("lembrete_caso_ligado, lembrete_caso_intervalo_horas, lembrete_caso_teto")
      .eq("id", activeOrg.orgId)
      .maybeSingle();
    if (data) {
      lembrete = {
        ligado: data.lembrete_caso_ligado as boolean,
        intervaloHoras: data.lembrete_caso_intervalo_horas as number,
        teto: data.lembrete_caso_teto as number,
      };
    }
  }

  // O MESMO gate de Casos e da página do Aviso: Alertas é irmã de Casos, e o
  // atalho para o aviso no WhatsApp fica no cabeçalho das duas (desenho).
  const podeConfigurarAviso =
    (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      {podeConfigurarAviso ? (
        <NoCabecalho>
          <Button asChild variant="outline" className="max-md:size-11 max-md:px-0">
            <Link href="/app/ai/cases/avisos" aria-label={traduzir("Aviso no WhatsApp", idioma)}>
              <WhatsappLogo size={18} aria-hidden />
              <span className="max-md:hidden">{traduzir("Aviso no WhatsApp", idioma)}</span>
            </Link>
          </Button>
        </NoCabecalho>
      ) : null}
      {/* O título "IA" é da casca; o nome da tela fica para leitor de tela. */}
      <h2 className="sr-only">{traduzir("Central de avisos", idioma)}</h2>
      <FileiraDeCasos atual="alertas" podeVerCasos={canResolve} />
      <AgentInboxList
        canResolve={canResolve}
        depois={lembrete ? <LembreteDeCasoParado inicial={lembrete} /> : null}
      />
    </div>
  );
}
