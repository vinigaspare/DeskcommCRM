/**
 * Configurações → Metas: a de vendas do mês (issue #3025, fatia 1) e, desde o
 * Nautilus 6.8, a de agendas marcadas por dia útil, que o Painel do gestor lê.
 *
 * ─── Por que a porta fica em Configurações, e não no Desempenho ─────────────
 * O Desempenho é onde se LÊ o progresso — a tela de uso diário, aberta por
 * ATTENDANT e manager. Definir o alvo é decisão de quem administra a empresa, e
 * ela se toma uma vez por mês. Mesma separação das vizinhas: o número se lê em
 * Análise, e se ajusta em Configurações.
 *
 * ─── `manager+`, e a tela diz por quê ───────────────────────────────────────
 * `definirMetaMensal` é quem autoriza na action; aqui o gate é a MESMA
 * régua (o dono da instalação entra), e quem estiver abaixo vai para /403 em vez
 * de ver um formulário que não salva. O ponto de leitura é o client de SESSÃO:
 * a RLS de `crm_metas` deixa qualquer membro LER a meta da empresa, então o
 * valor atual aparece sem client privilegiado nenhum.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK, escreveComoPlatformAdmin } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { mesLocal } from "@/lib/metas/periodo";
import { createClient } from "@/lib/supabase/server";

import { TelasIrmas } from "../tenant/_irmas";
import { FormularioDaMeta } from "./_form";
import { FormularioDaMetaDeAgendas } from "./_form-agendas";

export const metadata = { title: "Metas" };
export const dynamic = "force-dynamic";

export default async function MetaDeVendasPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  // O dono da instalação (sem modo suporte) passa; o resto precisa de manager.
  if (!(escreveComoPlatformAdmin(user) && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  const mes = mesLocal();
  const supabase = await createClient();
  const { data } = await supabase
    .from("crm_metas")
    .select("alvo")
    .eq("organization_id", activeOrg.orgId)
    .eq("indicador", "vendas_ganhas")
    .is("pipeline_id", null)
    .eq("periodo", `${mes}-01`)
    .maybeSingle();
  const alvoAtual = ((data as { alvo?: number } | null)?.alvo ?? null) as number | null;
  // A meta de agendas vale do mês gravado em diante: a mais recente que não é do futuro.
  const { data: agendas } = await supabase
    .from("crm_metas")
    .select("alvo")
    .eq("organization_id", activeOrg.orgId)
    .eq("indicador", "agendas_por_dia_util")
    .is("pipeline_id", null)
    .lte("periodo", `${mes}-01`)
    .order("periodo", { ascending: false })
    .limit(1)
    .maybeSingle();
  const alvoDeAgendas = ((agendas as { alvo?: number } | null)?.alvo ?? null) as number | null;

  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);
  // A MESMA régua de `settings/recuperacao/page.tsx`: gerente, ou o dono da
  // instalação fora do modo suporte. Sem ela a irmã não aparece na fileira.
  const podeAbrirRecuperacao =
    (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager;

  return (
    // Base E: o nome da tela é da casca; o título antigo fica para leitor de tela.
    // As duas metas ficam lado a lado, cada uma no seu cartão, com o seu salvar.
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <h2 className="sr-only">{t("Metas")}</h2>
      <TelasIrmas atual="metas" esconder={podeAbrirRecuperacao ? [] : ["recuperacao"]} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <FormularioDaMeta mes={mes} alvoAtual={alvoAtual} />
        <FormularioDaMetaDeAgendas mes={mes} alvoAtual={alvoDeAgendas} />
      </div>
    </div>
  );
}
