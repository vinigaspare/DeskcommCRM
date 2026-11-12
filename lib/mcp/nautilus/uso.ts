/**
 * NAUTILUS 6.7: AS FERRAMENTAS PRÓPRIAS DO MCP DE QUEM USA.
 *
 * Rodam só com o token de uso, e o `ctx.supabase` delas é o cliente COM A
 * SESSÃO DA PESSOA (`lib/mcp/sessao-da-pessoa.ts`): a RLS decide o que ela
 * alcança, como na tela. Ficam fora de `allTools` de propósito: o agente de IA
 * da empresa não as recebe, e o token de integração também não.
 *
 * Nada aqui manda mensagem a cliente.
 */
import { z } from "zod";

import { audit } from "@/lib/audit";
import { criarAutomacaoDeModelo, IDS_DOS_MODELOS } from "@/lib/nautilus/automacao-de-modelo";
import { MODELOS_DE_AUTOMACAO } from "@/lib/nautilus/modelos-de-automacao";
import { carregarPainel, PERIODOS_DO_PAINEL } from "@/lib/nautilus/painel-do-gestor";
import { createAdminClient } from "@/lib/supabase/admin";
import { registraAtividadeDaTarefa } from "@/lib/tarefas/atividade";
import { conferirResponsavel } from "@/lib/tarefas/responsavel";
import { PRIORIDADES_DA_TAREFA, type Tarefa } from "@/lib/tarefas/tipos";
import { fusoUtilizavel } from "@/lib/tempo/fusos";

import type { McpContext, McpToolDefinition } from "../types";

function quem(ctx: McpContext): string {
  if (ctx.actor.type !== "user") throw new Error("Esta ferramenta é do MCP de quem usa: precisa do token pessoal.");
  return ctx.actor.id;
}

/** Os nomes vêm do cadastro de login, que a RLS não alcança. Só o nome sai. */
async function nomes(ids: string[]): Promise<Map<string, string>> {
  const admin = createAdminClient();
  const saida = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      const { data } = await admin.auth.admin.getUserById(id);
      const nome = (data?.user?.user_metadata?.full_name as string | undefined)?.trim();
      if (nome) saida.set(id, nome);
    }),
  );
  return saida;
}

// ─── Relatório ──────────────────────────────────────────────────────────────

const relatorioShape = {
  periodo: z.enum(PERIODOS_DO_PAINEL).default("hoje").describe("hoje, semana (de segunda até agora) ou 30dias."),
  funil_id: z.string().uuid().optional().describe("O funil do bloco de etapas. Sem ele, o funil padrão."),
};

export const crmRelatorioDaEquipe: McpToolDefinition<typeof relatorioShape> = {
  name: "crm_relatorio_da_equipe",
  description:
    "Os números do Painel do gestor: agendas marcadas (equipe, IA e cliente), a acontecer, realizadas, faltas e sem registro, " +
    "a meta de agendas por dia útil, negócios novos, vendas e valor, quem espera resposta agora, o funil por etapa e o resultado " +
    "de cada pessoa da equipe. Use para responder 'como foi a equipe hoje', 'quantas agendas a semana teve', 'quem vendeu mais'.",
  inputSchema: relatorioShape,
  category: "read",
  requiresRole: "manager",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    const { data: org } = await ctx.supabase
      .from("organizations")
      .select("timezone, currency")
      .eq("id", ctx.organizationId)
      .maybeSingle();
    const moeda = (org?.currency as string | null) || "BRL";
    const d = await carregarPainel(ctx.supabase, {
      orgId: ctx.organizationId,
      fuso: fusoUtilizavel((org?.timezone as string | null) ?? null),
      agora: new Date(),
      periodo: input.periodo,
      funilPedido: input.funil_id,
      moeda,
      nomeDaIa: "IA",
      nomesDaEquipe: nomes,
    });
    const a = d.agenda.dados;
    return {
      periodo: input.periodo,
      de: d.janela.de.toISOString(),
      ate: d.janela.ate.toISOString(),
      moeda,
      agenda: a
        ? {
            marcadas: a.marcadas,
            a_acontecer: a.aAcontecer,
            realizadas: a.realizadas,
            faltas: a.faltas,
            sem_registro: a.semRegistro,
            comparecimento: a.comparecimento,
          }
        : "nao_carregou",
      meta_de_agendas: d.metaDeAgendas.dados
        ? {
            por_dia_util: d.metaDeAgendas.dados.porDia,
            dias_uteis: d.metaDeAgendas.dados.diasUteis,
            alvo: d.metaDeAgendas.dados.alvo,
          }
        : "nao_carregou",
      negocios_novos: d.negociosNovos.dados ?? "nao_carregou",
      vendas: d.vendas.dados
        ? { total: d.vendas.dados.total, valor_em_centavos_por_moeda: Object.fromEntries(d.vendas.dados.valorPorMoeda) }
        : "nao_carregou",
      esperando_resposta: d.esperando.dados ?? "nao_carregou",
      funil: d.funil.dados ?? "nao_carregou",
      equipe: d.equipe.dados
        ? d.equipe.dados.map((l) => ({
            pessoa: l.nome || null,
            user_id: l.userId,
            marcou: l.marcou,
            realizadas: l.userId ? l.agenda.realizadas : null,
            faltas: l.userId ? l.agenda.faltas : null,
            conversas: l.conversas,
            primeira_resposta_mediana_segundos: l.primeiraRespostaMediana,
            ganhos: l.ganhos,
            perdidos: l.perdidos,
            valor_ganho_centavos: l.valorGanhoCentavos,
          }))
        : "nao_carregou",
    };
  },
};

