/**
 * NAUTILUS (Bloco 3 do pós-virada): A IA DA BARRA PROPÕE, A PESSOA CONFIRMA.
 *
 * A barra "Peça ou procure" passou a aceitar quatro pedidos de ação, os da
 * decisão P2 do Vinicius (01/11/2026): mover negócio de etapa, criar tarefa,
 * marcar na agenda e etiquetar conversa. Nada que mande mensagem a cliente.
 *
 * O desenho, em três passos:
 *
 * 1. O modelo recebe ferramentas SEM `execute` (`FERRAMENTAS_DE_PROPOSTA`): ele
 *    só consegue devolver o pedido estruturado, nunca fazer. É a mesma
 *    separação por ausência da pergunta só de leitura.
 * 2. O servidor confere cada id com a RLS de quem pediu e monta a `Proposta`:
 *    o texto que diz o que vai mudar e a chamada exata à rota que a TELA usa.
 * 3. Quem confirma é a pessoa. O navegador chama a rota da tela
 *    (`chamadaDaProposta`), com as permissões, o histórico (`api_audit_log`) e a
 *    idempotência dela. O desfazer (`chamadaDeDesfazer`) é outra chamada às
 *    mesmas rotas, montada com a resposta da primeira.
 *
 * Marcar na agenda cria um compromisso da EQUIPE, sem contato e sem convidado:
 * o lembrete ao cliente (`cron/agenda-reminder`) só sai para compromisso com
 * `contact_id`, e é assim que esta ação nunca chega ao cliente.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

import { tagDeIdioma } from "@/lib/i18n/datas";
import type { Idioma } from "@/lib/i18n/idiomas";
import { midpoint } from "@/lib/kanban/fractional-indexing";
import { conversationTagSchema } from "@/lib/schemas/messaging";

export const FERRAMENTAS_DE_PROPOSTA = {
  propor_mover_negocio: tool({
    description: "Propõe mover um negócio para outra etapa do mesmo funil. A pessoa confirma antes.",
    inputSchema: z.object({
      negocio_id: z.string().describe("o id do negócio, da lista negocios"),
      etapa_id: z.string().describe("o id da etapa de destino, da lista etapas, do mesmo funil do negócio"),
    }),
  }),
  propor_criar_tarefa: tool({
    description: "Propõe criar uma tarefa para quem está pedindo. A pessoa confirma antes.",
    inputSchema: z.object({
      titulo: z.string().describe("o que fazer, em uma linha"),
      prazo: z.string().optional().describe("data e hora do prazo em ISO-8601 com o fuso de agora, se a pessoa disse"),
      negocio_id: z.string().optional().describe("o id do negócio ligado à tarefa, se a pessoa citou um"),
    }),
  }),
  propor_marcar_na_agenda: tool({
    description:
      "Propõe marcar um compromisso da equipe na agenda de quem está pedindo. Não avisa cliente nenhum. A pessoa confirma antes.",
    inputSchema: z.object({
      titulo: z.string().describe("o assunto do compromisso"),
      inicio: z.string().describe("data e hora de início em ISO-8601 com o fuso de agora"),
      tipo_id: z.string().optional().describe("o id do tipo de agendamento, da lista tipos_de_agendamento"),
      duracao_minutos: z.number().int().optional().describe("a duração, se a pessoa disse"),
    }),
  }),
  propor_etiquetar_conversa: tool({
    description: "Propõe pôr uma etiqueta numa conversa. A pessoa confirma antes.",
    inputSchema: z.object({
      conversa_id: z.string().describe("o id da conversa, da lista conversas_recentes"),
      etiqueta: z.string().describe("a etiqueta, de preferência uma de etiquetas_da_empresa"),
    }),
  }),
} satisfies ToolSet;

export type NomeDaFerramenta = keyof typeof FERRAMENTAS_DE_PROPOSTA;

export type Proposta =
  | {
      tipo: "mover_negocio";
      resumo: string;
      negocio_id: string;
      de_etapa_id: string;
      para_etapa_id: string;
      posicao_original: number;
      posicao_no_destino: number;
      atualizado_em: string;
    }
  | { tipo: "criar_tarefa"; resumo: string; titulo: string; prazo: string | null; negocio_id: string | null; para: string }
  | {
      tipo: "marcar_na_agenda";
      resumo: string;
      titulo: string;
      inicio: string;
      tipo_id: string;
      duracao_minutos: number | null;
      para: string;
    }
  | { tipo: "etiquetar_conversa"; resumo: string; conversa_id: string; etiquetas_antes: string[]; etiquetas_depois: string[] };

/** Quando o pedido não vira proposta: a frase que a barra mostra no lugar. */
export class PedidoRecusado extends Error {}

