/**
 * NAUTILUS 6.7: AS FERRAMENTAS DO MCP DE QUEM IMPLANTA.
 *
 * Montar a empresa do zero: ler a configuração guiada, criar funil, agente e
 * automação, chamar a equipe, trazer os contatos e ver as conexões. Rodam só
 * com o token de implantação, que só um admin cria e que só vale enquanto quem
 * o criou continua admin (`lib/mcp/auth.ts`).
 *
 * O que pode chegar a um cliente nasce PARADO: o agente é publicado DESLIGADO
 * e a automação nasce PAUSADA. Ligar é decisão de quem usa, pela tela ou pelo
 * MCP de uso. Conectar o WhatsApp também fica na tela, porque pede o QR.
 */
import { z } from "zod";

import { publishFirstVersion } from "@/lib/ai/agents/first-publication";
import { audit } from "@/lib/audit";
import { listSelectableChannels } from "@/lib/channels/selectable";
import { importarContatosDoCsv } from "@/lib/contacts/importar-csv";
import { lerLimiteDoPlano, mensagemDoLimite } from "@/lib/cobranca/limites";
import { traduzir } from "@/lib/i18n/dicionario";
import { slugDeNome } from "@/lib/leads/stage-editing";
import { criarAutomacaoDeModelo, IDS_DOS_MODELOS } from "@/lib/nautilus/automacao-de-modelo";
import { carregarConfiguracaoGuiada } from "@/lib/nautilus/configuracao-guiada";
import { PACOTES } from "@/lib/onboarding/pacotes-de-funil";
import { etapasParaGravar, MAX_ETAPAS, MIN_ETAPAS } from "@/lib/onboarding/proposta-de-funil";
import { posicaoEntre, slugDeFunil, validarNomeDeFunil, type FunilEditavel } from "@/lib/pipelines/pipeline-editing";
import { ROLES } from "@/lib/schemas/team";
import { emitirConvite } from "@/lib/team/convites";

import type { McpContext, McpToolDefinition } from "../types";
import { crmListarModelosDeAutomacao } from "./uso";

const t = (texto: string) => traduzir(texto, "pt-BR");

/** Quem emitiu o token de implantação: é em nome dele que o que nasce fica registrado. */
async function emissor(ctx: McpContext): Promise<string> {
  const { data, error } = await ctx.supabase
    .from("api_tokens")
    .select("created_by")
    .eq("organization_id", ctx.organizationId)
    .eq("id", ctx.apiTokenId)
    .maybeSingle();
  if (error || !data) throw new Error("Não consegui identificar quem emitiu este token.");
  return data.created_by as string;
}

// ─── Configuração guiada ────────────────────────────────────────────────────

export const crmConfiguracaoGuiada: McpToolDefinition<Record<string, never>> = {
  name: "crm_configuracao_guiada",
  description:
    "A lista do que a empresa precisa ter para começar, com o que já está pronto marcado e a tela que resolve cada item. " +
    "É a mesma lista de Configurações › Configuração guiada. Comece por aqui e volte a ela depois de cada passo.",
  inputSchema: {},
  category: "read",
  requiresRole: "admin",
  requiresScope: "mcp:read",
  handler: async (_i, ctx) => {
    const c = await carregarConfiguracaoGuiada(ctx.supabase, ctx.organizationId);
    if (!c) throw new Error("Não consegui ler a configuração agora.");
    return c;
  },
};

// ─── Funil ──────────────────────────────────────────────────────────────────

export const crmListarPacotesDeFunil: McpToolDefinition<Record<string, never>> = {
  name: "crm_listar_pacotes_de_funil",
  description: "Os funis prontos por tipo de negócio (clínica, imobiliária, serviços, curso, loja, genérico), com as etapas de cada um.",
  inputSchema: {},
  category: "read",
  requiresRole: "admin",
  requiresScope: "mcp:read",
  handler: async () => ({
    pacotes: PACOTES.map((p) => ({ id: p.id, para: p.comoSeApresenta, nome: p.proposta.nome, etapas: p.proposta.etapas })),
  }),
};

const PASSOS = ["new", "contacted", "qualifying", "qualified", "negotiating", "won", "lost"] as const;

const criarFunilShape = {
  pacote: z.string().optional().describe("Id de um funil pronto (crm_listar_pacotes_de_funil). Sem ele, mande as etapas."),
  nome: z.string().trim().min(1).max(120).optional().describe("Nome do funil. Sem ele, o nome do pacote."),
  etapas: z
    .array(z.object({ nome: z.string().trim().min(1).max(80), passo: z.enum(PASSOS) }))
    .min(MIN_ETAPAS)
    .max(MAX_ETAPAS)
    .optional()
    .describe("As etapas em ordem. `passo` diz o que a etapa é para o sistema: uma `won` e uma `lost` no fim."),
};