// ─── Tarefas ────────────────────────────────────────────────────────────────

const criarTarefaShape = {
  titulo: z.string().trim().min(1).max(255).describe("O que fazer, em uma linha."),
  descricao: z.string().max(5000).optional(),
  prazo: z.string().datetime({ offset: true }).optional().describe("Quando vence, ISO-8601 com fuso. Ex.: 2026-11-04T10:00:00-03:00."),
  prioridade: z.enum(PRIORIDADES_DA_TAREFA).default("medium"),
  negocio_id: z.string().uuid().optional(),
  contato_id: z.string().uuid().optional(),
  responsavel_id: z.string().uuid().optional().describe("Quem faz. Sem ele, a própria pessoa do token."),
};

export const crmCriarTarefa: McpToolDefinition<typeof criarTarefaShape> = {
  name: "crm_criar_tarefa",
  description:
    "Cria uma tarefa, como o botão Criar tarefa da tela, com as mesmas permissões: o atendente cria para si e nos negócios que " +
    "enxerga. Sem responsável, a tarefa fica com a própria pessoa do token.",
  inputSchema: criarTarefaShape,
  category: "write",
  requiresRole: "agent",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const eu = quem(ctx);
    const responsavel = input.responsavel_id ?? eu;
    if (responsavel !== eu) {
      const veredito = await conferirResponsavel(createAdminClient(), ctx.organizationId, responsavel);
      if (veredito === "falha_na_consulta") throw new Error("Não consegui conferir o responsável agora.");
      if (veredito === "fora_da_equipe") throw new Error("O responsável escolhido não faz parte da equipe.");
    }
    const { data, error } = await ctx.supabase
      .from("crm_tasks")
      .insert({
        organization_id: ctx.organizationId,
        title: input.titulo,
        description: input.descricao ?? null,
        due_date: input.prazo ?? null,
        priority: input.prioridade,
        status: "pending",
        lead_id: input.negocio_id ?? null,
        contact_id: input.contato_id ?? null,
        assigned_to: responsavel,
        created_by: eu,
      })
      .select("id, organization_id, title, description, due_date, priority, status, lead_id, contact_id, demanda_id, assigned_to, created_by, created_at, updated_at")
      .single();
    if (error) {
      if (error.code === "23503") throw new Error("O negócio ou o contato vinculado não existe.");
      if (error.code === "42501") throw new Error("Sem permissão para criar esta tarefa.");
      throw new Error("Não consegui salvar a tarefa.");
    }
    const tarefa = data as unknown as Tarefa;
    await audit({
      organizationId: ctx.organizationId,
      actorUserId: eu,
      actorApiTokenId: ctx.apiTokenId,
      action: "crm_task.created",
      resourceType: "crm_tasks",
      resourceId: tarefa.id,
      requestId: ctx.requestId,
      metadata: { due_date: tarefa.due_date, priority: tarefa.priority, origem: "mcp_de_uso" },
    });
    await registraAtividadeDaTarefa(ctx.supabase, {
      organizationId: ctx.organizationId,
      tarefa,
      tipo: "task_created",
      actor: { type: "user", id: eu },
    });
    return { tarefa: { id: tarefa.id, titulo: tarefa.title, prazo: tarefa.due_date, responsavel: tarefa.assigned_to } };
  },
};

