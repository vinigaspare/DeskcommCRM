/**
 * A RÉGUA ÚNICA DE "CONTATO PESSOAL" (spec 21).
 *
 * ─── Por que este arquivo existe ────────────────────────────────────────────
 *
 * A marca mora numa coluna só (`contacts.is_personal`, migration 0563) e a
 * pergunta é sempre a mesma: "esta conversa é de alguém que a operação tirou
 * do jogo?". O que muda de caminho para caminho é o que fazer com a RESPOSTA —
 * e só isso deveria mudar.
 *
 * A pergunta já esteve escrita à mão em cada caminho (entrada, automação,
 * campanha, follow-up, relógio, MCP). Enquanto era `contacts.is_personal`
 * lido com o mesmo `=== true` em todos, a duplicação era feia e barata. O
 * primeiro caminho que precisou dela SEM ter o `contact_id` na mão — a
 * derivação de mídia, que só conhece a `conversation_id` da mensagem — seria
 * o primeiro a inventar uma segunda régua: um SELECT em `conversations`
 * decidindo sozinho o que é "pessoal". Duas réguas divergem na primeira vez
 * que alguém acrescentar uma condição (contato interno, grupo, contato
 * arquivado) — e a que fica para trás é sempre a que gasta dinheiro.
 *
 * ─── O que NÃO mora aqui ────────────────────────────────────────────────────
 *
 * A POLÍTICA da dúvida. `erro` volta como dado, não como exceção, e quem chama
 * decide: a entrada de mensagem segue (a mensagem já está gravada; falhar ali
 * viraria 500 para o provider e tempestade de reentregas), a derivação de
 * mídia deixa de gastar token (o conteúdo é privado e ninguém da operação vai
 * ler). Uma função só, duas políticas explicitamente declaradas em cada
 * chamador — do jeito que está escrito em `lib/channels/pos-entrada.ts` e em
 * `workers/media-derive-worker.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Qualquer cliente que lê `conversations` e `contacts` da organização: o de
 * serviço (workers, rotas com token) ou o da sessão (rotas da tela).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

/** O mínimo que a régua precisa ver de uma linha de `contacts`. */
export interface MarcaDePessoal {
  is_personal?: boolean | null;
}

/**
 * A PERGUNTA, num lugar só.
 *
 * `=== true` e não `!== false` de propósito: a coluna é NOT NULL com default
 * false, mas um SELECT que não a pediu entrega `undefined` — e `undefined`
 * lido como "não é pessoal" é justamente o defeito que a etapa 2 da spec
 * combate (ver `tests/unit/contato-pessoal-selects.test.ts`). Na dúvida, a
 * marca não está confirmada.
 */
export function ehContatoPessoal(contato: MarcaDePessoal | null | undefined): boolean {
  return contato?.is_personal === true;
}

/**
 * O que a leitura respondeu.
 *
 * `pessoal: false` com `erro` preenchido NÃO é "não é pessoal" — é "não deu
 * para saber". Quem chama tem de olhar `erro` antes de tratar o `false` como
 * resposta.
 */
export type LeituraDePessoal = { pessoal: boolean; erro: string | null };

/** Mensagem de erro curta: o recibo de evento não carrega stack. */
function mensagemDoErro(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 160) : "desconhecido";
}

/**
 * A consulta canônica: `contacts.is_personal` da organização do chamador.
 *
 * Sem `contactId` não há pergunta a fazer (conversa sem contato, mensagem de
 * sistema): devolve "não é pessoal" sem tocar o banco.
 */
export async function lerPessoalDoContato(
  admin: Admin,
  onde: { organizationId: string; contactId: string | null | undefined },
): Promise<LeituraDePessoal> {
  if (!onde.contactId) return { pessoal: false, erro: null };
  try {
    const { data, error } = await admin
      .from("contacts")
      .select("is_personal")
      .eq("organization_id", onde.organizationId)
      .eq("id", onde.contactId)
      .maybeSingle();
    if (error) return { pessoal: false, erro: error.message };
    return { pessoal: ehContatoPessoal(data as MarcaDePessoal | null), erro: null };
  } catch (err) {
    return { pessoal: false, erro: mensagemDoErro(err) };
  }
}

