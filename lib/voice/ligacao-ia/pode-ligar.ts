/**
 * NAUTILUS (6.6): a regra única de "a IA pode ligar para este negócio?".
 *
 * A mesma regra roda duas vezes: quando alguém (pessoa, automação, recuperação)
 * PEDE a ligação, e de novo quando o agente de voz vai DISCAR. Entre uma e
 * outra a ligação pode esperar horas na fila, e nesse tempo a pessoa pode ter
 * pedido para sair, o tronco pode ter sido desligado ou a empresa suspensa.
 *
 * O horário NÃO é motivo de recusa: fora dele a ligação espera na fila
 * (`horario.ts`). Por isso ele não aparece aqui.
 *
 * Quem pediu para não receber ligação fica em `contacts.consent.ligacao.declined_at`,
 * a mesma forma da recusa de marketing que a guarda das automações lê
 * (`lib/automation/guarda-do-contato.ts`). É uma recusa SÓ de ligação: a pessoa
 * continua recebendo resposta no WhatsApp. "Pare" no WhatsApp (`is_blocked`)
 * vale para tudo, ligação inclusive.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { ehOperante } from "@/lib/organizacao/operante";
import { dayStartInTz } from "@/lib/agent-engine/pacing/engine";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { nomeDoEndpoint } from "@/lib/voip/discagem";

import { configDaLigacaoIa, type ConfigDaLigacaoIa } from "./config";
import { hashesPossiveisDoEndereco } from "@/lib/campanhas/exclusoes";

import { type MotivoDeNaoLigar } from "./missao";

// O vocabulário mora em `missao.ts`, que a tela também importa sem arrastar o
// banco para o navegador. Reexportado aqui para quem já pergunta a esta regra.
export { MENSAGEM_DE_NAO_LIGAR, MOTIVOS_DE_NAO_LIGAR, type MotivoDeNaoLigar } from "./missao";

export interface ContatoParaLigar {
  id: string;
  phone_number: string | null;
  is_blocked: boolean | null;
  is_personal: boolean | null;
  is_anonymized: boolean | null;
  kind: string | null;
  consent: unknown;
  name: string | null;
  display_name: string | null;
}

export interface FatosParaLigar {
  empresaOperante: boolean;
  agenteDeVozId: string | null;
  troncoEndpoint: string | null;
  negocio: { id: string } | null;
  contato: ContatoParaLigar | null;
  ligacoesDaIaHoje: number;
  maxPorDia: number;
  /** Uma ligação recente terminou num resultado que pede pausa (`PAUSA_POR_RESULTADO_DIAS`). */
  pausaPorResultado?: boolean;
  /** O número está na lista de exclusão da operação (`campaign_suppressions`). */
  numeroExcluido?: boolean;
}

export type DecisaoDeLigar = { ok: true } | { ok: false; motivo: MotivoDeNaoLigar };

export function recusouLigacao(consent: unknown): boolean {
  const ligacao = (consent as { ligacao?: { declined_at?: unknown } | null } | null)?.ligacao;
  return Boolean(ligacao?.declined_at);
}

/** A regra inteira, sem banco. A ordem é a do mais geral ao mais específico. */
export function decidirSePodeLigar(f: FatosParaLigar): DecisaoDeLigar {
  if (!f.empresaOperante) return { ok: false, motivo: "empresa_suspensa" };
  if (!f.agenteDeVozId) return { ok: false, motivo: "sem_agente_de_voz" };
  if (!f.troncoEndpoint) return { ok: false, motivo: "sem_tronco" };
  if (!f.negocio) return { ok: false, motivo: "sem_negocio" };
  const c = f.contato;
  if (!c || c.is_anonymized || (c.kind && c.kind !== "person")) return { ok: false, motivo: "sem_contato" };
  if (c.is_personal) return { ok: false, motivo: "contato_marcado_pessoal" };
  if (c.is_blocked) return { ok: false, motivo: "contato_bloqueado" };
  if (recusouLigacao(c.consent)) return { ok: false, motivo: "recusou_ligacao" };
  if (!c.phone_number || c.phone_number.replace(/\D/g, "").length < 10) return { ok: false, motivo: "contato_sem_telefone" };
  if (f.numeroExcluido) return { ok: false, motivo: "numero_excluido" };
  if (f.pausaPorResultado) return { ok: false, motivo: "pausa_por_resultado" };
  if (f.ligacoesDaIaHoje >= f.maxPorDia) return { ok: false, motivo: "limite_do_dia" };
  return { ok: true };
}

/**
 * O endpoint que o ARI disca a partir do nome da seção do pjsip.conf
 * (`org-<uuid>-trunk-endpoint`, derivado em `lib/voip/discagem.ts`): o
 * `originateCall` espera `PJSIP/<nome>`, e sem o prefixo o `split("/")` de lá
 * devolvia o nome como tecnologia e nenhum endpoint.
 */
export function enderecoDoTronco(endpointName: string): string {
  return endpointName.includes("/") ? endpointName : `PJSIP/${endpointName}`;
}

export interface NegocioParaLigar {
  id: string;
  title: string | null;
  status: string | null;
  stage_id: string | null;
  owner_user_id: string | null;
  contact_id: string | null;
}