const listarTarefasShape = {
  so_minhas: z.boolean().default(true).describe("Só as da pessoa do token (padrão) ou todas as que ela enxerga."),
  so_abertas: z.boolean().default(true),
};

export const crmListarTarefas: McpToolDefinition<typeof listarTarefasShape> = {
  name: "crm_listar_tarefas",
  description: "Lista as tarefas que a pessoa do token enxerga, por prazo. Até 100.",
  inputSchema: listarTarefasShape,
  category: "read",
  requiresRole: "viewer",
  requiresScope: "mcp:read",
  handler: async (input, ctx) => {
    const eu = quem(ctx);
    let q = ctx.supabase
      .from("crm_tasks")
      .select("id, title, due_date, priority, status, lead_id, contact_id, assigned_to")
      .eq("organization_id", ctx.organizationId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(100);
    if (input.so_minhas) q = q.eq("assigned_to", eu);
    if (input.so_abertas) q = q.in("status", ["pending", "in_progress"]);
    const { data, error } = await q;
    if (error) throw new Error("Não consegui ler as tarefas.");
    return { tarefas: data ?? [] };
  },
  motivoDoVazio: (r) => ((r as { tarefas: unknown[] }).tarefas.length === 0 ? "nenhuma tarefa" : null),
};

// ─── Automações ─────────────────────────────────────────────────────────────

export const crmListarModelosDeAutomacao: McpToolDefinition<Record<string, never>> = {
  name: "crm_listar_modelos_de_automacao",
  description:
    "Os modelos prontos de automação (id, nome, o que fazem e o que falta escolher). Use antes de crm_criar_automacao_de_modelo.",
  inputSchema: {},
  category: "read",
  requiresRole: "manager",
  requiresScope: "mcp:read",
  handler: async () => ({
    modelos: MODELOS_DE_AUTOMACAO.map((m) => ({ id: m.id, nome: m.nome, descricao: m.descricao, falta: m.falta })),
  }),
};

const criarAutomacaoShape = {
  modelo: z.enum(IDS_DOS_MODELOS),
  nome: z.string().trim().min(1).max(200).optional(),
  numero_id: z.string().uuid().optional().describe("O número (channel_session_id) que manda a mensagem, se o modelo manda."),
  agente_id: z.string().uuid().optional().describe("O agente de IA, se o modelo chama a IA."),
};

export const crmCriarAutomacaoDeModelo: McpToolDefinition<typeof criarAutomacaoShape> = {
  name: "crm_criar_automacao_de_modelo",
  description:
    "Cria uma automação a partir de um modelo pronto. Ela nasce PAUSADA: ligar é outro passo, feito por uma pessoa " +
    "na tela da automação (o link vem na resposta), porque ligada ela age sozinha.",
  inputSchema: criarAutomacaoShape,
  category: "write",
  requiresRole: "manager",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const r = await criarAutomacaoDeModelo(ctx.supabase, {
      orgId: ctx.organizationId,
      modeloId: input.modelo,
      nome: input.nome,
      channelSessionId: input.numero_id,
      agentId: input.agente_id,
      ator: { userId: ctx.actor.type === "user" ? ctx.actor.id : null, apiTokenId: ctx.apiTokenId },
      requestId: ctx.requestId,
    });
    if (!r.ok) throw new Error(r.motivo);
    return r;
  },
};

export const ferramentasProprias: ReadonlyArray<McpToolDefinition> = [
  crmRelatorioDaEquipe,
  crmCriarTarefa,
  crmListarTarefas,
  crmListarModelosDeAutomacao,
  crmCriarAutomacaoDeModelo,
] as unknown as ReadonlyArray<McpToolDefinition>;
