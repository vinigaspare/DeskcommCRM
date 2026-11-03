/**
 * NAUTILUS 6.7: A CONFIGURAÇÃO GUIADA.
 *
 * Tudo o que uma empresa precisa ter para começar, cada item marcado pelo que
 * existe no banco, nunca por um "feito" manual: o WhatsApp está conectado ou
 * não está. Serve à pessoa (Configurações › Configuração guiada) e ao MCP de
 * quem implanta (`configuracao_guiada`), que leem a MESMA lista, então os dois
 * nunca discordam do que falta.
 *
 * Os "Primeiros passos" do Início são o começo desta lista (os quatro itens
 * que ninguém pode pular); esta é a lista inteira.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { channelBrand } from "@/lib/channels/presentation";

export const ITENS_DA_CONFIGURACAO = [
  "whatsapp",
  "equipe",
  "horarios",
  "funil",
  "tipos_de_agenda",
  "agente",
  "conhecimento",
  "automacao",
  "metas",
  "contatos",
] as const;
export type ItemDaConfiguracao = (typeof ITENS_DA_CONFIGURACAO)[number];

export interface DescricaoDoItem {
  titulo: string;
  /** O que o item quer dizer, numa frase para quem nunca configurou. */
  detalhe: string;
  /** A tela que resolve. */
  onde: string;
  /** Sem ele a empresa não atende; os outros melhoram o atendimento. */
  essencial: boolean;
}

export const DESCRICAO_DOS_ITENS: Record<ItemDaConfiguracao, DescricaoDoItem> = {
  whatsapp: {
    titulo: "Conectar o WhatsApp",
    detalhe: "O número da empresa, para as conversas chegarem aqui.",
    onde: "/app/connections",
    essencial: true,
  },
  equipe: {
    titulo: "Chamar a equipe",
    detalhe: "Quem atende junto com você, cada um com o seu acesso.",
    onde: "/app/team",
    essencial: true,
  },
  horarios: {
    titulo: "Publicar os horários de atendimento",
    detalhe: "Os dias e horas de cada pessoa, para a agenda e o rodízio saberem quem está.",
    onde: "/app/team",
    essencial: false,
  },
  funil: {
    titulo: "Montar o funil",
    detalhe: "As etapas por onde o cliente passa até fechar.",
    onde: "/app/kanban",
    essencial: true,
  },
  tipos_de_agenda: {
    titulo: "Criar os tipos de agendamento",
    detalhe: "O que o cliente pode marcar (consulta, visita, reunião) e quanto tempo dura.",
    onde: "/app/settings/tenant/agenda",
    essencial: false,
  },
  agente: {
    titulo: "Ligar a IA",
    detalhe: "O agente que responde quando ninguém da equipe pode.",
    onde: "/app/ai/agents",
    essencial: true,
  },
  conhecimento: {
    titulo: "Ensinar a IA sobre a empresa",
    detalhe: "Preços, serviços e perguntas frequentes, para a IA responder com o que é da empresa.",
    onde: "/app/ai/knowledge/sources",
    essencial: false,
  },
  automacao: {
    titulo: "Ligar uma automação",
    detalhe: "Uma tarefa que se repete e que o sistema pode fazer sozinho.",
    onde: "/app/webhooks",
    essencial: false,
  },
  metas: {
    titulo: "Definir as metas",
    detalhe: "Quanto vender no mês e quantas agendas marcar por dia, para o painel medir.",
    onde: "/app/settings/metas",
    essencial: false,
  },
  contatos: {
    titulo: "Trazer os contatos",
    detalhe: "A base de clientes que a empresa já tem, importada de uma planilha.",
    onde: "/app/imports",
    essencial: false,
  },
};

export interface FatosDaConfiguracao {
  canais: { provider: string | null; social_platform?: string | null; status: string | null }[];
  membros: number;
  convites: number;
  horarios: { schedule: unknown }[];
  funis: number;
  tiposDeAgenda: number;
  agentes: { published_version_id: string | null; is_active: boolean | null; paused_at: string | null; archived_at: string | null }[];
  fontesDeConhecimento: number;
  automacoesLigadas: number;
  metas: number;
  contatos: number;
}

