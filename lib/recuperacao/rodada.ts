/**
 * NAUTILUS (6.3 do pós-virada): a recuperação de lead, do negócio perdido à
 * resposta do cliente.
 *
 * - `abrirRecuperacao`: o negócio virou perdido (evento `lead.lost`) e a empresa
 *   ligou a recuperação. Nasce a agenda em `lead_recoveries`, com o 1º toque no
 *   dia do 1º passo.
 * - `rodarRecuperacao`: o cron faz os toques vencidos, um por agenda, com o canal
 *   escolhido na hora pela P7 (`canal.ts`), só em horário comercial do fuso da
 *   empresa. Contato bloqueado ou descadastrado para tudo, em todos os canais;
 *   anonimizado, pessoal ou que recusou marketing também (`motivoParaNaoTocar`).
 * - `respostaDaRecuperacao`: o cliente escreveu. A agenda fecha como respondida,
 *   o negócio volta ao funil com o motivo da perda na timeline, e a conversa
 *   entra no rodízio da equipe do número (a mesma regra da resposta de
 *   campanha, 6.2).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { beginServiceAtOrigin } from "@/lib/atendimento/origem";
import { audit } from "@/lib/audit";
import { recusouMarketing } from "@/lib/campanhas/elegibilidade";
import { contatoJaConversou } from "@/lib/channels/primeiro-contato";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";
import { montarEmail } from "@/lib/email-marketing/conteudo";
import { emailValido, hashesPossiveisDoEmail, tokenDeDescadastro } from "@/lib/email-marketing/descadastro";
import { enviarLote, type EmailDoLote } from "@/lib/email-marketing/resend";
import { linksDeDescadastro, remetenteDaCampanha } from "@/lib/email-marketing/rodada";
import { env } from "@/lib/env";
import { emitLeadActivity } from "@/lib/leads/activity-emitter";
import { logger } from "@/lib/logger";
import { OrgNaoOperanteError } from "@/lib/organizacao/operante";
import { configDaLigacaoIa } from "@/lib/voice/ligacao-ia/config";
import { pedirLigacaoDaIa } from "@/lib/voice/ligacao-ia/pedir";

import { canalDoToque, type CanalEscolhido } from "./canal";
import { configDaRecuperacao, dataDoPasso, textoDoPasso, type ConfigDaRecuperacao, type PassoDaRecuperacao } from "./config";

type Admin = SupabaseClient;

/** Horário em que um toque pode sair, no fuso da empresa. Fora dele, espera. */
export const HORA_DE_INICIO = 9;
export const HORA_DE_FIM = 20;

/** Quanto falta para o próximo horário permitido; 0 quando já é. */
export function esperaAteOHorario(agora: Date, fuso: string): number {
  const hora = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: fuso, hour: "2-digit", hourCycle: "h23" }).format(agora),
  );
  if (hora >= HORA_DE_INICIO && hora < HORA_DE_FIM) return 0;
  const horas = hora < HORA_DE_INICIO ? HORA_DE_INICIO - hora : 24 - hora + HORA_DE_INICIO;
  return horas * 3_600_000;
}

export type ResultadoDaAbertura =
  | "aberta"
  | "desligada"
  | "nao_perdido"
  | "sem_contato"
  | "bloqueado"
  | "fora_de_contato"
  | "ja_existe";

/** O que a recuperação lê do contato para decidir se pode tocar. */
export interface MarcasDoContato {
  is_blocked?: boolean | null;
  is_personal?: boolean | null;
  is_anonymized?: boolean | null;
  consent?: unknown;
}

/** As colunas de `contacts` que `motivoParaNaoTocar` precisa. */
const MARCAS_DO_CONTATO = "is_blocked, is_personal, is_anonymized, consent";