export const crmCriarFunil: McpToolDefinition<typeof criarFunilShape> = {
  name: "crm_criar_funil",
  description:
    "Cria um funil com as etapas, a partir de um pacote pronto ou de etapas próprias. O primeiro funil da empresa vira o padrão.",
  inputSchema: criarFunilShape,
  category: "write",
  requiresRole: "admin",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const pacote = input.pacote ? PACOTES.find((p) => p.id === input.pacote) : undefined;
    if (input.pacote && !pacote) throw new Error(`Pacote desconhecido. Use um destes: ${PACOTES.map((p) => p.id).join(", ")}.`);
    const etapas = input.etapas ?? pacote?.proposta.etapas;
    if (!etapas) throw new Error("Mande um pacote ou as etapas.");
    if (!etapas.some((e) => e.passo === "won") || !etapas.some((e) => e.passo === "lost")) {
      throw new Error("O funil precisa de uma etapa de ganho (`won`) e uma de perda (`lost`).");
    }
    const nome = (input.nome ?? pacote?.proposta.nome ?? "").trim();

    const { data: lidos, error: eLer } = await ctx.supabase
      .from("crm_pipelines")
      .select("id, name, slug, description, position, is_default, is_client_pipeline, is_archived")
      .eq("organization_id", ctx.organizationId)
      .order("position", { ascending: true });
    if (eLer) throw new Error("Não consegui ler os funis da empresa.");
    const funis = (lidos ?? []) as unknown as FunilEditavel[];
    const veredito = validarNomeDeFunil(nome, funis, null);
    if (!veredito.ok) throw new Error(veredito.erro);

    const { data: criado, error } = await ctx.supabase
      .from("crm_pipelines")
      .insert({
        organization_id: ctx.organizationId,
        name: nome,
        slug: slugDeFunil(nome, funis.map((f) => f.slug)),
        position: posicaoEntre(funis[funis.length - 1]?.position ?? null, null),
        is_default: funis.filter((f) => !(f as { is_archived?: boolean }).is_archived).length === 0,
      })
      .select("id")
      .single();
    if (error || !criado) throw new Error(error?.message ?? "Não consegui criar o funil.");
    const pipelineId = (criado as { id: string }).id;

    const linhas = etapasParaGravar({ nome, etapas }, slugDeNome).map((e) => ({
      organization_id: ctx.organizationId,
      pipeline_id: pipelineId,
      name: e.nome,
      slug: e.slug,
      position: e.position,
      is_won: e.is_won,
      is_lost: e.is_lost,
      agent_stage_hint: e.agent_stage_hint,
    }));
    const { error: eEtapas } = await ctx.supabase.from("crm_stages").insert(linhas);
    if (eEtapas) {
      // Funil sem etapa é quadro morto: desfaz, como a rota da tela.
      await ctx.supabase.from("crm_pipelines").delete().eq("id", pipelineId).eq("organization_id", ctx.organizationId);
      throw new Error("Não consegui criar as etapas. Nada foi salvo.");
    }
    void audit({
      action: "pipeline.created",
      actorUserId: null,
      actorApiTokenId: ctx.apiTokenId,
      organizationId: ctx.organizationId,
      resourceType: "crm_pipeline",
      resourceId: pipelineId,
      requestId: ctx.requestId,
      metadata: { name: nome, pacote: pacote?.id ?? null, origem: "mcp_de_implantacao" },
    });
    return { funil: { id: pipelineId, nome, etapas: linhas.map((l) => l.name) } };
  },
};

// ─── Agente ─────────────────────────────────────────────────────────────────

const criarAgenteShape = {
  nome: z.string().trim().min(1).max(80),
  instrucoes: z
    .string()
    .trim()
    .min(40)
    .max(20000)
    .describe("O prompt do agente: quem ele é, o que a empresa faz, como atende e quando passa para uma pessoa."),
  numero_id: z.string().uuid().optional().describe("O número em que ele atende. Sem ele, o primeiro número conectado."),
};