/** Horário publicado = a linha da pessoa tem algum dia preenchido (o padrão do banco é `{}`). */
function temHorario(schedule: unknown): boolean {
  return !!schedule && typeof schedule === "object" && Object.keys(schedule as object).length > 0;
}

export function itensFeitos(f: FatosDaConfiguracao): Record<ItemDaConfiguracao, boolean> {
  return {
    whatsapp: f.canais.some((c) => c.status === "WORKING" && channelBrand(c) === "whatsapp"),
    equipe: f.membros > 1 || f.convites > 0,
    horarios: f.horarios.some((h) => temHorario(h.schedule)),
    funil: f.funis > 0,
    tipos_de_agenda: f.tiposDeAgenda > 0,
    agente: f.agentes.some((a) => a.published_version_id && a.is_active && !a.paused_at && !a.archived_at),
    conhecimento: f.fontesDeConhecimento > 0,
    automacao: f.automacoesLigadas > 0,
    metas: f.metas > 0,
    contatos: f.contatos > 0,
  };
}

export interface ConfiguracaoGuiada {
  itens: { id: ItemDaConfiguracao; feito: boolean; essencial: boolean; titulo: string; detalhe: string; onde: string }[];
  feitos: number;
  total: number;
}

export function montarConfiguracao(feitos: Record<ItemDaConfiguracao, boolean>): ConfiguracaoGuiada {
  const itens = ITENS_DA_CONFIGURACAO.map((id) => ({ id, feito: feitos[id], ...DESCRICAO_DOS_ITENS[id] }));
  return { itens, feitos: itens.filter((i) => i.feito).length, total: itens.length };
}

/**
 * Lê os fatos e monta a lista. `null` quando alguma leitura falhou: uma lista
 * com item marcado como "a fazer" por erro de leitura mandaria refazer o que já
 * está feito.
 */
export async function carregarConfiguracaoGuiada(
  supabase: SupabaseClient,
  orgId: string,
): Promise<ConfiguracaoGuiada | null> {
  const contar = (tabela: string) =>
    supabase.from(tabela).select("id", { count: "exact", head: true }).eq("organization_id", orgId);
  const [canais, membros, convites, horarios, funis, tipos, agentes, fontes, automacoes, metas, contatos] =
    await Promise.all([
      supabase.from("channel_sessions").select("provider, status, metadata").eq("organization_id", orgId),
      supabase.from("user_organizations").select("user_id", { count: "exact", head: true }).eq("organization_id", orgId),
      contar("team_invites"),
      supabase.from("attendant_availability").select("schedule").eq("organization_id", orgId).limit(200),
      contar("crm_pipelines").eq("is_archived", false),
      contar("calendar_event_types").eq("is_active", true),
      supabase.from("ai_agents").select("published_version_id, is_active, paused_at, archived_at").eq("organization_id", orgId),
      contar("ai_knowledge_sources").eq("is_active", true),
      contar("automation_rules").eq("is_active", true),
      contar("crm_metas"),
      // Contato de grupo não é cliente: nasce quando um grupo é ligado.
      contar("contacts").is("is_merged_into", null).neq("kind", "whatsapp_group"),
    ]);
  const leituras = [canais, membros, convites, horarios, funis, tipos, agentes, fontes, automacoes, metas, contatos];
  if (leituras.some((r) => r.error)) return null;
  return montarConfiguracao(
    itensFeitos({
      canais: (canais.data ?? []).map((c) => ({
        provider: c.provider as string | null,
        status: c.status as string | null,
        social_platform: ((c.metadata ?? {}) as { social_platform?: string }).social_platform ?? null,
      })),
      membros: membros.count ?? 0,
      convites: convites.count ?? 0,
      horarios: (horarios.data ?? []) as { schedule: unknown }[],
      funis: funis.count ?? 0,
      tiposDeAgenda: tipos.count ?? 0,
      agentes: (agentes.data ?? []) as FatosDaConfiguracao["agentes"],
      fontesDeConhecimento: fontes.count ?? 0,
      automacoesLigadas: automacoes.count ?? 0,
      metas: metas.count ?? 0,
      contatos: contatos.count ?? 0,
    }),
  );
}