/**
 * Por que a recuperação NÃO pode tocar este contato; `null` quando pode.
 *
 * A recuperação é contato comercial com quem já foi cliente em potencial. Ficam
 * de fora quem pediu para parar (bloqueado), quem foi anonimizado, o contato
 * pessoal da equipe (que nunca entra em fluxo automático) e quem recusou
 * contato de marketing, com a MESMA régua da campanha (`recusouMarketing`).
 */
export function motivoParaNaoTocar(c: MarcasDoContato): string | null {
  if (c.is_anonymized) return "anonimizado";
  if (c.is_blocked) return "contato_fora_de_contato";
  if (c.is_personal) return "contato_pessoal";
  if (recusouMarketing(c.consent)) return "recusou_marketing";
  return null;
}

export async function abrirRecuperacao(
  admin: Admin,
  args: { organizationId: string; leadId: string; agora: Date },
): Promise<ResultadoDaAbertura> {
  const { data: org } = await admin.from("organizations").select("settings").eq("id", args.organizationId).maybeSingle();
  const config = configDaRecuperacao(org?.settings ?? null);
  if (!config.ligada) return "desligada";
  const { data: lead } = await admin
    .from("crm_leads")
    .select("id, status, contact_id")
    .eq("organization_id", args.organizationId)
    .eq("id", args.leadId)
    .maybeSingle();
  if (!lead || lead.status !== "lost") return "nao_perdido";
  if (!lead.contact_id) return "sem_contato";
  const { data: contato } = await admin
    .from("contacts")
    .select(MARCAS_DO_CONTATO)
    .eq("organization_id", args.organizationId)
    .eq("id", lead.contact_id)
    .maybeSingle();
  if (!contato || contato.is_blocked) return "bloqueado";
  if (motivoParaNaoTocar(contato as MarcasDoContato)) return "fora_de_contato";
  const primeiro = dataDoPasso(args.agora, config.passos, 0);
  if (!primeiro) return "desligada";
  const { error } = await admin.from("lead_recoveries").insert({
    organization_id: args.organizationId,
    lead_id: lead.id,
    contact_id: lead.contact_id,
    perdido_em: args.agora.toISOString(),
    passo: 0,
    proximo_em: primeiro.toISOString(),
  });
  if (error?.code === "23505") return "ja_existe";
  if (error) throw new Error(`recuperação: abrir — ${error.message}`);
  return "aberta";
}

interface Agenda {
  id: string;
  organization_id: string;
  lead_id: string;
  contact_id: string | null;
  perdido_em: string;
  passo: number;
}

interface Contato extends MarcasDoContato {
  id: string;
  name: string | null;
  display_name: string | null;
  phone_number: string | null;
  email: string | null;
}

async function fechar(admin: Admin, a: Agenda, situacao: "encerrada" | "parada", motivo: string, agora: Date) {
  await admin
    .from("lead_recoveries")
    .update({ situacao, motivo_do_fim: motivo, atualizada_em: agora.toISOString() })
    .eq("id", a.id)
    .eq("situacao", "ativa");
}

/** A sessão de WhatsApp em que o contato escreveu por último, se ainda está de pé. */
async function numeroEmQueConversou(admin: Admin, organizationId: string, contactId: string): Promise<string | null> {
  const { data } = await admin
    .from("conversations")
    .select("channel_session_id, last_inbound_at, channel_sessions:channel_session_id(provider, archived_at)")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("is_group", false)
    .not("last_inbound_at", "is", null)
    .order("last_inbound_at", { ascending: false })
    .limit(5);
  for (const c of (data ?? []) as Array<{ channel_session_id: string; channel_sessions: { provider?: string; archived_at?: string | null } | null }>) {
    // Só o WhatsApp não oficial manda texto livre fora da janela de 24h; a API
    // oficial pede modelo aprovado, que a recuperação ainda não monta.
    if (c.channel_sessions?.provider === "waha" && !c.channel_sessions.archived_at) return c.channel_session_id;
  }
  return null;
}

