/**
 * NAUTILUS: A RODADA DA CAMPANHA DE E-MAIL — chamada pela rodada das campanhas
 * (`lib/campanhas/rodada.ts`), uma vez por minuto, para cada campanha de e-mail
 * em andamento.
 *
 * Por rodada, um lote de até 100 (o máximo do Resend), respeitando a janela de
 * horário e os tetos diário e por hora da campanha, no fuso da empresa. O
 * intervalo entre mensagens do WhatsApp não vale aqui: e-mail não tem número
 * para proteger.
 *
 * Cada destinatário é conferido DE NOVO antes de sair (bloqueado, pessoal,
 * anonimizado, recusou marketing, descadastrado do e-mail, e-mail trocado ou
 * apagado), reservado (`pending → sending`, condicional, então duas rodadas não
 * mandam o mesmo) e montado com o link de descadastro dele. O lote leva uma
 * chave de idempotência: se a rodada cair depois do envio e antes de gravar, a
 * próxima repete a chave e o Resend devolve o mesmo resultado em vez de mandar
 * de novo.
 *
 * Sem domínio verificado, a campanha pausa com o motivo e nada sai.
 */
import { createHash } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { remetenteDaOrganizacaoDeSettings } from "@/lib/email/remetente-da-organizacao";
import { marcaDaSaida } from "@/lib/branding/saida";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { motivoParaExcluir, recusouMarketing, statusDaSaida } from "@/lib/campanhas/elegibilidade";
import { camposUsadosNoTexto } from "@/lib/campanhas/renderizador";
import { camposDoDestinatario } from "@/lib/campanhas/consulta-de-audiencia";
import { estadoDeEnvio } from "@/lib/campanhas/rodada";
import { podeMandarAgora } from "@/lib/campanhas/ritmo";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";

import { montarEmail, type FormatoDeEmail, type MarcaDoEmail } from "./conteudo";
import { tokenDeDescadastro } from "./descadastro";
import { descadastradosEntre } from "./eventos";
import { enviarLote, ResendNaoConfigurado, TAMANHO_DO_LOTE, type EmailDoLote } from "./resend";

const FUSO_PADRAO = "America/Sao_Paulo";

export interface CampanhaDeEmailRow {
  id: string;
  organization_id: string;
  name: string;
  message_body: string | null;
  email_assunto: string | null;
  email_pre_cabecalho: string | null;
  email_formato: FormatoDeEmail | null;
  email_html: string | null;
  email_dominio_id: string | null;
  email_remetente: string | null;
  email_nome: string | null;
  janela_inicio_hora: number | null;
  janela_fim_hora: number | null;
  teto_diario: number | null;
  teto_horario: number | null;
}

export const COLUNAS_DA_CAMPANHA_DE_EMAIL =
  "id, organization_id, name, message_body, email_assunto, email_pre_cabecalho, email_formato, email_html, " +
  "email_dominio_id, email_remetente, email_nome, janela_inicio_hora, janela_fim_hora, teto_diario, teto_horario";

export interface ResultadoDaCampanhaDeEmail {
  enviadas: number;
  pulados: number;
  concluidas: number;
  detalhe: string;
}

interface DestinatarioDoEmail {
  id: string;
  contact_id: string;
  recipient_address: string | null;
  variables: unknown;
  contacts: {
    name: string | null;
    display_name: string | null;
    email: string | null;
    is_blocked: boolean;
    is_personal: boolean;
    is_anonymized: boolean;
    consent: unknown;
  } | null;
}

/** Fuso da empresa (a janela e o dia do teto são os dela). */
async function fusoDaEmpresa(admin: SupabaseClient, organizationId: string): Promise<string> {
  const { data } = await admin.from("organizations").select("timezone").eq("id", organizationId).maybeSingle();
  const tz = ((data as { timezone?: string | null } | null)?.timezone ?? "").trim();
  if (!tz) return FUSO_PADRAO;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return FUSO_PADRAO;
  }
}

