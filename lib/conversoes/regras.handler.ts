/**
 * O consumidor de "Eventos para as plataformas" (Nautilus, Bloco 5 telas, 9922).
 *
 * Escuta os gatilhos das regras de `ad_event_rules` e, para cada regra que o
 * fato dispara, manda o evento pela MESMA esteira da venda e das etapas
 * (`processarConversao`): a origem do contato escolhe a plataforma, o livro-razão
 * guarda uma linha por negócio e por regra, e o reenvio usa o retrato gravado.
 *
 * Substitui os consumidores de etapa da Meta e do Google: as regras deles
 * migraram para a tabela nova com a mesma chave, e as travas são as mesmas e na
 * mesma ordem:
 *  - o que já foi enviado não sai de novo (sair e voltar à etapa não duplica);
 *  - fato anterior à regra não envia (`configured_at`: ligar uma regra não
 *    despeja o histórico na plataforma);
 *  - a etapa precisa ser desta organização e estar aberta (ganho e perdido têm
 *    gatilho próprio).
 *
 * Todo gatilho precisa de um NEGÓCIO: o livro-razão é por negócio. Gatilho do
 * contato (etiqueta no contato, agendamento) usa o negócio aberto mais novo do
 * contato; sem negócio, não há o que reportar.
 */
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { EventHandler, EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import type { NomeDoEvento } from "@/lib/plataformas-de-anuncio/types";
import { createAdminClient } from "@/lib/supabase/admin";

import { processarConversao } from "./envio.handler";
import { lerRegistro } from "./registro-de-envio";
import { canalAtende, canalDoLead } from "./regras-google";
import {
  EVENTO_DA_AUTOMACAO,
  EVENTOS_DO_GATILHO,
  GATILHOS,
  ehChaveDeRegraDeEvento,
  gatilhoDoEvento,
  normalizar,
  regraDaChave,
  regrasDoGatilho,
  regrasQueDisparam,
  type FatoDoGatilho,
  type Gatilho,
  type RegraDeEvento,
} from "./regras-de-evento";

const KEY = "conversoes.regras";
const ESPERA_MS = 5 * 60 * 1000;

const ignorar = (detail: string): HandlerResult => ({ consumer_key: KEY, status: "skipped", detail });

interface Alvo {
  leadId: string;
  fato: FatoDoGatilho;
  /**
   * Quando o fato aconteceu, lido no banco (o negócio nasceu, o agendamento foi
   * marcado, a entrada na etapa ficou na timeline). Fato anterior à regra não
   * envia, mesmo que o evento seja novo.
   */
  fatoEm?: string;
  /** A situação do agendamento lida junto com o contato (gatilhos da agenda). */
  compromisso?: { status: string | null; criadoEm: string | null };
}

/**
 * O evento diz o que aconteceu; o banco diz se aconteceu. Antes de mandar para a
 * plataforma, o fato do gatilho é relido: a etapa, a etiqueta, o agendamento e o
 * negócio novo. Fato que não confere não sai (`fato_nao_confere`): o evento
 * pode ter sido emitido por quem não fez a mudança, ou o estado já mudou de novo
 * antes deste consumidor rodar, e nos dois casos não há o que reportar.
 */
const FATO_NAO_CONFERE = "fato_nao_confere" as const;
type AlvoOuRecusa = Alvo | null | typeof FATO_NAO_CONFERE;

/** Folga entre a entrada na etapa gravada na timeline e o evento que a anuncia. */
const JANELA_DA_ETAPA_MS = 10 * 60 * 1000;

const uuid = z.uuid();
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** O negócio aberto mais novo do contato; sem aberto, o mais novo de todos. */
async function negocioDoContato(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<string | null> {
  const { data, error } = await admin
    .from("crm_leads")
    .select("id, status")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("Não foi possível ler os negócios do contato.");
  const linhas = (data ?? []) as Array<{ id: string; status: string }>;
  return (linhas.find((l) => l.status === "open") ?? linhas[0])?.id ?? null;
}

/** O negócio da conversa: o vínculo gravado no nascimento, ou o do contato. */
async function negocioDaConversa(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
): Promise<{ leadId: string; criadoEm: string } | null> {
  const { data: vinculos, error } = await admin
    .from("crm_lead_links")
    .select("lead_id, crm_leads!inner(id, status, created_at)")
    .eq("organization_id", organizationId)
    .eq("target_kind", "conversation")
    .eq("target_id", conversationId)
    .limit(10);
  if (error) throw new Error("Não foi possível ler o negócio da conversa.");
  const ligados = ((vinculos ?? []) as unknown as Array<{
    crm_leads: { id: string; status: string; created_at: string } | null;
  }>)
    .map((v) => v.crm_leads)
    .filter((l): l is { id: string; status: string; created_at: string } => l !== null)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const escolhido = ligados.find((l) => l.status === "open") ?? ligados[0];
  if (escolhido) return { leadId: escolhido.id, criadoEm: escolhido.created_at };

  const { data: conversa, error: erroConversa } = await admin
    .from("conversations")
    .select("contact_id")
    .eq("organization_id", organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  if (erroConversa) throw new Error("Não foi possível ler a conversa.");
  const contactId = (conversa as { contact_id: string | null } | null)?.contact_id;
  if (!contactId) return null;
  const leadId = await negocioDoContato(admin, organizationId, contactId);
  if (!leadId) return null;
  const { data: lead } = await admin
    .from("crm_leads")
    .select("created_at")
    .eq("organization_id", organizationId)
    .eq("id", leadId)
    .maybeSingle();
  return lead ? { leadId, criadoEm: (lead as { created_at: string }).created_at } : null;
}

/**
 * A primeira resposta: esta mensagem é a primeira que a empresa (equipe ou IA)
 * mandou na conversa desde que o negócio nasceu. Sem este corte, a primeira
 * mensagem depois de ligar a regra contaria como "primeira resposta" num
 * negócio que já conversa há meses.
 */
async function ehPrimeiraResposta(
  admin: SupabaseClient,
  organizationId: string,
  conversationId: string,
  messageId: string,
  desde: string,
): Promise<boolean> {
  const { data: msg, error } = await admin
    .from("messages")
    .select("created_at, direction")
    .eq("organization_id", organizationId)
    .eq("id", messageId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível ler a mensagem.");
  const m = msg as { created_at: string; direction: string } | null;
  if (!m || m.direction !== "outbound") return false;
  const { count, error: erroConta } = await admin
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("conversation_id", conversationId)
    .eq("direction", "outbound")
    .neq("type", "reaction")
    .gte("created_at", desde)
    .lt("created_at", m.created_at);
  if (erroConta) throw new Error("Não foi possível contar as respostas da conversa.");
  return (count ?? 0) === 0;
}

/**
 * O negócio entrou na etapa: a entrada está na timeline perto do evento, ou ele
 * está na etapa agora. A timeline vem primeiro porque ela diz QUANDO entrou.
 */
async function entradaNaEtapa(
  admin: SupabaseClient,
  org: string,
  leadId: string,
  etapaId: string,
  eventoEm: string | undefined,
): Promise<{ confere: boolean; em?: string }> {
  const { data: lead, error } = await admin
    .from("crm_leads")
    .select("stage_id")
    .eq("organization_id", org)
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível ler o negócio.");
  if (!lead) return { confere: false };

  const { data: atividades, error: erroAtividades } = await admin
    .from("crm_lead_activities")
    .select("payload, created_at")
    .eq("organization_id", org)
    .eq("lead_id", leadId)
    .eq("type", "stage_changed")
    .order("created_at", { ascending: false })
    .limit(20);
  if (erroAtividades) throw new Error("Não foi possível ler a timeline do negócio.");
  const evento = eventoEm ? Date.parse(eventoEm) : Number.NaN;
  const entrada = ((atividades ?? []) as Array<{ payload: Record<string, unknown> | null; created_at: string }>).find(
    (a) =>
      a.payload?.to_stage_id === etapaId &&
      Number.isFinite(evento) &&
      Math.abs(Date.parse(a.created_at) - evento) <= JANELA_DA_ETAPA_MS,
  );
  if (entrada) return { confere: true, em: entrada.created_at };
  return { confere: (lead as { stage_id: string | null }).stage_id === etapaId };
}

/** As etiquetas do evento que o negócio ou o contato TEM agora. */
async function etiquetasPresentes(
  admin: SupabaseClient,
  org: string,
  tabela: "crm_leads" | "contacts",
  id: string,
  etiquetas: readonly string[],
): Promise<string[]> {
  const { data, error } = await admin
    .from(tabela)
    .select("tags")
    .eq("organization_id", org)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Não foi possível ler as etiquetas.");
  const tags = (data as { tags: unknown } | null)?.tags;
  const atuais = new Set(
    (Array.isArray(tags) ? tags : []).filter((t): t is string => typeof t === "string").map(normalizar),
  );
  return etiquetas.filter((e) => atuais.has(normalizar(e)));
}

/** O negócio e o fato de cada gatilho, como o evento os conta. `null` = o evento não tem negócio a reportar. */
async function alvoDoEvento(
  admin: SupabaseClient,
  row: EventRow,
  gatilho: Gatilho,
): Promise<Alvo | null> {
  const org = row.organization_id;
  switch (gatilho) {
    case "novo_negocio":
    case "ganho":
    case "perdido":
      return row.entity_id ? { leadId: row.entity_id, fato: {} } : null;
    case "etapa": {
      const etapa = uuid.safeParse(row.payload.to_stage_id);
      if (!row.entity_id || !etapa.success) return null;
      return { leadId: row.entity_id, fato: { etapaId: etapa.data } };
    }
    case "automacao": {
      const regra = uuid.safeParse(row.payload.rule_id);
      if (!row.entity_id || !regra.success) return null;
      return { leadId: row.entity_id, fato: { regraId: regra.data } };
    }
    case "etiqueta": {
      const etiquetas = Array.isArray(row.payload.added_tags)
        ? (row.payload.added_tags as unknown[]).filter((t): t is string => typeof t === "string")
        : [];
      if (!row.entity_id || etiquetas.length === 0) return null;
      const leadId =
        row.event_type === "lead.tag_added"
          ? row.entity_id
          : await negocioDoContato(admin, org, row.entity_id);
      return leadId ? { leadId, fato: { etiquetas } } : null;
    }
    case "agendamento_marcado":
    case "compareceu": {
      const id = texto(row.payload.appointment_id) ?? row.entity_id;
      if (!id) return null;
      const { data, error } = await admin
        .from("calendar_appointments")
        .select("contact_id, status, created_at")
        .eq("organization_id", org)
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error("Não foi possível ler o agendamento.");
      const compromisso = data as {
        contact_id: string | null;
        status?: string | null;
        created_at?: string | null;
      } | null;
      if (!compromisso?.contact_id) return null;
      const leadId = await negocioDoContato(admin, org, compromisso.contact_id);
      return leadId
        ? {
            leadId,
            fato: {},
            compromisso: { status: compromisso.status ?? null, criadoEm: compromisso.created_at ?? null },
          }
        : null;
    }
    case "primeira_resposta": {
      const conversa = texto(row.payload.conversation_id);
      const mensagem = texto(row.payload.message_id) ?? row.entity_id;
      if (!conversa || !mensagem) return null;
      const negocio = await negocioDaConversa(admin, org, conversa);
      if (!negocio) return null;
      if (!(await ehPrimeiraResposta(admin, org, conversa, mensagem, negocio.criadoEm))) return null;
      return { leadId: negocio.leadId, fato: {} };
    }
  }
}

/**
 * Relê no banco o fato que o evento conta, só depois de haver regra que ele
 * dispararia. A primeira resposta já é relida em `alvoDoEvento`; ganho, perdido
 * e o pedido da automação só nascem do servidor ou do gatilho do negócio.
 */
async function conferirFato(
  admin: SupabaseClient,
  row: EventRow,
  gatilho: Gatilho,
  alvo: Alvo,
): Promise<AlvoOuRecusa> {
  const org = row.organization_id;
  switch (gatilho) {
    case "novo_negocio": {
      const { data, error } = await admin
        .from("crm_leads")
        .select("created_at")
        .eq("organization_id", org)
        .eq("id", alvo.leadId)
        .maybeSingle();
      if (error) throw new Error("Não foi possível ler o negócio.");
      if (!data) return FATO_NAO_CONFERE;
      const criadoEm = (data as { created_at?: string | null }).created_at ?? undefined;
      return criadoEm ? { ...alvo, fatoEm: criadoEm } : alvo;
    }
    case "etapa": {
      const etapaId = alvo.fato.etapaId;
      if (!etapaId) return FATO_NAO_CONFERE;
      const entrada = await entradaNaEtapa(admin, org, alvo.leadId, etapaId, row.created_at);
      if (!entrada.confere) return FATO_NAO_CONFERE;
      return entrada.em ? { ...alvo, fatoEm: entrada.em } : alvo;
    }
    case "etiqueta": {
      if (!row.entity_id) return FATO_NAO_CONFERE;
      const presentes = await etiquetasPresentes(
        admin,
        org,
        row.event_type === "lead.tag_added" ? "crm_leads" : "contacts",
        row.entity_id,
        alvo.fato.etiquetas ?? [],
      );
      if (presentes.length === 0) return FATO_NAO_CONFERE;
      return { ...alvo, fato: { ...alvo.fato, etiquetas: presentes } };
    }
    case "agendamento_marcado":
    case "compareceu": {
      // Marcado: existe e não foi cancelado. Compareceu: está como concluído.
      const status = alvo.compromisso?.status ?? null;
      const confere = gatilho === "compareceu" ? status === "completed" : status !== "cancelled";
      if (!confere) return FATO_NAO_CONFERE;
      const criadoEm = gatilho === "agendamento_marcado" ? alvo.compromisso?.criadoEm : null;
      return criadoEm ? { ...alvo, fatoEm: criadoEm } : alvo;
    }
    default:
      return alvo;
  }
}

/** O evento de cada plataforma da regra; plataforma desligada fica de fora. */
function porPlataforma(regra: RegraDeEvento) {
  return {
    meta_ads: regra.meta.ligada ? regra.meta.evento : null,
    google_ads: regra.google.ligada ? regra.google.acaoId : null,
    tiktok_ads: regra.tiktok.ligada ? regra.tiktok.evento : null,
  };
}

/** Junta os desfechos de várias regras: a nova tentativa vence, senão o resumo. */
function juntar(resultados: HandlerResult[]): HandlerResult {
  const tentar = resultados
    .filter((r) => r.status === "retry")
    .sort((a, b) => (a.retry_at ?? "").localeCompare(b.retry_at ?? ""))[0];
  if (tentar) return { ...tentar, consumer_key: KEY };
  const enviou = resultados.some((r) => r.status === "ok");
  return {
    consumer_key: KEY,
    status: enviou ? "ok" : "skipped",
    detail: resultados.map((r) => r.detail ?? r.status).join("; "),
  };
}

async function enviarRegra(
  admin: SupabaseClient,
  row: EventRow,
  alvo: Alvo,
  regra: RegraDeEvento,
): Promise<HandlerResult> {
  const registro = await lerRegistro(admin, row.organization_id, alvo.leadId, regra.chave as NomeDoEvento);
  if (registro?.status === "sent") return ignorar("ja_enviada");
  const linha: EventRow = { ...row, entity_id: alvo.leadId };
  // Retrato já gravado (nova tentativa do mesmo fato): vale o retrato, não a regra de agora.
  if (registro?.event_occurred_at) {
    return processarConversao(linha, {
      ocorridoEm: registro.event_occurred_at,
      evento: regra.chave as NomeDoEvento,
      porPlataforma: porPlataforma(regra),
      valorDaRegra: regra,
    });
  }
  if (!row.created_at || Date.parse(row.created_at) < Date.parse(regra.configuradaEm))
    return ignorar("anterior_a_configuracao");
  if (alvo.fatoEm && Date.parse(alvo.fatoEm) < Date.parse(regra.configuradaEm))
    return ignorar("anterior_a_configuracao");

  if (regra.gatilho === "etapa") {
    const { data: etapa, error } = await admin
      .from("crm_stages")
      .select("id")
      .eq("organization_id", row.organization_id)
      .eq("id", alvo.fato.etapaId ?? "")
      .eq("is_won", false)
      .eq("is_lost", false)
      .maybeSingle();
    if (error) throw error;
    if (!etapa) return ignorar("etapa_invalida");
  }
  if (regra.canal !== "todos") {
    const canal = await canalDoLead(admin, row.organization_id, alvo.leadId);
    if (!canalAtende(regra.canal, canal)) return ignorar("canal_fora_da_regra");
  }
  return processarConversao(linha, {
    ocorridoEm: row.created_at,
    evento: regra.chave as NomeDoEvento,
    porPlataforma: porPlataforma(regra),
    valorDaRegra: regra,
  });
}

async function handle(row: EventRow): Promise<HandlerResult> {
  const admin = createAdminClient();
  try {
    if (row.event_type === "ad_conversion.retry_requested") {
      const chave = row.payload.event_name;
      if (!row.entity_id || !ehChaveDeRegraDeEvento(chave)) return ignorar("outro_evento");
      const regra = await regraDaChave(admin, row.organization_id, chave);
      const registro = await lerRegistro(admin, row.organization_id, row.entity_id, chave as NomeDoEvento);
      if (registro?.status === "sent") return ignorar("ja_enviada");
      if (!registro?.event_occurred_at) return ignorar("sem_retrato_registrado");
      // O reenvio usa o RETRATO: a plataforma e o nome com que o evento saiu.
      const resultado = await processarConversao(row, {
        ocorridoEm: registro.event_occurred_at,
        evento: chave as NomeDoEvento,
        porPlataforma: {
          meta_ads: registro.meta_event_name ?? null,
          google_ads: registro.google_action_id ?? null,
          tiktok_ads: registro.platform_event ?? null,
        },
        valorDaRegra: regra ?? undefined,
      });
      return { ...resultado, consumer_key: KEY };
    }

    const gatilho = gatilhoDoEvento(row.event_type);
    if (!gatilho) return ignorar("outro_evento");
    const regras = await regrasDoGatilho(admin, row.organization_id, gatilho);
    if (regras.length === 0) return ignorar("sem_regra");

    const contado = await alvoDoEvento(admin, row, gatilho);
    if (!contado) return ignorar("sem_negocio");
    const candidatas = regrasQueDisparam(regras, gatilho, contado.fato);
    if (candidatas.length === 0) return ignorar("sem_regra");
    const alvo = await conferirFato(admin, row, gatilho, contado);
    if (alvo === FATO_NAO_CONFERE || !alvo) return ignorar(FATO_NAO_CONFERE);
    const disparam = regrasQueDisparam(candidatas, gatilho, alvo.fato);
    if (disparam.length === 0) return ignorar(FATO_NAO_CONFERE);

    const resultados: HandlerResult[] = [];
    for (const regra of disparam) resultados.push(await enviarRegra(admin, row, alvo, regra));
    return juntar(resultados);
  } catch {
    return {
      consumer_key: KEY,
      status: "retry",
      retry_at: new Date(Date.now() + ESPERA_MS).toISOString(),
      detail: "Não foi possível processar o evento para as plataformas. Nova tentativa agendada.",
    };
  }
}

export const conversaoPorRegraHandler: EventHandler = {
  key: KEY,
  naOrgParada: "pula",
  events: [
    ...new Set(GATILHOS.flatMap((g) => EVENTOS_DO_GATILHO[g])),
    "ad_conversion.retry_requested",
  ],
  handle,
};

export { EVENTO_DA_AUTOMACAO };
