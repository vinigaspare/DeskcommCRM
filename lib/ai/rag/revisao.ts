/**
 * A REVISÃO DO TRECHO DE CONVERSA ANTES DE ELE ENTRAR NO ACERVO (migration 9974).
 *
 * O anonimizador (`lib/ai/anonymize`) tira documento, e-mail, telefone e os
 * primeiros nomes que conhece. Sobrenome e nome fora da lista passam, e o
 * trecho de conversa ia direto para o acervo da empresa, que a IA lê ao atender
 * OUTROS clientes. Desde a 9974 ele nasce `pending`: a busca da IA só lê
 * `approved`, e quem decide é a gestão, na tela `/app/ai/knowledge/revisao`,
 * lendo o trecho exatamente como ele vai ficar.
 *
 * Material enviado pela equipe nasce `approved` (default da coluna): quem envia
 * a política de troca já é quem revisaria.
 *
 * ─── anti-morte ────────────────────────────────────────────────────────────
 *
 * Pendente que ninguém revisa não pode crescer sem limite nem sumir calado:
 *
 *  - a fila tem TETO (`LIMITE_DE_TRECHOS_PENDENTES`). Com ela cheia, o lote de
 *    conversas para de gravar trecho novo e não consome as conversas marcadas:
 *    a janela do lote só anda quando a rodada não foi parada pela fila
 *    (`inicioDaJanela` / `registrarLeitura`), então elas entram quando a fila
 *    andar;
 *  - fila cheia, ou trecho esperando há mais de `DIAS_ATE_AVISAR` dias, abre
 *    aviso na Central (`conhecimento_nao_indexado`, apontando para a fonte de
 *    conversas), e o aviso se resolve sozinho quando a fila volta ao normal;
 *  - nada expira nem é apagado sem alguém decidir.
 */

import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * O vocabulário de `ai_chunks.review_status` (CHECK da 9974, par vigiado em
 * `tests/invariants/vocabulario-banco-x-typescript.test.ts`).
 */
export const ESTADOS_DE_REVISAO_DO_TRECHO = ["pending", "approved"] as const;
export type EstadoDeRevisaoDoTrecho = (typeof ESTADOS_DE_REVISAO_DO_TRECHO)[number];

/** As decisões que a tela manda para `fn_acervo_decidir_trecho`. */
export const DECISOES_DA_REVISAO = ["aprovar", "descartar"] as const;
export type DecisaoDaRevisao = (typeof DECISOES_DA_REVISAO)[number];

/**
 * Teto da fila. Um lote grava no máximo 50 conversas por organização, de um a
 * poucos trechos cada: 300 é perto de uma semana de conversas marcadas, que é
 * mais do que alguém lê de uma vez e menos do que vira entulho.
 */
export const LIMITE_DE_TRECHOS_PENDENTES = 300;

/** Pendente mais velho que isto abre aviso mesmo com a fila longe do teto. */
export const DIAS_ATE_AVISAR = 7;

/** Quantos a tela mostra de uma vez. A contagem total vem à parte. */
export const PENDENTES_POR_PAGINA = 50;

/** A chave em `ai_knowledge_sources.source_metadata` da fonte de conversas. */
const CHAVE_DA_LEITURA = "conversas_lidas_ate";

export interface SituacaoDaFila {
  pendentes: number;
  /** `created_at` do pendente mais antigo, ou null com a fila vazia. */
  maisAntigoEm: string | null;
}

/**
 * As versões de índice que a IA alcança nesta organização: a ativa de cada
 * fonte e, no caminho legado, a ativa de cada agente.
 *
 * A fila só conta e só mostra pendente destas versões. Trecho de versão que
 * nenhuma busca lê não muda o que a IA responde, e aprová-lo não mudaria
 * nada: pô-lo na fila seria pedir uma decisão sem efeito.
 */
export async function versoesAlcancaveis(admin: Admin, organizationId: string): Promise<string[]> {
  const [{ data: fontes, error: erroFontes }, { data: agentes, error: erroAgentes }] =
    await Promise.all([
      admin
        .from("ai_knowledge_sources")
        .select("active_kb_version_id")
        .eq("organization_id", organizationId)
        .not("active_kb_version_id", "is", null),
      admin
        .from("ai_agents")
        .select("active_kb_version_id")
        .eq("organization_id", organizationId)
        .not("active_kb_version_id", "is", null),
    ]);
  if (erroFontes) throw new Error(`versoes_das_fontes: ${erroFontes.message}`);
  if (erroAgentes) throw new Error(`versoes_dos_agentes: ${erroAgentes.message}`);
  const ids = new Set<string>();
  for (const linha of [...(fontes ?? []), ...(agentes ?? [])] as Array<{
    active_kb_version_id: string | null;
  }>) {
    if (linha.active_kb_version_id) ids.add(linha.active_kb_version_id);
  }
  return [...ids];
}