async function descadastrou(admin: Admin, organizationId: string, email: string | null): Promise<boolean> {
  if (!email || !emailValido(email)) return false;
  const { data } = await admin
    .from("email_descadastros")
    .select("email_hash")
    .eq("organization_id", organizationId)
    .in("email_hash", hashesPossiveisDoEmail(organizationId, email))
    .limit(1);
  return (data ?? []).length > 0;
}

async function tocarPorWhatsapp(admin: Admin, a: Agenda, contato: Contato, sessao: string, texto: string) {
  const boundary = await beginServiceAtOrigin(admin, a.organization_id, contato.id, sessao);
  await sendMessageHandler(
    admin,
    {
      organization_id: a.organization_id,
      serviceBoundary: boundary,
      proactiveContext: { organizationId: a.organization_id, contactId: contato.id, recuperacaoId: a.id },
      actor: { type: "webhook_source", id: `recuperacao:${a.id}` },
      requestId: `recuperacao:${a.id}:${a.passo}`,
    } as Parameters<typeof sendMessageHandler>[1],
    {
      conversation_id: boundary.conversation_id,
      type: "text",
      body: texto,
      metadata: { source: "recuperacao", lead_recovery_id: a.id, passo: a.passo, idempotency_key: `recuperacao:${a.id}:${a.passo}` },
    } as Parameters<typeof sendMessageHandler>[2],
  );
}