export const crmCriarAgente: McpToolDefinition<typeof criarAgenteShape> = {
  name: "crm_criar_agente",
  description:
    "Cria um agente de IA e publica a primeira versão DESLIGADA: ele não responde ninguém até alguém ligar em IA › Agentes. " +
    "Precisa de um número conectado e de uma chave de IA da empresa ou da instalação; sem eles, o agente fica em rascunho e a " +
    "resposta diz o que falta.",
  inputSchema: criarAgenteShape,
  category: "write",
  requiresRole: "admin",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const quem = await emissor(ctx);
    if (input.numero_id) {
      const canais = await listSelectableChannels(ctx.supabase, ctx.organizationId);
      if (!canais.some((c) => c.id === input.numero_id)) throw new Error("O número escolhido não é desta empresa ou não está ativo.");
    }
    const { data: agente, error } = await ctx.supabase
      .from("ai_agents")
      .insert({
        organization_id: ctx.organizationId,
        name: input.nome,
        system_prompt: input.instrucoes,
        kind: "mcp_agent",
        is_default: false,
        // Desligado: publicar não é começar a responder.
        is_active: false,
        created_by: quem,
      })
      .select("id, published_version_id")
      .single();
    if (error || !agente) throw new Error(error?.message ?? "Não consegui criar o agente.");
    const desfecho = await publishFirstVersion(
      ctx.supabase,
      ctx.organizationId,
      agente as { id: string; published_version_id: string | null },
      input.instrucoes,
      quem,
    );
    void audit({
      action: "ai_agent.created",
      actorUserId: null,
      actorApiTokenId: ctx.apiTokenId,
      organizationId: ctx.organizationId,
      resourceType: "ai_agent",
      resourceId: (agente as { id: string }).id,
      requestId: ctx.requestId,
      metadata: { name: input.nome, publicado: desfecho.published, origem: "mcp_de_implantacao" },
    });
    const faltou =
      desfecho.published
        ? null
        : desfecho.reason === "no_channel"
          ? "Conecte um número em Conexões e publique pela tela."
          : desfecho.reason === "sem_chave"
            ? `Falta uma chave de IA validada do provedor ${desfecho.provider}, em Configurações › IA.`
            : desfecho.reason === "no_model"
              ? `O provedor ${desfecho.provider} não tem modelo utilizável no catálogo.`
              : desfecho.message;
    return {
      agente: { id: (agente as { id: string }).id, nome: input.nome },
      publicado: desfecho.published,
      ligado: false,
      ...(faltou ? { falta: faltou } : { proximo_passo: "Revise e ligue o agente em IA › Agentes quando quiser que ele atenda." }),
    };
  },
};

// ─── Automação ──────────────────────────────────────────────────────────────

const criarAutomacaoShape = {
  modelo: z.enum(IDS_DOS_MODELOS),
  nome: z.string().trim().min(1).max(200).optional(),
  numero_id: z.string().uuid().optional(),
  agente_id: z.string().uuid().optional(),
};

export const crmImplantarAutomacao: McpToolDefinition<typeof criarAutomacaoShape> = {
  name: "crm_criar_automacao_de_modelo",
  description:
    "Cria uma automação a partir de um modelo pronto (crm_listar_modelos_de_automacao). Ela nasce PAUSADA, e ligar fica com " +
    "quem usa o CRM, pela tela de Automações.",
  inputSchema: criarAutomacaoShape,
  category: "write",
  requiresRole: "admin",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const r = await criarAutomacaoDeModelo(ctx.supabase, {
      orgId: ctx.organizationId,
      modeloId: input.modelo,
      nome: input.nome,
      channelSessionId: input.numero_id,
      agentId: input.agente_id,
      ator: { userId: await emissor(ctx), apiTokenId: ctx.apiTokenId },
      requestId: ctx.requestId,
    });
    if (!r.ok) throw new Error(r.motivo);
    return { ...r, proximo_passo: "A automação nasceu pausada. Quem usa o CRM liga em Automações." };
  },
};

// ─── Equipe ─────────────────────────────────────────────────────────────────

const convidarShape = {
  pessoas: z
    .array(z.object({ email: z.string().email(), papel: z.enum(ROLES).default("agent") }))
    .min(1)
    .max(20),
};