const UUID = z.string().uuid();
const ISO = z.string().datetime({ offset: true });

function formatarQuando(iso: string, fuso: string, idioma: Idioma): string {
  return new Intl.DateTimeFormat(tagDeIdioma(idioma), {
    timeZone: fuso,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Frase inteira traduzida, com os nomes preenchidos depois (nunca pedaço de frase). */
function preencher(modelo: string, valores: Record<string, string | number>): string {
  return Object.entries(valores).reduce((texto, [chave, valor]) => texto.split(`{${chave}}`).join(String(valor)), modelo);
}

export interface CtxDaProposta {
  orgId: string;
  userId: string;
  fuso: string;
  idioma: Idioma;
  t: (texto: string) => string;
}

/**
 * Do pedido do modelo à proposta conferida. Toda leitura usa o cliente com a
 * RLS de quem pediu: um id de outra empresa, ou que a pessoa não vê, vira
 * "não encontrei", nunca uma proposta.
 */
export async function montarProposta(
  supabase: SupabaseClient,
  nome: string,
  entrada: unknown,
  ctx: CtxDaProposta,
): Promise<Proposta> {
  const { t } = ctx;
  const args = (entrada ?? {}) as Record<string, unknown>;

  if (nome === "propor_mover_negocio") {
    const negocioId = UUID.safeParse(args.negocio_id);
    const etapaId = UUID.safeParse(args.etapa_id);
    if (!negocioId.success || !etapaId.success) throw new PedidoRecusado(t("Não encontrei esse negócio ou essa etapa."));
    const { data: negocio } = await supabase
      .from("crm_leads")
      .select("id, title, pipeline_id, stage_id, position_in_stage, updated_at")
      .eq("organization_id", ctx.orgId)
      .eq("id", negocioId.data)
      .maybeSingle();
    if (!negocio) throw new PedidoRecusado(t("Não encontrei esse negócio."));
    const { data: etapas } = await supabase
      .from("crm_stages")
      .select("id, name, pipeline_id")
      .eq("organization_id", ctx.orgId)
      .in("id", [negocio.stage_id, etapaId.data]);
    const destino = (etapas ?? []).find((e) => e.id === etapaId.data);
    const origem = (etapas ?? []).find((e) => e.id === negocio.stage_id);
    if (!destino || destino.pipeline_id !== negocio.pipeline_id) {
      throw new PedidoRecusado(t("Essa etapa não é do funil deste negócio."));
    }
    if (destino.id === negocio.stage_id) throw new PedidoRecusado(t("O negócio já está nessa etapa."));
    // Fim da coluna de destino, como o arrasto da tela quando solta o card por último.
    const { data: ultimo } = await supabase
      .from("crm_leads")
      .select("position_in_stage")
      .eq("organization_id", ctx.orgId)
      .eq("stage_id", destino.id)
      .order("position_in_stage", { ascending: false })
      .limit(1)
      .maybeSingle();
    return {
      tipo: "mover_negocio",
      resumo: preencher(t('Mover o negócio "{negocio}" de {de} para {para}.'), {
        negocio: negocio.title,
        de: origem?.name ?? "?",
        para: destino.name,
      }),
      negocio_id: negocio.id,
      de_etapa_id: negocio.stage_id,
      para_etapa_id: destino.id,
      posicao_original: Number(negocio.position_in_stage ?? 0),
      posicao_no_destino: midpoint(ultimo ? Number(ultimo.position_in_stage) : null, null),
      atualizado_em: negocio.updated_at,
    };
  }

  if (nome === "propor_criar_tarefa") {
    const titulo = z.string().trim().min(1).max(255).safeParse(args.titulo);
    if (!titulo.success) throw new PedidoRecusado(t("Diga o que a tarefa deve ser."));
    const prazo = args.prazo === undefined || args.prazo === "" ? null : ISO.safeParse(args.prazo);
    if (prazo && !prazo.success) throw new PedidoRecusado(t("Não entendi a data do prazo. Diga o dia e a hora."));
    let negocio: { id: string; title: string } | null = null;
    if (args.negocio_id) {
      const id = UUID.safeParse(args.negocio_id);
      const { data } = id.success
        ? await supabase.from("crm_leads").select("id, title").eq("organization_id", ctx.orgId).eq("id", id.data).maybeSingle()
        : { data: null };
      if (!data) throw new PedidoRecusado(t("Não encontrei esse negócio."));
      negocio = data;
    }
    const partes = [preencher(t('Criar a tarefa "{titulo}" para você.'), { titulo: titulo.data })];
    if (prazo) partes.push(preencher(t("Prazo: {quando}."), { quando: formatarQuando(prazo.data, ctx.fuso, ctx.idioma) }));
    if (negocio) partes.push(preencher(t('Ligada ao negócio "{negocio}".'), { negocio: negocio.title }));
    return {
      tipo: "criar_tarefa",
      resumo: partes.join(" "),
      titulo: titulo.data,
      prazo: prazo ? prazo.data : null,
      negocio_id: negocio?.id ?? null,
      para: ctx.userId,
    };
  }

  if (nome === "propor_marcar_na_agenda") {
    const titulo = z.string().trim().min(1).max(200).safeParse(args.titulo);
    const inicio = ISO.safeParse(args.inicio);
    if (!titulo.success) throw new PedidoRecusado(t("Diga o assunto do compromisso."));
    if (!inicio.success) throw new PedidoRecusado(t("Não entendi o dia e a hora do compromisso."));
    const { data: tipos } = await supabase
      .from("calendar_event_types")
      .select("id, name, duration_minutes")
      .eq("organization_id", ctx.orgId)
      .eq("is_active", true)
      .order("name");
    const tipo = (tipos ?? []).find((x) => x.id === args.tipo_id) ?? (tipos ?? [])[0];
    if (!tipo) throw new PedidoRecusado(t("A agenda ainda não tem um tipo de agendamento. Crie um em Agenda › Tipos."));
    const duracao = z.number().int().min(5).max(24 * 60).safeParse(args.duracao_minutos);
    const minutos = duracao.success ? duracao.data : Number(tipo.duration_minutes);
    return {
      tipo: "marcar_na_agenda",
      resumo: `${preencher(t('Marcar "{titulo}" na sua agenda em {quando}, {minutos} min ({tipo}).'), {
        titulo: titulo.data,
        quando: formatarQuando(inicio.data, ctx.fuso, ctx.idioma),
        minutos,
        tipo: tipo.name,
      })} ${t("Nenhum cliente é avisado.")}`,
      titulo: titulo.data,
      inicio: inicio.data,
      tipo_id: tipo.id,
      duracao_minutos: duracao.success ? duracao.data : null,
      para: ctx.userId,
    };
  }

  if (nome === "propor_etiquetar_conversa") {
    const conversaId = UUID.safeParse(args.conversa_id);
    const etiqueta = conversationTagSchema.safeParse(args.etiqueta);
    if (!conversaId.success) throw new PedidoRecusado(t("Não encontrei essa conversa."));
    if (!etiqueta.success) throw new PedidoRecusado(t("Diga a etiqueta, com até 40 letras."));
    const { data: conversa } = await supabase
      .from("conversations")
      .select("id, tags, contacts(name, display_name, phone_number)")
      .eq("organization_id", ctx.orgId)
      .eq("id", conversaId.data)
      .maybeSingle();
    if (!conversa) throw new PedidoRecusado(t("Não encontrei essa conversa."));
    const antes = ((conversa.tags as string[] | null) ?? []).slice();
    if (antes.includes(etiqueta.data)) throw new PedidoRecusado(t("A conversa já tem essa etiqueta."));
    if (antes.length >= 20) throw new PedidoRecusado(t("A conversa já tem 20 etiquetas, o máximo."));
    const contato = conversa.contacts as { name?: string | null; display_name?: string | null; phone_number?: string | null } | null;
    const quem = contato?.display_name || contato?.name || contato?.phone_number || t("o contato");
    return {
      tipo: "etiquetar_conversa",
      resumo: preencher(t('Pôr a etiqueta "{etiqueta}" na conversa com {contato}.'), { etiqueta: etiqueta.data, contato: quem }),
      conversa_id: conversa.id,
      etiquetas_antes: antes,
      etiquetas_depois: [...antes, etiqueta.data],
    };
  }

  throw new PedidoRecusado(t("Ainda não sei fazer esse pedido."));
}

export interface Chamada {
  metodo: "POST" | "PATCH" | "DELETE";
  caminho: string;
  corpo: Record<string, unknown>;
}

/** A chamada que o "Confirmar" faz: a mesma rota e o mesmo corpo da tela. */
export function chamadaDaProposta(p: Proposta): Chamada {
  switch (p.tipo) {
    case "mover_negocio":
      return {
        metodo: "POST",
        caminho: `/api/v1/leads/${p.negocio_id}/move`,
        corpo: { stage_id: p.para_etapa_id, position_in_stage: p.posicao_no_destino, expected_updated_at: p.atualizado_em },
      };
    case "criar_tarefa":
      return {
        metodo: "POST",
        caminho: "/api/v1/tasks",
        corpo: { title: p.titulo, due_date: p.prazo, lead_id: p.negocio_id, assigned_to: p.para },
      };
    case "marcar_na_agenda":
      return {
        metodo: "POST",
        caminho: "/api/v1/agenda/agendamentos",
        corpo: {
          event_type_id: p.tipo_id,
          starts_at: p.inicio,
          owner_user_id: p.para,
          title: p.titulo,
          ...(p.duracao_minutos ? { duration_minutes: p.duracao_minutos } : {}),
        },
      };
    case "etiquetar_conversa":
      return { metodo: "PATCH", caminho: `/api/v1/conversations/${p.conversa_id}`, corpo: { tags: p.etiquetas_depois } };
  }
}

/**
 * A chamada que o "Desfazer" faz, montada com a resposta do "Confirmar".
 * `null` quando a resposta não trouxe o que o desfazer precisa: a barra então
 * não oferece o botão, em vez de oferecer um que falharia.
 */
export function chamadaDeDesfazer(p: Proposta, resposta: unknown, motivo: string): Chamada | null {
  const dado = (resposta ?? {}) as Record<string, unknown>;
  // A tarefa volta embrulhada (`{ task }`); o compromisso, solto.
  const linha = (dado.task ?? dado) as Record<string, unknown>;
  const id = typeof linha.id === "string" ? linha.id : null;
  switch (p.tipo) {
    case "mover_negocio": {
      const atualizado = typeof dado.updated_at === "string" ? dado.updated_at : null;
      if (!atualizado) return null;
      return {
        metodo: "POST",
        caminho: `/api/v1/leads/${p.negocio_id}/move`,
        corpo: { stage_id: p.de_etapa_id, position_in_stage: p.posicao_original, expected_updated_at: atualizado },
      };
    }
    case "criar_tarefa":
      return id ? { metodo: "DELETE", caminho: `/api/v1/tasks/${id}`, corpo: {} } : null;
    case "marcar_na_agenda":
      return id ? { metodo: "DELETE", caminho: "/api/v1/agenda/agendamentos", corpo: { id, reason: motivo } } : null;
    case "etiquetar_conversa":
      return { metodo: "PATCH", caminho: `/api/v1/conversations/${p.conversa_id}`, corpo: { tags: p.etiquetas_antes } };
  }
}