export interface ContextoParaLigar {
  fatos: FatosParaLigar;
  config: ConfigDaLigacaoIa;
  fuso: string;
  empresa: string;
  negocio: NegocioParaLigar | null;
  etapa: string | null;
  /** Já com o prefixo `PJSIP/`. */
  troncoDiscagem: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

/**
 * Lê tudo o que a regra precisa, sempre filtrando pela organização (o cliente é
 * de serviço e ignora a RLS). Erro de leitura vira o fato mais restritivo:
 * sem saber, a IA não liga.
 */
export async function carregarContextoParaLigar(
  admin: Admin,
  organizationId: string,
  leadId: string,
  agora: Date,
  opcoes: { ignorarLigacaoId?: string } = {},
): Promise<ContextoParaLigar> {
  const [{ data: org }, { data: agente }, { data: tronco }, { data: negocio }] = await Promise.all([
    admin.from("organizations").select("status, timezone, settings, display_name, legal_name").eq("id", organizationId).maybeSingle(),
    admin
      .from("ai_agents")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("channel", "voice")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
    admin.from("voip_trunk_settings").select("is_active").eq("organization_id", organizationId).maybeSingle(),
    admin
      .from("crm_leads")
      .select("id, title, status, stage_id, owner_user_id, contact_id")
      .eq("organization_id", organizationId)
      .eq("id", leadId)
      .maybeSingle(),
  ]);

  const o = org as { status?: string; timezone?: string | null; settings?: unknown; display_name?: string | null; legal_name?: string | null } | null;
  const config = configDaLigacaoIa(o?.settings);
  const fuso = fusoUtilizavel(o?.timezone);
  const n = (negocio as NegocioParaLigar | null) ?? null;
  // O endpoint é o derivado da organização, nunca o valor gravado na linha: a
  // coluna é só exibição (a tela mostra o bloco do pjsip.conf), e o Asterisk é
  // compartilhado entre as empresas da instalação (`lib/voip/discagem.ts`).
  const t = tronco as { is_active?: boolean } | null;
  const troncoEndpoint = t?.is_active ? nomeDoEndpoint(organizationId) : null;

  let contato: ContatoParaLigar | null = null;
  let ligacoesDaIaHoje = 0;
  let pausaPorResultado = false;
  let numeroExcluido = false;
  let etapa: string | null = null;
  if (n?.contact_id) {
    const inicioDoDia = dayStartInTz(agora, fuso).toISOString();
    // O dia que conta é o da DISCAGEM, não o do pedido: na fila `started_at` é
    // a hora marcada, e na discagem vira a hora real. Contar por `created_at`
    // deixava a ligação pedida ontem e discada hoje fora da conta de hoje, e o
    // contato recebia mais ligações no dia do que o limite. Uma ligação marcada
    // para depois de hoje também entra na conta, o lado conservador.
    let contagem = admin
      .from("voice_calls")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("contact_id", n.contact_id)
      .eq("provider", "sip")
      .eq("direction", "outbound")
      .eq("handled_by", "ai")
      .gte("started_at", inicioDoDia)
      .or("end_reason.is.null,end_reason.not.in.(ia_recusada,failed)");
    if (opcoes.ignorarLigacaoId) contagem = contagem.neq("id", opcoes.ignorarLigacaoId);
    const pausas: Record<string, number> = { ...config.pausa_por_resultado };
    const maiorPausa = Math.max(1, ...Object.values(pausas));
    const recentes = admin
      .from("voice_calls")
      .select("ended_at, metadata")
      .eq("organization_id", organizationId)
      .eq("contact_id", n.contact_id)
      .eq("handled_by", "ai")
      .eq("status", "ended")
      .gte("ended_at", new Date(agora.getTime() - maiorPausa * 86_400_000).toISOString())
      .order("ended_at", { ascending: false })
      .limit(20);
    const [{ data: c }, { count, error: erroDaContagem }, { data: s }, { data: ultimas }] = await Promise.all([
      admin
        .from("contacts")
        .select("id, phone_number, is_blocked, is_personal, is_anonymized, kind, consent, name, display_name")
        .eq("organization_id", organizationId)
        .eq("id", n.contact_id)
        .maybeSingle(),
      contagem,
      n.stage_id
        ? admin.from("crm_stages").select("name").eq("organization_id", organizationId).eq("id", n.stage_id).maybeSingle()
        : Promise.resolve({ data: null }),
      recentes,
    ]);
    contato = (c as ContatoParaLigar | null) ?? null;
    // A lista de exclusão da operação vale também para ligação (6.6, Fase 1 do plano de paridade).
    if (contato?.phone_number) {
      const { count: excluido } = await admin
        .from("campaign_suppressions")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .in("recipient_address_hash", hashesPossiveisDoEndereco(organizationId, contato.phone_number));
      numeroExcluido = (excluido ?? 0) > 0;
    }
    pausaPorResultado = ((ultimas ?? []) as Array<{ ended_at: string | null; metadata: Record<string, unknown> | null }>).some((l) => {
      const resultado = (l.metadata?.ligacao_ia as { resultado?: string } | undefined)?.resultado;
      const dias = resultado ? pausas[resultado] : undefined;
      return Boolean(dias && l.ended_at && new Date(l.ended_at).getTime() + dias * 86_400_000 > agora.getTime());
    });
    // Sem conseguir contar, conta como cheio: a IA não liga no escuro.
    ligacoesDaIaHoje = erroDaContagem ? Number.MAX_SAFE_INTEGER : (count ?? 0);
    etapa = (s as { name?: string } | null)?.name ?? null;
  }

  return {
    fatos: {
      empresaOperante: ehOperante(o?.status),
      agenteDeVozId: (agente as { id?: string } | null)?.id ?? null,
      troncoEndpoint,
      negocio: n ? { id: n.id } : null,
      contato,
      ligacoesDaIaHoje,
      maxPorDia: config.max_por_dia,
      pausaPorResultado,
      numeroExcluido,
    },
    config,
    fuso,
    empresa: o?.display_name?.trim() || o?.legal_name?.trim() || "a empresa",
    negocio: n,
    etapa,
    troncoDiscagem: troncoEndpoint ? enderecoDoTronco(troncoEndpoint) : null,
  };
}
