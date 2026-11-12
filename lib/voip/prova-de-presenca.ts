/**
 * A PROVA DE PRESENÇA de quem ligou de um número que ninguém conferiu.
 *
 * O número que chega numa ligação pelo tronco SIP é o que o tronco repassou, e
 * nada no caminho confere que a pessoa do outro lado é a dona dele. O contato e
 * o negócio nascem assim mesmo (`lib/voip/resolve-caller.ts`,
 * `workers/voice-agent/index.ts`): o funil e o radar de risco precisam de quem
 * ligou e não foi atendido. O que espera é o que FALA com o número sozinho: a
 * ligação da IA pedida por automação ou pela recuperação, a mensagem de
 * WhatsApp das automações e o follow-up do gatilho "Lead criado". Sem essa
 * espera, uma ligação com o número de outra pessoa faria o CRM ligar e escrever
 * para ela (decisão do dono, item 24 do lote 5).
 *
 * A prova é uma de duas, e as duas são do mesmo número:
 * - uma mensagem recebida desse contato (o WhatsApp confere o número de quem
 *   escreve);
 * - uma ligação dele que foi atendida e em que ele falou (há fala do contato na
 *   transcrição).
 *
 * Contato que não nasceu de ligação recebida não passa por aqui: a regra é só
 * para a origem que não confere o número. A ação feita por uma pessoa (a ficha,
 * a campanha que alguém montou) também não: quem decide ali é a equipe.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** O contato que esta regra olha: nasceu de uma ligação recebida. */
export function nasceuDeLigacaoRecebida(contato: { source?: unknown; source_metadata?: unknown } | null | undefined): boolean {
  if (!contato || contato.source !== "voip") return false;
  const meta = contato.source_metadata as { origem?: unknown } | null | undefined;
  return meta?.origem === "chamada_recebida";
}

/**
 * Há fala do contato na transcrição? Os dois formatos que o produto grava: o do
 * agente de voz próprio (`speaker: "customer"`) e o da ElevenLabs
 * (`role: "user"`).
 */
export function transcricaoTemFalaDoContato(transcricao: unknown): boolean {
  if (!Array.isArray(transcricao)) return false;
  return transcricao.some((t) => {
    if (!t || typeof t !== "object") return false;
    const turno = t as { speaker?: unknown; role?: unknown; text?: unknown; message?: unknown };
    const doContato = turno.speaker === "customer" || turno.role === "user";
    const fala = typeof turno.text === "string" ? turno.text : typeof turno.message === "string" ? turno.message : "";
    return doContato && fala.trim().length > 0;
  });
}

/**
 * O contato já provou que está no número? Falha de leitura conta como "não":
 * na dúvida, a ação automática espera, e quem decide é a equipe.
 */
export async function contatoProvouPresenca(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<boolean> {
  const { data: recebida, error: erroDaMensagem } = await admin
    .from("messages")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .eq("direction", "inbound")
    .limit(1)
    .maybeSingle();
  if (erroDaMensagem) return false;
  if (recebida) return true;

  const { data: ligacoes, error: erroDaLigacao } = await admin
    .from("voice_calls")
    .select("transcript")
    .eq("organization_id", organizationId)
    .eq("contact_id", contactId)
    .not("answered_at", "is", null)
    .order("started_at", { ascending: false })
    .limit(20);
  if (erroDaLigacao) return false;
  return ((ligacoes ?? []) as Array<{ transcript?: unknown }>).some((l) => transcricaoTemFalaDoContato(l.transcript));
}

/**
 * A pergunta que as ações automáticas fazem: este contato nasceu de ligação
 * recebida e ainda não provou presença? Só consulta o banco para quem nasceu
 * assim.
 */
export async function faltaProvaDePresenca(
  admin: SupabaseClient,
  organizationId: string,
  contato: { id: string; source?: unknown; source_metadata?: unknown },
): Promise<boolean> {
  if (!nasceuDeLigacaoRecebida(contato)) return false;
  return !(await contatoProvouPresenca(admin, organizationId, contato.id));
}

/** O mesmo, para quem só tem o id do contato. */
export async function faltaProvaDePresencaDoContato(
  admin: SupabaseClient,
  organizationId: string,
  contactId: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("contacts")
    .select("id, source, source_metadata")
    .eq("organization_id", organizationId)
    .eq("id", contactId)
    .maybeSingle();
  if (error) return true;
  if (!data) return false;
  return faltaProvaDePresenca(admin, organizationId, data as { id: string; source?: unknown; source_metadata?: unknown });
}
