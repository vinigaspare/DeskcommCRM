/**
 * NAUTILUS: AS MENSAGENS NA LINHA DO TEMPO DO NEGÓCIO.
 *
 * A linha do tempo do dossiê contava as atividades (etapa, agenda, tarefa
 * criada e concluída, turno da IA), e a conversa ficava em outra tela: para
 * saber o que o cliente disse antes de a etapa mudar, era preciso sair do card.
 * Aqui a mensagem vira um item no MESMO formato da atividade, e o agrupamento
 * de sempre (`agrupaTimeline`) a trata como qualquer outro acontecimento.
 *
 * Puro, sem banco: a rota `leads/[id]/mensagens` busca, este arquivo converte e
 * junta.
 */
import type { TimelineItemView } from "@/lib/types/contacts";

export const TIPO_MENSAGEM_RECEBIDA = "mensagem_recebida";
export const TIPO_MENSAGEM_ENVIADA = "mensagem_enviada";

/** A página de atividades que a tela carrega (`leads/[id]/timeline`, limite padrão). */
export const PAGINA_DE_ATIVIDADES = 50;
/** Mensagens que entram, no máximo, numa abertura do dossiê. */
export const LIMITE_DE_MENSAGENS = 200;
/** Tamanho do trecho da mensagem que aparece na linha. */
const TAMANHO_DO_TRECHO = 160;

export interface MensagemDoNegocio {
  id: string;
  organization_id: string;
  contact_id: string | null;
  direction: string;
  type: string;
  body: string | null;
  sent_at: string;
  sent_via: string | null;
  sent_by_user_id: string | null;
}

const ROTULO_DA_MIDIA: Record<string, string> = {
  image: "[imagem]",
  audio: "[áudio]",
  video: "[vídeo]",
  document: "[documento]",
  sticker: "[figurinha]",
  location: "[localização]",
  contact: "[contato]",
};

function trecho(m: MensagemDoNegocio): string {
  const texto = (m.body ?? "").replace(/\s+/g, " ").trim();
  if (texto) return texto.length > TAMANHO_DO_TRECHO ? `${texto.slice(0, TAMANHO_DO_TRECHO - 1)}…` : texto;
  return ROTULO_DA_MIDIA[m.type] ?? "[mensagem]";
}

/** Quem falou, no vocabulário de ator da linha do tempo. */
export function atorDaMensagem(m: Pick<MensagemDoNegocio, "direction" | "sent_via" | "sent_by_user_id">): string {
  if (m.direction === "inbound") return "contact";
  if (m.sent_via === "ai") return "ai";
  if (m.sent_via === "automation") return "rule";
  if (m.sent_by_user_id || m.sent_via === "user" || m.sent_via === "external_device") return "user";
  return "system";
}

export function mensagemComoItem(
  m: MensagemDoNegocio,
  ctx: { leadId: string; nomeDoContato: string | null },
): TimelineItemView {
  const ator = atorDaMensagem(m);
  return {
    // Prefixo no id: a chave do React e o "chegou ao vivo" não podem confundir a
    // mensagem com uma atividade de mesmo uuid (são tabelas diferentes).
    id: `msg:${m.id}`,
    organization_id: m.organization_id,
    lead_id: ctx.leadId,
    contact_id: m.contact_id,
    source_module: "mensagens",
    source_id: m.id,
    type: m.direction === "inbound" ? TIPO_MENSAGEM_RECEBIDA : TIPO_MENSAGEM_ENVIADA,
    payload: {},
    metadata: {},
    performed_at: m.sent_at,
    performed_by_user_id: m.sent_by_user_id,
    actor_kind: ator,
    actor_agent_id: null,
    reason: trecho(m),
    evidence: null,
    // O nome de quem mandou pela equipe a rota resolve depois (`comNomeDoAtor`).
    actor_user_name: ator === "contact" ? ctx.nomeDoContato : null,
  };
}

/**
 * Junta atividades e mensagens, da mais recente para a mais antiga.
 *
 * A tela carrega UMA página de atividades. Quando ela veio cheia, há atividade
 * mais antiga que não chegou, e mensagem desse trecho apareceria sozinha, sem o
 * que aconteceu em volta. Por isso a mensagem só entra até a atividade mais
 * antiga que está na tela.
 */
export function juntaComMensagens(
  atividades: TimelineItemView[],
  mensagens: TimelineItemView[],
): TimelineItemView[] {
  let visiveis = mensagens;
  if (atividades.length >= PAGINA_DE_ATIVIDADES) {
    const corte = Math.min(...atividades.map((a) => new Date(a.performed_at).getTime()));
    visiveis = mensagens.filter((m) => new Date(m.performed_at).getTime() >= corte);
  }
  return [...atividades, ...visiveis].sort((a, b) => {
    const diferenca = new Date(b.performed_at).getTime() - new Date(a.performed_at).getTime();
    return diferenca !== 0 ? diferenca : b.id.localeCompare(a.id);
  });
}

/** O rótulo da linha: mensagem tem o seu, o resto segue o vocabulário de atividade. */
export function rotuloDaMensagem(tipo: string): string | null {
  if (tipo === TIPO_MENSAGEM_RECEBIDA) return "Mensagem do cliente";
  if (tipo === TIPO_MENSAGEM_ENVIADA) return "Mensagem enviada";
  return null;
}

/**
 * Nautilus: quantas mensagens e quantas ações há num bloco da linha do tempo,
 * para o rótulo do bloco não chamar mensagem de "ação".
 */
export function contagemDoBloco(itens: ReadonlyArray<{ type: string }>): { mensagens: number; acoes: number } {
  let mensagens = 0;
  for (const it of itens) {
    if (it.type === TIPO_MENSAGEM_RECEBIDA || it.type === TIPO_MENSAGEM_ENVIADA) mensagens++;
  }
  return { mensagens, acoes: itens.length - mensagens };
}