/**
 * O mesmo, para quem só tem a conversa (o worker de mídia recebe
 * `message.conversation_id` e nada mais).
 *
 * A resolução do dono é uma LINHA de `conversations`; a decisão é sempre
 * `ehContatoPessoal` sobre `contacts.is_personal`. Nenhuma condição nova é
 * inventada aqui — de propósito: quem quiser mudar o que é "pessoal" muda a
 * régua, e muda para todos os caminhos de uma vez.
 */
export async function lerPessoalDaConversa(
  admin: Admin,
  onde: { organizationId: string; conversationId: string | null | undefined },
): Promise<LeituraDePessoal> {
  if (!onde.conversationId) return { pessoal: false, erro: null };
  let contactId: string | null;
  try {
    const { data, error } = await admin
      .from("conversations")
      .select("contact_id")
      .eq("organization_id", onde.organizationId)
      .eq("id", onde.conversationId)
      .maybeSingle();
    if (error) return { pessoal: false, erro: error.message };
    contactId = (data as { contact_id?: string | null } | null)?.contact_id ?? null;
  } catch (err) {
    return { pessoal: false, erro: mensagemDoErro(err) };
  }
  return lerPessoalDoContato(admin, { organizationId: onde.organizationId, contactId });
}

/**
 * A LEITURA PELA OPERAÇÃO de uma conversa: ninguém abre o conteúdo de contato
 * pessoal, em nenhum papel e por nenhuma rota (decisão do dono, spec 21). A
 * conversa e o histórico já respondiam 404; as rotas irmãs (exportar, notas,
 * copiloto, sugestão de resposta, rascunho por integração, mídia da mensagem)
 * perguntam aqui antes de ler.
 *
 * Três respostas, e só `liberada` deixa ler. `pessoal` vira o mesmo 404 mudo de
 * "conversa não encontrada", para não revelar que ela existe; `erro` é "não deu
 * para saber" e também não lê (500 da própria rota). A RLS (migration 9960)
 * fecha a sessão; esta pergunta fecha também quem lê pela chave de serviço (o
 * rascunho com token).
 */
export type LeituraPelaOperacao = "liberada" | "pessoal" | "erro";

export async function leituraDaConversaPelaOperacao(
  db: Admin,
  onde: { organizationId: string; conversationId: string | null | undefined },
): Promise<LeituraPelaOperacao> {
  const leitura = await lerPessoalDaConversa(db, onde);
  if (leitura.erro !== null) return "erro";
  return leitura.pessoal ? "pessoal" : "liberada";
}

// ─── AS LEITURAS QUE EXCLUEM PESSOAL ─────────────────────────────────────────
//
// `conversations` e `crm_leads` não têm a marca: quem filtra precisa dos ids
// antes da consulta principal. A RLS da migration 9960 já tira da SESSÃO a
// conversa, as mensagens e as notas de pessoal; o negócio (`crm_leads`) e a
// ficha (`contacts`) seguem legíveis pela REST (decisão do dono: o fechamento
// do negócio é nas rotas e telas). Por isso o filtro de negócio abaixo vale
// para qualquer cliente, e o de conversa só importa para o cliente de serviço.

/**
 * O orçamento de bytes que a lista de ids pode ocupar na URL.
 *
 * O muro real é 8.192 B na linha de requisição (Kong e nginx, ambos no default),
 * e a URL leva mais coisa além dos ids: caminho, `select` com todas as
 * `SELECT_COLS`, o filtro de organização, o `order`, o `limit` e o próprio
 * `ilike` do termo. Medido na lista do Inbox (`conversations/_handler.ts`), com 1 id a URL já tem 892 B — então o
 * que sobra para os ids é o resto, e 5.000 B deixa folga confortável para o
 * termo de busca crescer sem que ninguém precise voltar aqui.
 *
 * Cortar por BYTES e não por quantidade é o que faz esta guarda sobreviver a
 * uma coluna nova em `SELECT_COLS` ou a um formato de id diferente.
 */
