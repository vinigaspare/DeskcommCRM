/**
 * Capacidades do pacote "Aprender e evoluir" — o acervo da empresa e a memoria
 * da organizacao.
 *
 * PROMOCAO DE CAPACIDADE SOMBRA: `search_knowledge` ja existia dentro do turno
 * do agente (`lib/agent-engine/agent/inbound-turn.ts`), funcionando e invisivel
 * — o humano que configura nao a via, nao a desligava e nao auditava seu uso.
 * Aqui ela vira capacidade de primeira classe: entra no catalogo, aparece na
 * tela e passa pela mesma auditoria das demais.
 *
 * A regra de busca NAO e reimplementada: vive em `lib/ai/knowledge/busca.ts` e
 * e a mesma para o agente e para a pessoa.
 */
import { randomUUID } from "node:crypto";

import { z } from "zod";

import {
  LIMIAR_PADRAO_BUSCA,
  buscarConhecimento,
  resolverAcervoDoAgente,
} from "@/lib/ai/knowledge/busca";
import type { McpToolDefinition } from "../types";

// ---------------------------------------------------------------------------
// buscar no acervo
// ---------------------------------------------------------------------------

const buscarInputShape = {
  pergunta: z.string().trim().min(1).describe("O que se quer saber, em linguagem natural."),
  quantidade: z.number().int().min(1).max(10).optional().default(5),
  /**
   * So e necessario quando quem chama NAO e um agente (ex: cliente MCP externo
   * operado por uma pessoa). Agente nenhum precisa informar: ele e o proprio.
   */
  assistente_id: z.string().uuid().optional(),
};

export const crmSearchKnowledge: McpToolDefinition<typeof buscarInputShape> = {
  name: "crm_search_knowledge",
  description:
    "Busca semantica no acervo de conhecimento da organizacao (RAG). Devolve os trechos mais " +
    "relevantes com a similaridade de cada um. Quando nada passa do limiar, devolve " +
    "`melhor_similaridade` para distinguir 'nao ha nada sobre isso' de 'ha algo perto, mas fraco'.",
  inputSchema: buscarInputShape,
  category: "read",
  requiresRole: "agent",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    // Agente consulta só o próprio acervo: a identidade vem do contexto
    // autenticado (`agent_id`, a linha de `ai_agents` que o runtime preenche),
    // nunca do argumento que o modelo escreve. Pedir o acervo de outro
    // assistente é recusa nomeada, que volta ao modelo como as demais. Quem não
    // é agente (cliente MCP de pessoa) segue escolhendo o assistente, e o token
    // de agente sem identidade conhecida fica como antes.
    const proprio = ctx.actor.type === "ai_agent" ? (ctx.actor.agent_id ?? null) : null;
    if (proprio && input.assistente_id !== undefined && input.assistente_id !== proprio) {
      return {
        erro: "assistente_de_outro_agente",
        mensagem:
          "Cada assistente consulta só o próprio acervo. Busque sem informar outro assistente.",
      };
    }
    const agentId =
      proprio ??
      input.assistente_id ??
      (ctx.actor.type === "ai_agent" ? ctx.actor.id : undefined);

    if (!agentId) {
      return {
        erro: "assistente_nao_informado",
        mensagem:
          "Cada assistente consulta o proprio acervo. Informe qual assistente deve responder.",
      };
    }

    const fontes = await resolverAcervoDoAgente(ctx.supabase, ctx.organizationId, agentId);
    if (fontes.length === 0) {
      // Nao e erro: e um estado legitimo e acionavel — o assistente ainda nao
      // tem material publicado. Devolver como falha faria o modelo tratar como
      // bug e tentar de novo em vez de dizer que nao sabe.
      return {
        trechos: [],
        melhor_similaridade: null,
        aviso: "assistente_sem_acervo_publicado",
      };
    }

    const resultado = await buscarConhecimento(ctx.supabase, {
      organizationId: ctx.organizationId,
      knowledgeSourceIds: fontes,
      pergunta: input.pergunta,
      topK: input.quantidade,
      limiar: LIMIAR_PADRAO_BUSCA,
    });

    return {
      trechos: resultado.trechos,
      melhor_similaridade: resultado.melhorSimilaridade,
    };
  },
};

// ---------------------------------------------------------------------------
// listar o material do acervo
// ---------------------------------------------------------------------------

const listarMateriaisInputShape = {
  apenas_ativos: z.boolean().optional().default(true),
};

export const crmListKnowledgeSources: McpToolDefinition<typeof listarMateriaisInputShape> = {
  name: "crm_list_knowledge_sources",
  description:
    "Lista os materiais que compoem o acervo de conhecimento da organizacao, com estado de " +
    "indexacao e contagem de trechos. Util para saber se uma resposta faltou por ausencia de " +
    "material ou por falha de indexacao.",
  inputSchema: listarMateriaisInputShape,
  category: "read",
  requiresRole: "agent",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    let q = ctx.supabase
      .from("ai_knowledge_sources")
      .select(
        "id, agent_id, name, source_type, status, last_index_status, last_index_error, last_indexed_at, chunks_count, is_active, created_at",
      )
      // Service role bypassa RLS: o filtro por organizacao e manual e
      // obrigatorio, e a fonte e o contexto autenticado, nunca a entrada.
      .eq("organization_id", ctx.organizationId)
      .order("created_at", { ascending: false });

    if (input.apenas_ativos) q = q.eq("is_active", true);

    const { data, error } = await q;
    if (error) throw new Error(`listar_materiais_falhou: ${error.message}`);

    return { materiais: data ?? [] };
  },
};