/** Quantos trechos esperam revisão, e desde quando. */
export async function situacaoDaFila(
  admin: Admin,
  organizationId: string,
): Promise<SituacaoDaFila> {
  const versoes = await versoesAlcancaveis(admin, organizationId);
  if (versoes.length === 0) return { pendentes: 0, maisAntigoEm: null };
  const { data, count, error } = await admin
    .from("ai_chunks")
    .select("created_at", { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("review_status", "pending")
    .in("kb_version_id", versoes)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw new Error(`fila_de_revisao: ${error.message}`);
  const primeiro = ((data ?? []) as Array<{ created_at: string }>)[0];
  return { pendentes: count ?? 0, maisAntigoEm: primeiro?.created_at ?? null };
}

export interface TrechoPendente {
  id: string;
  /** O texto como ele vai ficar no acervo: já anonimizado. */
  content: string;
  created_at: string;
  knowledge_source_id: string;
  conversation_id: string | null;
}

/** A página da fila, do mais antigo para o mais novo. */
export async function listarPendentes(
  admin: Admin,
  organizationId: string,
  limite = PENDENTES_POR_PAGINA,
): Promise<{ trechos: TrechoPendente[]; total: number }> {
  const versoes = await versoesAlcancaveis(admin, organizationId);
  if (versoes.length === 0) return { trechos: [], total: 0 };
  const { data, count, error } = await admin
    .from("ai_chunks")
    .select("id, content, created_at, knowledge_source_id, metadata", { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("review_status", "pending")
    .in("kb_version_id", versoes)
    .order("created_at", { ascending: true })
    .order("position", { ascending: true })
    .limit(limite);
  if (error) throw new Error(`fila_de_revisao: ${error.message}`);
  const trechos = (
    (data ?? []) as Array<{
      id: string;
      content: string;
      created_at: string;
      knowledge_source_id: string;
      metadata: Record<string, unknown> | null;
    }>
  ).map((l) => ({
    id: l.id,
    content: l.content,
    created_at: l.created_at,
    knowledge_source_id: l.knowledge_source_id,
    conversation_id:
      typeof l.metadata?.conversation_id === "string" ? l.metadata.conversation_id : null,
  }));
  return { trechos, total: count ?? trechos.length };
}

export interface VersaoParaAcrescentar {
  versionId: string;
  proximaPosicao: number;
  totalAtual: number;
}

/**
 * A versão ATIVA da fonte de conversas, quando o lote pode acrescentar nela.
 *
 * O lote criava uma versão por rodada e a ativava, e a busca só lê a versão
 * ativa da fonte: cada rodada tirava da IA o que as anteriores tinham
 * ensinado, e com a revisão o trecho aprovado ontem sumiria na rodada de hoje.
 * Agora a rodada acrescenta na versão ativa quando ela foi calculada com o
 * mesmo modelo de embedding; com modelo diferente (a organização trocou de
 * provedor), nasce versão nova, como antes, porque vetores de modelos
 * diferentes não se comparam.
 */
export async function versaoParaAcrescentar(
  admin: Admin,
  organizationId: string,
  sourceId: string,
  modelo: string,
): Promise<VersaoParaAcrescentar | null> {
  const { data: fonte } = await admin
    .from("ai_knowledge_sources")
    .select("active_kb_version_id")
    .eq("id", sourceId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const ativa = (fonte as { active_kb_version_id: string | null } | null)?.active_kb_version_id;
  if (!ativa) return null;

  const { data: versao } = await admin
    .from("ai_knowledge_versions")
    .select("id, status, is_active, embedding_model, total_chunks")
    .eq("id", ativa)
    .eq("organization_id", organizationId)
    .eq("knowledge_source_id", sourceId)
    .maybeSingle();
  const v = versao as {
    id: string;
    status: string;
    is_active: boolean;
    embedding_model: string | null;
    total_chunks: number | null;
  } | null;
  if (!v || v.status !== "ready" || !v.is_active || v.embedding_model !== modelo) return null;

  const { data: ultimo, error } = await admin
    .from("ai_chunks")
    .select("position")
    .eq("organization_id", organizationId)
    .eq("knowledge_source_id", sourceId)
    .eq("kb_version_id", v.id)
    .order("position", { ascending: false })
    .limit(1);
  if (error) return null;
  const maior = ((ultimo ?? []) as Array<{ position: number }>)[0]?.position;
  return {
    versionId: v.id,
    proximaPosicao: typeof maior === "number" ? maior + 1 : 0,
    totalAtual: v.total_chunks ?? 0,
  };
}

/**
 * Onde a janela do lote começa: o pedido do cron, ou mais cedo, se a última
 * rodada que terminou sem ser parada pela fila começou antes.
 *
 * Com a fila cheia, o lote não consome as conversas marcadas. Sem isto, elas
 * saíam da janela de 24 h enquanto esperavam, ficavam com o selo de exemplo e
 * nenhuma rodada as pegava mais.
 */
export function inicioDaJanela(
  metadata: Record<string, unknown> | null | undefined,
  pedido: Date,
): Date {
  const valor = metadata?.[CHAVE_DA_LEITURA];
  if (typeof valor !== "string") return pedido;
  const lida = new Date(valor);
  if (Number.isNaN(lida.getTime())) return pedido;
  return lida < pedido ? lida : pedido;
}

/** Grava o começo da rodada que não foi parada pela fila. Falhar aqui não aborta o lote. */
export async function registrarLeitura(
  admin: Admin,
  organizationId: string,
  sourceId: string,
  metadata: Record<string, unknown> | null | undefined,
  inicioDaRodada: Date,
): Promise<void> {
  try {
    await admin
      .from("ai_knowledge_sources")
      .update({
        source_metadata: { ...(metadata ?? {}), [CHAVE_DA_LEITURA]: inicioDaRodada.toISOString() },
      })
      .eq("id", sourceId)
      .eq("organization_id", organizationId);
  } catch (err) {
    console.warn(
      "[kb-conversations] não consegui gravar até onde o lote leu",
      err instanceof Error ? err.message : String(err),
    );
  }
}

/** A fila está cheia, ou alguém espera há tempo demais? */
export function filaPedeAviso(
  situacao: SituacaoDaFila,
  agora = new Date(),
): "cheia" | "antiga" | null {
  if (situacao.pendentes >= LIMITE_DE_TRECHOS_PENDENTES) return "cheia";
  if (situacao.pendentes > 0 && situacao.maisAntigoEm) {
    const idade = agora.getTime() - new Date(situacao.maisAntigoEm).getTime();
    if (idade > DIAS_ATE_AVISAR * 86_400_000) return "antiga";
  }
  return null;
}

const KIND_DO_AVISO = "conhecimento_nao_indexado";

/**
 * Abre (ou resolve) o aviso da fila na Central. Um aviso aberto por fonte de
 * conversas, no máximo: o lote roda uma vez por dia e reabrir a cada rodada
 * seria ruído. Falhar aqui não aborta o lote.
 */
export async function avisarSobreAFila(
  admin: Admin,
  organizationId: string,
  sourceId: string,
  situacao: SituacaoDaFila,
): Promise<void> {
  try {
    const motivo = filaPedeAviso(situacao);
    const { data: abertos } = await admin
      .from("agent_inbox_items")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("kind", KIND_DO_AVISO)
      .eq("ref_id", sourceId)
      .is("resolved_at", null);
    const ids = ((abertos ?? []) as Array<{ id: string }>).map((a) => a.id);

    if (!motivo) {
      if (ids.length > 0) {
        await admin
          .from("agent_inbox_items")
          .update({ status: "resolved", resolved_at: new Date().toISOString() })
          .eq("organization_id", organizationId)
          .in("id", ids);
      }
      return;
    }
    if (ids.length > 0) return;

    const n = situacao.pendentes;
    const corpo =
      motivo === "cheia"
        ? `Há ${n} trechos de conversa esperando revisão em IA › Conhecimento › Revisar conversas. ` +
          "Enquanto a fila estiver cheia, o agente não aprende com conversas novas. As conversas marcadas " +
          "não se perdem: entram quando a fila andar."
        : `Há ${n} trechos de conversa esperando revisão há mais de ${DIAS_ATE_AVISAR} dias em ` +
          "IA › Conhecimento › Revisar conversas. O agente só usa o que alguém aprovar.";

    await admin.from("agent_inbox_items").insert({
      organization_id: organizationId,
      kind: KIND_DO_AVISO,
      severity: motivo === "cheia" ? "warn" : "info",
      title: "Trechos de conversa esperando revisão",
      body: corpo,
      ref_kind: "ai_knowledge_source",
      ref_id: sourceId,
    });
  } catch (err) {
    console.warn(
      "[kb-conversations] não consegui atualizar o aviso da fila de revisão",
      err instanceof Error ? err.message : String(err),
    );
  }
}