const ORCAMENTO_DE_IDS_NA_URL = 5_000;

/**
 * Corta a lista de ids no que cabe no orçamento da URL.
 *
 * Devolver menos contatos torna a busca INCOMPLETA — o que é ruim — mas devolver
 * todos torna a tela QUEBRADA, com `414` virando `500` na cara do operador. Entre
 * uma lista pobre e uma tela que não abre, a lista pobre ganha; e a diferença
 * aparece porque a busca por conteúdo (`last_message_preview`) continua rodando
 * ao lado, sem depender desta lista.
 */
export function idsQueCabemNaURL(ids: string[]): string[] {
  const cabem: string[] = [];
  let bytes = 0;
  for (const id of ids) {
    // +1 pela vírgula que separa; o último sobra do lado seguro.
    const custo = id.length + 1;
    if (bytes + custo > ORCAMENTO_DE_IDS_NA_URL) break;
    cabem.push(id);
    bytes += custo;
  }
  return cabem;
}

/**
 * Os ids dos contatos marcados como pessoais na organização (spec 21, etapa 7).
 *
 * A conversa de pessoal some da lista, da busca e das contagens — e `conversations`
 * não tem a coluna, então quem filtra precisa dos ids antes da query principal
 * (a mesma primitiva da busca por contato). Cortados pelo orçamento da URL, como
 * os da busca: pessoal se marca um a um, à mão, então a lista é curta por
 * construção — mas o teto impede o `414` se um dia não for.
 *
 * Exportado porque a rota de contagens (`counts/route.ts`) aplica a MESMA
 * exclusão: badge que conta o que a aba não mostra manda o atendente procurar
 * trabalho que não existe.
 */
export async function idsDeContatosPessoais(
  supabase: Admin,
  organizationId: string,
): Promise<string[]> {
  const { data } = await supabase
    .from("contacts")
    // Service role bypassa RLS: o filtro de organização é manual e obrigatório.
    .select("id")
    .eq("organization_id", organizationId)
    .eq("is_personal", true)
    .limit(500);
  return idsQueCabemNaURL((data ?? []).map((c) => (c as { id: string }).id));
}

/**
 * O filtro `or=` que tira de `crm_leads` o negócio de contato pessoal sem
 * perder o negócio SEM contato.
 *
 * `.not("contact_id", "in", …)` sozinho vira `NOT (contact_id = ANY(…))`, que é
 * NULL (e portanto falso) quando `contact_id` é nulo: o negócio sem contato
 * sumia junto. Devolve `null` quando não há pessoal (nada a filtrar). Vários
 * `or=` no PostgREST somam com E, então convive com outro `.or()` da consulta.
 */
export function filtroDeNegocioSemPessoal(pessoais: readonly string[]): string | null {
  if (pessoais.length === 0) return null;
  return `contact_id.is.null,contact_id.not.in.(${pessoais.join(",")})`;
}

/**
 * A LEITURA PELA OPERAÇÃO de um negócio: o mesmo trio da conversa. `pessoal`
 * vira o 404 mudo da rota (o mesmo de "negócio não encontrado", como a ficha do
 * negócio já responde); `erro` não lê. Negócio que não existe na organização
 * volta `liberada`: quem responde 404 por ele é a própria rota.
 */
export async function leituraDoNegocioPelaOperacao(
  db: Admin,
  onde: { organizationId: string; leadId: string },
): Promise<LeituraPelaOperacao> {
  let contactId: string | null;
  try {
    const { data, error } = await db
      .from("crm_leads")
      .select("contact_id")
      .eq("organization_id", onde.organizationId)
      .eq("id", onde.leadId)
      .maybeSingle();
    if (error) return "erro";
    contactId = (data as { contact_id?: string | null } | null)?.contact_id ?? null;
  } catch {
    return "erro";
  }
  const leitura = await lerPessoalDoContato(db, { organizationId: onde.organizationId, contactId });
  if (leitura.erro !== null) return "erro";
  return leitura.pessoal ? "pessoal" : "liberada";
}