// ---------------------------------------------------------------------------
// propostas de melhoria (flywheel) — LEITURA. A IA não aprova a si mesma.
// ---------------------------------------------------------------------------

const propostasInputShape = {
  limite: z.number().int().min(1).max(20).optional().default(10),
};

export const crmListImprovementProposals: McpToolDefinition<typeof propostasInputShape> = {
  name: "crm_list_improvement_proposals",
  description:
    "Lista as propostas de melhoria que o ciclo de aprendizado gerou, com tipo, alvo e a " +
    "evidência que as motivou. LEITURA apenas: aprovar continua sendo decisão de uma pessoa.",
  inputSchema: propostasInputShape,
  category: "read",
  requiresRole: "agent",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    const { data, error } = await ctx.supabase
      .from("flywheel_distiller_proposals")
      .select("id, run_id, dataset, type, target, content, evidence, proposed_at")
      .eq("organization_id", ctx.organizationId)
      .order("proposed_at", { ascending: false })
      .limit(input.limite);

    if (error) throw new Error(`listar_propostas_falhou: ${error.message}`);
    return { propostas: data ?? [] };
  },
};

// ---------------------------------------------------------------------------
// memória da organização
// ---------------------------------------------------------------------------

const lerMemoriaInputShape = {
  limite: z.number().int().min(1).max(50).optional().default(20),
};

export const crmGetOrgMemory: McpToolDefinition<typeof lerMemoriaInputShape> = {
  name: "crm_get_org_memory",
  description:
    "Lê o que a empresa registrou sobre si mesma — políticas, combinados e aprendizados que " +
    "valem para todo atendimento. Use antes de inventar regra de negócio.",
  inputSchema: lerMemoriaInputShape,
  category: "read",
  requiresRole: "agent",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    const { data, error } = await ctx.supabase
      .from("org_memory_entries")
      .select("id, title, body, source, status, created_at, updated_at")
      .eq("organization_id", ctx.organizationId)
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(input.limite);

    if (error) throw new Error(`ler_memoria_falhou: ${error.message}`);
    return { anotacoes: data ?? [] };
  },
};

const gravarMemoriaInputShape = {
  titulo: z.string().trim().min(3).max(200),
  corpo: z.string().trim().min(10).max(4000),
};

/** Marca, na evidência da proposta, que ela veio desta ferramenta (e não do flywheel). */
export const ORIGEM_PROPOSTA_DA_FERRAMENTA = "crm_save_org_memory";

export const crmSaveOrgMemory: McpToolDefinition<typeof gravarMemoriaInputShape> = {
  name: "crm_save_org_memory",
  description:
    "Propõe um aprendizado que valeria para toda a operação, não para um cliente só. A anotação " +
    "entra como PROPOSTA e só passa a valer nos atendimentos depois que uma pessoa da equipe a " +
    "aprova na tela de Propostas do assistente. Não diga ao cliente que a regra já vale.",
  inputSchema: gravarMemoriaInputShape,
  category: "write",
  // `ai_operator`: a rota equivalente (`ai/memory/entries` POST) exige `manager`
  // — um atendente humano não escreve política da empresa pela tela, e a IA não
  // pode ter mais poder que uma pessoa do mesmo papel.
  requiresRole: "ai_operator",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    // A memória comum entra no system de TODO atendimento da empresa. O que a IA
    // escreve a partir de uma conversa (onde o texto pode ter vindo do cliente)
    // não vai direto para lá: vira proposta na mesma fila do flywheel, e só a
    // aprovação de uma pessoa na tela de Propostas a torna memória ativa (ver
    // `lib/ai/apply-proposal.ts`, que grava a entrada com a origem 'agent').
    const { data, error } = await ctx.supabase
      .from("flywheel_distiller_proposals")
      .insert({
        organization_id: ctx.organizationId,
        run_id: randomUUID(),
        dataset: ORIGEM_PROPOSTA_DA_FERRAMENTA,
        type: "org_memory_entry",
        target: "org",
        content: input.corpo,
        evidence: {
          origem: ORIGEM_PROPOSTA_DA_FERRAMENTA,
          titulo: input.titulo,
          ator: ctx.actor.id,
          ...(ctx.contatoDoTurno ? { contato_do_turno: ctx.contatoDoTurno } : {}),
        },
      })
      .select("id, proposed_at")
      .single();

    if (error) throw new Error(`propor_memoria_falhou: ${error.message}`);
    return {
      proposta: { id: data.id, titulo: input.titulo, status: "pendente", proposta_em: data.proposed_at },
      aviso:
        "a anotação ficou como proposta e ainda não vale nos atendimentos: uma pessoa da equipe precisa " +
        "aprovar na tela de Propostas do assistente.",
    };
  },
};