/** O remetente, a marca e o responder-para da campanha. `null` = sem domínio verificado. */
export async function remetenteDaCampanha(
  admin: SupabaseClient,
  c: Pick<CampanhaDeEmailRow, "organization_id" | "email_dominio_id" | "email_remetente" | "email_nome">,
): Promise<{ from: string; replyTo: string | null; marca: MarcaDoEmail } | null> {
  if (!c.email_dominio_id || !c.email_remetente) return null;
  const { data: dominio } = await admin
    .from("email_dominios")
    .select("dominio, status")
    .eq("organization_id", c.organization_id)
    .eq("id", c.email_dominio_id)
    .maybeSingle();
  const d = dominio as { dominio: string; status: string } | null;
  if (!d || d.status !== "verified") return null;
  const { data: org } = await admin.from("organizations").select("name, settings").eq("id", c.organization_id).maybeSingle();
  const o = org as { name?: string | null; settings?: unknown } | null;
  const configurado = remetenteDaOrganizacaoDeSettings(o?.settings ?? null);
  const marcaDeSaida = await marcaDaSaida(c.organization_id).catch(() => null);
  const nomeDaMarca = marcaDeSaida?.nome?.trim() || o?.name?.trim() || "Nautilus";
  const nome = (c.email_nome?.trim() || configurado.fromName || nomeDaMarca).replace(/["<>\r\n]/g, "");
  return {
    from: `${nome} <${c.email_remetente}@${d.dominio}>`,
    replyTo: configurado.replyTo,
    marca: { nome: nomeDaMarca, cor: marcaDeSaida?.accent ?? null, logoUrl: marcaDeSaida?.logoUrl ?? null },
  };
}

function urlDoApp(): string {
  return (env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function linksDeDescadastro(token: string): { pagina: string; umClique: string } {
  const base = urlDoApp();
  return {
    pagina: `${base}/descadastro/${token}`,
    umClique: `${base}/api/v1/email/descadastro?t=${encodeURIComponent(token)}`,
  };
}

/** Um e-mail montado para o lote, com o cabeçalho de descadastro e as etiquetas. */
export function emailParaOLote(entrada: {
  campanha: CampanhaDeEmailRow;
  destinatario: { id: string; email: string; nome: string | null; lead?: unknown; contato?: unknown };
  remetente: { from: string; replyTo: string | null; marca: MarcaDoEmail };
  agora: Date;
  fuso: string;
}): { email: EmailDoLote; faltando: string[] } {
  const { campanha, destinatario, remetente } = entrada;
  const token = tokenDeDescadastro(
    { organizationId: campanha.organization_id, email: destinatario.email, campaignId: campanha.id },
    env.INTERNAL_SECRET,
  );
  const links = linksDeDescadastro(token);
  const montado = montarEmail({
    campanha: {
      formato: campanha.email_formato ?? "simples",
      assunto: campanha.email_assunto ?? "",
      preCabecalho: campanha.email_pre_cabecalho,
      texto: campanha.message_body,
      html: campanha.email_html,
    },
    valores: {
      nome: destinatario.nome,
      lead: (destinatario.lead ?? null) as never,
      contato: (destinatario.contato ?? null) as never,
    },
    marca: remetente.marca,
    linkDescadastro: links.pagina,
    quando: { agora: entrada.agora, fuso: entrada.fuso },
  });
  return {
    faltando: montado.faltando,
    email: {
      from: remetente.from,
      to: destinatario.email,
      subject: montado.assunto,
      html: montado.html,
      text: montado.texto,
      ...(remetente.replyTo ? { replyTo: remetente.replyTo } : {}),
      headers: {
        "List-Unsubscribe": `<${links.umClique}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      tags: [
        { name: "campanha", value: campanha.id },
        { name: "destinatario", value: destinatario.id },
      ],
    },
  };
}

async function pausar(admin: SupabaseClient, campanhaId: string, codigo: string, detalhe: string, agora: Date) {
  await admin
    .from("campaigns")
    .update({ status: "paused", paused_at: agora.toISOString(), failure_code: codigo, failure_detail: detalhe })
    .eq("id", campanhaId)
    .eq("status", "running");
}

export async function rodarCampanhaDeEmail(
  admin: SupabaseClient,
  campanha: CampanhaDeEmailRow,
  agora: Date,
): Promise<ResultadoDaCampanhaDeEmail> {
  const remetente = await remetenteDaCampanha(admin, campanha);
  if (!remetente) {
    await pausar(admin, campanha.id, "email_dominio_nao_verificado", "O domínio de envio não está verificado.", agora);
    return { enviadas: 0, pulados: 0, concluidas: 0, detalhe: "pausada:dominio" };
  }

  const fuso = await fusoDaEmpresa(admin, campanha.organization_id);
  const estado = await estadoDeEnvio(admin, campanha.id, agora, fuso);
  const ritmo = {
    intervaloSegundos: null,
    janelaInicioHora: campanha.janela_inicio_hora,
    janelaFimHora: campanha.janela_fim_hora,
    tetoDiario: campanha.teto_diario,
    tetoHorario: campanha.teto_horario,
  };
  const veto = podeMandarAgora(ritmo, estado, agora, fuso);
  if (!veto.pode) return { enviadas: 0, pulados: 0, concluidas: 0, detalhe: `espera:${veto.motivo}` };
  const cabe = Math.min(
    TAMANHO_DO_LOTE,
    campanha.teto_diario === null ? TAMANHO_DO_LOTE : campanha.teto_diario - estado.enviadasHoje,
    campanha.teto_horario === null ? TAMANHO_DO_LOTE : campanha.teto_horario - estado.enviadasNaUltimaHora,
  );

  const { data: pendentes, error } = await admin
    .from("campaign_recipients")
    .select(
      "id, contact_id, recipient_address, variables, contacts:contact_id(name, display_name, email, is_blocked, is_personal, is_anonymized, consent)",
    )
    .eq("campaign_id", campanha.id)
    .eq("status", "pending")
    .eq("eligibility_status", "eligible")
    .order("created_at", { ascending: true })
    .limit(Math.max(cabe, 0));
  if (error) throw new Error(`campanha de e-mail: pendentes — ${error.message}`);
  const lista = (pendentes ?? []) as unknown as DestinatarioDoEmail[];

  if (lista.length === 0) {
    const { count } = await admin
      .from("campaign_recipients")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campanha.id)
      .in("status", ["pending", "queued", "sending"]);
    if ((count ?? 0) > 0) return { enviadas: 0, pulados: 0, concluidas: 0, detalhe: "aguardando" };
    const { data } = await admin
      .from("campaigns")
      .update({ status: "completed", completed_at: agora.toISOString() })
      .eq("id", campanha.id)
      .eq("status", "running")
      .select("id");
    return { enviadas: 0, pulados: 0, concluidas: (data ?? []).length, detalhe: "concluida" };
  }

  // ─── Os vetos de novo, com o cadastro de agora ───
  const descadastrados = await descadastradosEntre(
    admin,
    campanha.organization_id,
    lista.map((d) => d.recipient_address ?? "").filter(Boolean),
  );
  const aptos: DestinatarioDoEmail[] = [];
  let pulados = 0;
  for (const d of lista) {
    const c = d.contacts;
    const atual = c?.email?.trim().toLowerCase() ?? "";
    const motivo =
      (c
        ? motivoParaExcluir(
            {
              contactId: d.contact_id,
              telefone: null,
              email: c.email,
              bloqueado: c.is_blocked,
              pessoal: c.is_personal === true,
              anonimizado: c.is_anonymized,
              recusouMarketing: recusouMarketing(c.consent),
            },
            "email",
          )
        : "sem_email") ??
      (atual !== (d.recipient_address ?? "") ? "email_invalido" : null) ??
      (descadastrados.has(d.recipient_address ?? "") ? "descadastrado_do_email" : null);
    if (motivo) {
      pulados++;
      await admin
        .from("campaign_recipients")
        .update({ status: statusDaSaida(motivo), exclusion_reason: motivo, cancelled_at: agora.toISOString() })
        .eq("id", d.id)
        .eq("status", "pending");
      continue;
    }
    aptos.push(d);
  }
  if (aptos.length === 0) return { enviadas: 0, pulados, concluidas: 0, detalhe: "pulados" };

  // ─── Reserva: só quem ainda está `pending` entra no lote ───
  const { data: reservados, error: erroDaReserva } = await admin
    .from("campaign_recipients")
    .update({ status: "sending", sending_at: agora.toISOString(), last_attempt_at: agora.toISOString() })
    .in("id", aptos.map((d) => d.id))
    .eq("status", "pending")
    .select("id");
  if (erroDaReserva) throw new Error(`campanha de e-mail: reserva — ${erroDaReserva.message}`);
  const idsReservados = new Set((reservados ?? []).map((r) => (r as { id: string }).id));
  const lote = aptos.filter((d) => idsReservados.has(d.id));
  if (lote.length === 0) return { enviadas: 0, pulados, concluidas: 0, detalhe: "concorrencia" };

  const corpoTodo = [campanha.email_assunto, campanha.email_pre_cabecalho, campanha.message_body, campanha.email_html]
    .filter(Boolean)
    .join("\n");
  const usa = camposUsadosNoTexto(corpoTodo);
  const emails: EmailDoLote[] = [];
  const doLote: DestinatarioDoEmail[] = [];
  for (const d of lote) {
    const campos =
      usa.lead || usa.contato
        ? await camposDoDestinatario(admin, {
            organizationId: campanha.organization_id,
            contactId: d.contact_id,
            corpo: corpoTodo,
          })
        : {};
    const nome = d.contacts ? nomeDoContato({ name: d.contacts.name, display_name: d.contacts.display_name }) : null;
    const { email, faltando } = emailParaOLote({
      campanha,
      destinatario: { id: d.id, email: d.recipient_address!, nome, ...campos },
      remetente,
      agora,
      fuso,
    });
    if (faltando.length > 0) {
      pulados++;
      await admin
        .from("campaign_recipients")
        .update({ status: "skipped", exclusion_reason: "variavel_ausente", cancelled_at: agora.toISOString() })
        .eq("id", d.id);
      continue;
    }
    emails.push(email);
    doLote.push(d);
  }
  if (emails.length === 0) return { enviadas: 0, pulados, concluidas: 0, detalhe: "pulados" };

  const chave = `campanha-email:${campanha.id}:${createHash("sha256")
    .update(doLote.map((d) => d.id).join(","))
    .digest("hex")
    .slice(0, 32)}`;
  let resultado;
  try {
    resultado = await enviarLote(emails, chave);
  } catch (erro) {
    // Volta para a fila: nada saiu (ou, se saiu, a mesma chave devolve o mesmo resultado).
    await admin.from("campaign_recipients").update({ status: "pending", sending_at: null }).in("id", doLote.map((d) => d.id));
    if (erro instanceof ResendNaoConfigurado) {
      await pausar(admin, campanha.id, "email_nao_configurado", erro.message, agora);
      return { enviadas: 0, pulados, concluidas: 0, detalhe: "pausada:sem_resend" };
    }
    throw erro;
  }
  if (!resultado.ok) {
    await admin.from("campaign_recipients").update({ status: "pending", sending_at: null }).in("id", doLote.map((d) => d.id));
    if (!resultado.limite) {
      logger.warn("[campanha-email] lote recusado", { campanha: campanha.id, motivo: resultado.mensagem.slice(0, 200) });
      await pausar(admin, campanha.id, "email_lote_recusado", resultado.mensagem.slice(0, 300), agora);
      return { enviadas: 0, pulados, concluidas: 0, detalhe: "pausada:lote_recusado" };
    }
    return { enviadas: 0, pulados, concluidas: 0, detalhe: "espera:limite_do_resend" };
  }

  const recusados = new Map(resultado.erros.map((e) => [e.indice, e.mensagem]));
  let enviadas = 0;
  for (let i = 0; i < doLote.length; i++) {
    const d = doLote[i]!;
    const id = resultado.ids[i];
    if (id) {
      enviadas++;
      await admin
        .from("campaign_recipients")
        .update({ status: "sent", sent_at: agora.toISOString(), email_id: id, attempt_count: 1 })
        .eq("id", d.id);
    } else {
      await admin
        .from("campaign_recipients")
        .update({
          status: "failed",
          last_error_code: "email_recusado",
          last_error_detail: (recusados.get(i) ?? "o Resend recusou este endereço").slice(0, 300),
        })
        .eq("id", d.id);
    }
  }
  return { enviadas, pulados, concluidas: 0, detalhe: `lote:${enviadas}` };
}