async function tocarPorEmail(
  admin: Admin,
  a: Agenda,
  contato: Contato,
  config: ConfigDaRecuperacao,
  texto: string,
  agora: Date,
  fuso: string,
): Promise<boolean> {
  const remetente = await remetenteDaCampanha(admin, {
    organization_id: a.organization_id,
    email_dominio_id: config.email.dominio_id,
    email_remetente: config.email.remetente,
    email_nome: config.email.nome,
  });
  if (!remetente || !contato.email) return false;
  const token = tokenDeDescadastro({ organizationId: a.organization_id, email: contato.email, campaignId: null }, env.INTERNAL_SECRET);
  const links = linksDeDescadastro(token);
  const montado = montarEmail({
    campanha: { formato: "simples", assunto: config.email.assunto || "Vamos retomar?", preCabecalho: null, texto, html: null },
    valores: { nome: nomeDoContato(contato), lead: null as never, contato: null as never },
    marca: remetente.marca,
    linkDescadastro: links.pagina,
    quando: { agora, fuso },
  });
  const email: EmailDoLote = {
    from: remetente.from,
    to: contato.email,
    subject: montado.assunto,
    html: montado.html,
    text: montado.texto,
    ...(remetente.replyTo ? { replyTo: remetente.replyTo } : {}),
    headers: { "List-Unsubscribe": `<${links.umClique}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    tags: [{ name: "recuperacao", value: a.id }],
  };
  const r = await enviarLote([email], `recuperacao:${a.id}:${a.passo}`);
  if (!r.ok) throw new Error(`recuperação: e-mail recusado — ${r.mensagem}`);
  return true;
}

async function tocarPorLigacao(
  admin: Admin,
  a: Agenda,
  contato: Contato,
  passo: PassoDaRecuperacao,
  agora: Date,
  iaLiga: boolean,
) {
  // NAUTILUS (6.6): com "a IA liga na recuperação" ligado, quem liga é a IA, no
  // horário de ligação da empresa. Se a regra disser não (sem agente de voz,
  // recusou ligação, já ligou hoje), o passo cai na tarefa de sempre.
  if (iaLiga) {
    const pedido = await pedirLigacaoDaIa(admin, {
      organizationId: a.organization_id,
      leadId: a.lead_id,
      motivo: "retomar",
      observacao: passo.motivo_do_momento ?? null,
      pedidaPor: { tipo: "recuperacao", id: a.id },
      agora,
    });
    if (pedido.ok) return;
    logger.info("[recuperacao] ligação da IA recusada, vira tarefa", { lead_recovery_id: a.id, motivo: pedido.motivo });
  }
  const { data: lead } = await admin.from("crm_leads").select("title, owner_user_id").eq("id", a.lead_id).maybeSingle();
  const { error } = await admin.from("crm_tasks").insert({
    organization_id: a.organization_id,
    title: `Ligar para ${nomeDoContato(contato) ?? contato.phone_number ?? "o contato"}: recuperação de "${lead?.title ?? "negócio perdido"}" (dia ${passo.dia})`,
    description: textoDoPasso(passo, null),
    due_date: agora.toISOString(),
    priority: "medium",
    status: "pending",
    lead_id: a.lead_id,
    contact_id: contato.id,
    assigned_to: lead?.owner_user_id ?? null,
  });
  if (error) throw new Error(`recuperação: tarefa de ligação — ${error.message}`);
}

export interface ResumoDaRodada {
  examinadas: number;
  tocadas: number;
  semCanal: number;
  fechadas: number;
  adiadas: number;
}

export async function rodarRecuperacao(
  admin: Admin,
  args: { agora: Date; orgsParadas: ReadonlySet<string>; limite?: number; requestId: string },
): Promise<ResumoDaRodada> {
  const resumo: ResumoDaRodada = { examinadas: 0, tocadas: 0, semCanal: 0, fechadas: 0, adiadas: 0 };
  const { data, error } = await admin
    .from("lead_recoveries")
    .select("id, organization_id, lead_id, contact_id, perdido_em, passo")
    .eq("situacao", "ativa")
    .lte("proximo_em", args.agora.toISOString())
    .order("proximo_em", { ascending: true })
    .limit(args.limite ?? 100);
  if (error) throw new Error(`recuperação: leitura — ${error.message}`);
  const orgs = new Map<string, { config: ConfigDaRecuperacao; fuso: string; iaLiga: boolean }>();
  const paradas = new Set(args.orgsParadas);

  for (const a of (data ?? []) as Agenda[]) {
    if (paradas.has(a.organization_id)) continue;
    resumo.examinadas += 1;
    let org = orgs.get(a.organization_id);
    if (!org) {
      const { data: o } = await admin.from("organizations").select("settings, timezone").eq("id", a.organization_id).maybeSingle();
      org = {
        config: configDaRecuperacao(o?.settings ?? null),
        fuso: (o?.timezone as string | null) || "America/Sao_Paulo",
        iaLiga: configDaLigacaoIa(o?.settings ?? null).na_recuperacao,
      };
      orgs.set(a.organization_id, org);
    }
    const espera = esperaAteOHorario(args.agora, org.fuso);
    if (espera > 0) {
      await admin
        .from("lead_recoveries")
        .update({ proximo_em: new Date(args.agora.getTime() + espera).toISOString() })
        .eq("id", a.id);
      resumo.adiadas += 1;
      continue;
    }
    if (!org.config.ligada) {
      await fechar(admin, a, "encerrada", "recuperacao_desligada", args.agora);
      resumo.fechadas += 1;
      continue;
    }
    const { data: lead } = await admin.from("crm_leads").select("status").eq("id", a.lead_id).maybeSingle();
    if (!lead || lead.status !== "lost") {
      await fechar(admin, a, "encerrada", "negocio_nao_esta_mais_perdido", args.agora);
      resumo.fechadas += 1;
      continue;
    }
    const { data: c } = a.contact_id
      ? await admin
          .from("contacts")
          .select(`id, name, display_name, phone_number, email, ${MARCAS_DO_CONTATO}`)
          .eq("organization_id", a.organization_id)
          .eq("id", a.contact_id)
          .maybeSingle()
      : { data: null };
    const contato = c as Contato | null;
    const foraDeContato = contato ? motivoParaNaoTocar(contato) : "contato_fora_de_contato";
    if (!contato || foraDeContato) {
      await fechar(admin, a, "parada", foraDeContato ?? "contato_fora_de_contato", args.agora);
      resumo.fechadas += 1;
      continue;
    }
    // "Pare" em qualquer canal para tudo: o descadastro do e-mail vale para o WhatsApp também.
    if (await descadastrou(admin, a.organization_id, contato.email)) {
      await fechar(admin, a, "parada", "descadastrou_do_email", args.agora);
      resumo.fechadas += 1;
      continue;
    }
    const passo = org.config.passos[a.passo];
    if (!passo) {
      await fechar(admin, a, "encerrada", "passos_acabaram", args.agora);
      resumo.fechadas += 1;
      continue;
    }

    const sessao = (await contatoJaConversou(admin, a.organization_id, contato.id))
      ? await numeroEmQueConversou(admin, a.organization_id, contato.id)
      : null;
    const emailPermitido = Boolean(contato.email && emailValido(contato.email) && org.config.email.dominio_id && org.config.email.remetente);
    let canal: CanalEscolhido = canalDoToque(passo.canal, { whatsappPermitido: sessao !== null, emailPermitido });
    const texto = textoDoPasso(passo, (nomeDoContato(contato) ?? "").split(" ")[0] || null);

    // ANTES do envio: o rodízio é pedido dentro de `fn_service_begin`, e é esta
    // marca que o faz esperar a resposta (`rodizio.ts`).
    if (canal === "whatsapp") {
      await admin.from("lead_recoveries").update({ ultimo_toque_em: args.agora.toISOString() }).eq("id", a.id);
    }
    try {
      if (canal === "whatsapp" && sessao) await tocarPorWhatsapp(admin, a, contato, sessao, texto);
      else if (canal === "email" && !(await tocarPorEmail(admin, a, contato, org.config, texto, args.agora, org.fuso))) canal = "nenhum";
      else if (canal === "ligacao") await tocarPorLigacao(admin, a, contato, passo, args.agora, org.iaLiga);
    } catch (err) {
      // A empresa parou entre a varredura e o envio: o toque não conta e o passo
      // não anda. Volta na rodada seguinte, se ela voltar a operar.
      if (err instanceof OrgNaoOperanteError) {
        paradas.add(a.organization_id);
        continue;
      }
      logger.error("[recuperacao] toque falhou", {
        lead_recovery_id: a.id,
        organization_id: a.organization_id,
        canal,
        error: err instanceof Error ? err.message : String(err),
      });
      canal = "nenhum";
    }

    const seguinte = dataDoPasso(new Date(a.perdido_em), org.config.passos, a.passo + 1);
    await admin
      .from("lead_recoveries")
      .update({
        passo: a.passo + 1,
        ultimo_toque_em: args.agora.toISOString(),
        ultimo_canal: canal,
        atualizada_em: args.agora.toISOString(),
        ...(seguinte
          ? { proximo_em: new Date(Math.max(seguinte.getTime(), args.agora.getTime() + 3_600_000)).toISOString() }
          : { situacao: "encerrada", motivo_do_fim: "passos_acabaram" }),
      })
      .eq("id", a.id)
      .eq("situacao", "ativa");
    if (canal === "nenhum") resumo.semCanal += 1;
    else {
      resumo.tocadas += 1;
      await audit({
        action: "recuperacao.toque_feito",
        organizationId: a.organization_id,
        resourceType: "crm_lead",
        resourceId: a.lead_id,
        requestId: args.requestId,
        metadata: { lead_recovery_id: a.id, passo: a.passo, dia: passo.dia, canal },
      });
    }
  }
  return resumo;
}

/**
 * O cliente escreveu. Devolve `true` quando havia recuperação ativa para ele.
 *
 * Se a entrada da mensagem já criou um negócio novo para o contato, ele herda o
 * vínculo com o perdido (`retomado_de_lead_id`); senão o perdido volta para a
 * primeira etapa aberta do funil. Nos dois casos o motivo da perda vai para a
 * timeline do negócio que ficou aberto.
 */
export async function respostaDaRecuperacao(
  admin: Admin,
  args: { organizationId: string; contactId: string; conversationId: string | null; agora: Date },
): Promise<boolean> {
  const { data } = await admin
    .from("lead_recoveries")
    .select("id, lead_id, passo")
    .eq("organization_id", args.organizationId)
    .eq("contact_id", args.contactId)
    .eq("situacao", "ativa");
  const ativas = (data ?? []) as Array<{ id: string; lead_id: string; passo: number }>;
  if (ativas.length === 0) return false;

  for (const r of ativas) {
    const { data: fechou } = await admin
      .from("lead_recoveries")
      .update({ situacao: "respondida", motivo_do_fim: "cliente_respondeu", atualizada_em: args.agora.toISOString() })
      .eq("id", r.id)
      .eq("situacao", "ativa")
      .select("id");
    if (!fechou || fechou.length === 0) continue;

    const { data: perdido } = await admin
      .from("crm_leads")
      .select("id, status, pipeline_id, lost_reason")
      .eq("organization_id", args.organizationId)
      .eq("id", r.lead_id)
      .maybeSingle();
    if (!perdido) continue;
    const motivo = (perdido.lost_reason as string | null)?.trim() || "sem motivo registrado";

    const { data: aberto } = await admin
      .from("crm_leads")
      .select("id, retomado_de_lead_id")
      .eq("organization_id", args.organizationId)
      .eq("contact_id", args.contactId)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let leadQueFicou: string | null = null;
    if (aberto) {
      if (!aberto.retomado_de_lead_id) {
        await admin.from("crm_leads").update({ retomado_de_lead_id: perdido.id }).eq("id", aberto.id);
      }
      leadQueFicou = aberto.id as string;
    } else if (perdido.status === "lost") {
      const { data: etapa } = await admin
        .from("crm_stages")
        .select("id")
        .eq("pipeline_id", perdido.pipeline_id)
        .eq("is_won", false)
        .eq("is_lost", false)
        .eq("is_archived", false)
        .order("position", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (etapa) {
        const { error } = await admin
          .from("crm_leads")
          .update({ stage_id: etapa.id, stage_changed_at: args.agora.toISOString() })
          .eq("id", perdido.id)
          .eq("status", "lost");
        if (!error) leadQueFicou = perdido.id as string;
        else logger.error("[recuperacao] reabrir o negócio falhou", { lead_id: perdido.id, error: error.message });
      }
    }

    if (leadQueFicou) {
      const atividade = await emitLeadActivity(admin, {
        organizationId: args.organizationId,
        leadId: leadQueFicou,
        contactId: args.contactId,
        type: "note",
        sourceModule: "recuperacao",
        sourceId: r.id,
        actor: { type: "api_token", id: "recuperacao" },
        reason: `O cliente respondeu à recuperação (passo ${r.passo}). Motivo da perda anterior: ${motivo}.`,
        payload: { lead_recovery_id: r.id, lead_perdido_id: perdido.id, motivo_da_perda: motivo },
      });
      if (!atividade.ok) {
        logger.error("[recuperacao] atividade da resposta falhou", { lead_id: leadQueFicou, error: atividade.error });
      }
    }
    await audit({
      action: "recuperacao.cliente_respondeu",
      organizationId: args.organizationId,
      resourceType: "crm_lead",
      resourceId: leadQueFicou ?? perdido.id,
      requestId: `recuperacao:${r.id}:resposta`,
      metadata: { lead_recovery_id: r.id, lead_perdido_id: perdido.id, reaberto: leadQueFicou === perdido.id },
    });
  }

  // A conversa entra no rodízio da equipe do número; com dono, a função do banco não faz nada.
  if (args.conversationId) {
    const { error } = await admin.rpc("fn_request_channel_routing", {
      p_org: args.organizationId,
      p_conversation: args.conversationId,
    });
    if (error) throw new Error(`recuperação: pedido de rodízio — ${error.message}`);
  }
  return true;
}