export const crmConvidarPessoa: McpToolDefinition<typeof convidarShape> = {
  name: "crm_convidar_pessoa",
  description:
    "Convida pessoas para a equipe, com o papel de cada uma (viewer, agent, manager, admin). O convite vai por e-mail quando a " +
    "instalação tem e-mail configurado; sem ele, o convite fica em Equipe, de onde quem administra copia o link.",
  inputSchema: convidarShape,
  category: "write",
  requiresRole: "admin",
  requiresScope: "mcp:write",
  handler: async (input, ctx) => {
    const quem = await emissor(ctx);
    const { data: org } = await ctx.supabase.from("organizations").select("display_name").eq("id", ctx.organizationId).maybeSingle();
    const { data: membros } = await ctx.supabase
      .from("user_organizations")
      .select("user_id, provisional_until_handover")
      .eq("organization_id", ctx.organizationId)
      .is("revoked_at", null);
    const ativos = (membros ?? []).filter((m) => !m.provisional_until_handover).length;
    const limite = await lerLimiteDoPlano(ctx.supabase, ctx.organizationId, "assentos").catch(() => null);
    if (limite !== null && ativos >= limite) throw new Error(mensagemDoLimite("assentos", limite, "pt-BR"));

    const emails = new Set<string>();
    for (const m of membros ?? []) {
      const { data } = await ctx.supabase.auth.admin.getUserById(m.user_id as string);
      const e = data?.user?.email?.trim().toLowerCase();
      if (e) emails.add(e);
    }
    const resultado: { email: string; situacao: string }[] = [];
    for (const p of input.pessoas) {
      const email = p.email.trim().toLowerCase();
      if (emails.has(email)) {
        resultado.push({ email, situacao: "já faz parte da equipe" });
        continue;
      }
      const { email_dispatched } = await emitirConvite(ctx.supabase, {
        email,
        role: p.papel,
        organizationId: ctx.organizationId,
        orgName: (org?.display_name as string | null) ?? "",
        inviterId: quem,
        inviterName: "Implantação",
        requestId: ctx.requestId,
      });
      resultado.push({ email, situacao: email_dispatched ? "convite enviado por e-mail" : "convite criado; copie o link em Equipe" });
    }
    return { convites: resultado };
  },
};

// ─── Contatos ───────────────────────────────────────────────────────────────

const importarShape = {
  csv: z
    .string()
    .min(10)
    .max(2_000_000)
    .describe("O CSV com cabeçalho (nome, telefone, e-mail, etiquetas...), o mesmo formato da importação da tela. Até 500 linhas."),
};

export const crmImportarContatos: McpToolDefinition<typeof importarShape> = {
  name: "crm_importar_contatos",
  description:
    "Importa contatos de um CSV, com a mesma regra da importação da tela: linha inválida é pulada com o motivo, contato que já " +
    "existe conta como duplicado. Importar não abre conversa nem manda mensagem para ninguém.",
  inputSchema: importarShape,
  category: "write",
  requiresRole: "admin",
  requiresScope: "mcp:write",
  redigirParaAuditoria: (args) => ({ ...args, csv: `[${String((args as { csv?: string }).csv ?? "").length} caracteres]` }),
  handler: async (input, ctx) => {
    const r = await importarContatosDoCsv(ctx.supabase, {
      orgId: ctx.organizationId,
      texto: input.csv,
      criadoPor: await emissor(ctx),
      ator: { tipo: "api_token", userId: null, apiTokenId: ctx.apiTokenId },
      requestId: ctx.requestId,
      t,
    });
    if (!r.ok) throw new Error(r.mensagem);
    return r.resumo;
  },
};

// ─── Conexões ───────────────────────────────────────────────────────────────

export const crmEstadoDasConexoes: McpToolDefinition<Record<string, never>> = {
  name: "crm_estado_das_conexoes",
  description:
    "Os números e canais da empresa e o estado de cada um. Conectar um número novo é pela tela (Conexões), porque pede o QR no " +
    "celular; a resposta traz o endereço.",
  inputSchema: {},
  category: "read",
  requiresRole: "admin",
  requiresScope: "mcp:read",
  handler: async (_i, ctx) => {
    const { data, error } = await ctx.supabase
      .from("channel_sessions")
      .select("id, display_name, provider, status, archived_at")
      .eq("organization_id", ctx.organizationId)
      .is("archived_at", null);
    if (error) throw new Error("Não consegui ler as conexões.");
    return {
      conexoes: (data ?? []).map((c) => ({ id: c.id, nome: c.display_name, provedor: c.provider, estado: c.status })),
      conectar_numero_novo: "/app/connections",
    };
  },
};

export const ferramentasDeImplantacao: ReadonlyArray<McpToolDefinition> = [
  crmConfiguracaoGuiada,
  crmListarPacotesDeFunil,
  crmCriarFunil,
  crmCriarAgente,
  crmListarModelosDeAutomacao,
  crmImplantarAutomacao,
  crmConvidarPessoa,
  crmImportarContatos,
  crmEstadoDasConexoes,
] as unknown as ReadonlyArray<McpToolDefinition>;
