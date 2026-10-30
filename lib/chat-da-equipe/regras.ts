/**
 * NAUTILUS: O CHAT DA EQUIPE — canais da empresa, mensagens e respostas em fio.
 *
 * A equipe falava do cliente no WhatsApp pessoal. Aqui a conversa fica dentro
 * do CRM: canais por empresa (`geral`, `vendas`), mensagem no canal e resposta
 * no fio daquela mensagem (um nível só, sem fio dentro de fio), menção a colega
 * pelo mesmo autocompletar da nota interna e contagem de não lidas no menu.
 *
 * Tudo o que dá para decidir sem banco mora aqui, puro, para o teste chegar:
 * o nome do canal, quem uma mensagem menciona e o que conta como não lida.
 */
import { z } from "zod";

import { idsDeMencaoEstrutural } from "@/lib/notifications/mentions";

/** Canais ativos por empresa. Mais que isso vira bagunça, não organização. */
export const MAX_CANAIS_ATIVOS = 30;

/** Mensagens do canal por página (as mais recentes primeiro na leitura). */
export const MENSAGENS_POR_PAGINA = 50;

/** O canal que toda empresa ganha na primeira vez que abre o chat. */
export const CANAL_PADRAO = "geral";

/** Teto de mensagens lidas para contar as não lidas: acima disso o menu já diz 99+. */
export const TETO_DA_CONTAGEM = 1000;

/** Arquivos por mensagem e tamanho de cada um. O mesmo número do bucket e do CHECK da 9909. */
export const MAX_ANEXOS = 5;
export const TAMANHO_MAXIMO_DO_ANEXO = 10 * 1024 * 1024;
export const BUCKET_DOS_ANEXOS = "team-chat-files";

/** `canal` tem nome e é da equipe toda; `direta` é a conversa de duas pessoas. */
export type TipoDoCanal = "canal" | "direta";

export interface CanalDoChat {
  id: string;
  tipo: TipoDoCanal;
  /** Nulo na conversa direta: quem ela é sai do par. */
  nome: string | null;
  descricao: string | null;
  criado_por: string | null;
  arquivado_em: string | null;
  created_at: string;
  pessoa_a: string | null;
  pessoa_b: string | null;
}

export interface CanalComContagem extends CanalDoChat {
  nao_lidas: number;
  mencoes: number;
  /** Na conversa direta, a outra pessoa (para quem pediu a lista). */
  com: string | null;
}

export interface MensagemDoChat {
  id: string;
  canal_id: string;
  resposta_a: string | null;
  autor_id: string | null;
  autor_nome: string | null;
  corpo: string;
  mencionados: string[];
  created_at: string;
  /** Preenchido quando o autor mudou o texto: a tela mostra "editada". */
  editada_em?: string | null;
  /** Apagar é marcar: corpo vazio, sem menções nem anexos, e o fio continua. */
  apagada_em?: string | null;
  anexos?: AnexoNaTela[];
}

/** O anexo como o banco guarda. O caminho nunca sai para a tela. */
export interface AnexoGuardado {
  caminho: string;
  nome: string;
  tipo: string;
  tamanho: number;
}

/** O anexo como a tela recebe: baixa pela rota, pelo índice. */
export interface AnexoNaTela {
  nome: string;
  tipo: string;
  tamanho: number;
  imagem: boolean;
}

/** Mensagem do canal com o resumo do fio dela. */
export interface MensagemComFio extends MensagemDoChat {
  respostas: number;
  ultima_resposta_em: string | null;
}

/** A menção que ainda não foi lida: o que o sino avisa. */
export interface MencaoNaoLida {
  id: string;
  canal_id: string;
  canal_nome: string;
  /** Mensagem de conversa direta: todas avisam, não só a menção. */
  direta: boolean;
  resposta_a: string | null;
  autor_nome: string | null;
  corpo: string;
  created_at: string;
}

/**
 * O nome como o canal guarda: sem `#`, minúsculo, espaço vira hífen.
 *
 * Acento fica: "pós-venda" é o nome que a equipe usa. Sai só o que não é letra,
 * número, hífen ou sublinhado, para o nome caber num `#nome` sem quebrar.
 */
export function normalizarNomeDoCanal(texto: string): string {
  return texto
    .trim()
    .replace(/^#+/, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

export const canalEntradaSchema = z.object({
  nome: z.string().max(80).transform(normalizarNomeDoCanal).pipe(z.string().min(1).max(40)),
  descricao: z
    .string()
    .trim()
    .max(200)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
});

export const canalAlteracaoSchema = z.object({
  arquivado: z.boolean(),
});

export const diretaEntradaSchema = z.object({
  com: z.string().uuid(),
});

export const edicaoSchema = z.object({
  corpo: z.string().trim().max(4000),
});

export const mensagemEntradaSchema = z.object({
  corpo: z.string().trim().min(1).max(4000),
  resposta_a: z.string().uuid().optional().nullable(),
});

/**
 * Quem a mensagem menciona, de verdade.
 *
 * Só o caminho estrutural (`@[Nome](mencao:<id>)`, gravado pelo autocompletar):
 * no chat não existe nota antiga para o caminho textual proteger. E só id que
 * é membro desta empresa, tirando o próprio autor. Um id de outra empresa
 * colado no corpo não vira aviso para ninguém.
 */
export function mencionadosDoCorpo(corpo: string, membros: readonly string[], autorId: string): string[] {
  const citados = new Set(idsDeMencaoEstrutural(corpo));
  if (citados.size === 0) return [];
  const autor = autorId.toLowerCase();
  return membros.filter((id) => citados.has(id.toLowerCase()) && id.toLowerCase() !== autor);
}

/**
 * Desde quando conta como não lida, num canal.
 *
 * Quem já abriu o canal: o ponto de leitura. Quem nunca abriu: desde que entrou
 * na empresa, ou desde que o canal nasceu, o que vier depois. Sem isso a pessoa
 * recém-chegada abriria o CRM com o histórico inteiro marcado como não lido.
 */
export function marcoDeLeitura(lidoAte: string | null, entrouEm: string | null, canalCriadoEm: string): string {
  if (lidoAte) return lidoAte;
  if (entrouEm && Date.parse(entrouEm) > Date.parse(canalCriadoEm)) return entrouEm;
  return canalCriadoEm;
}

/**
 * Não lidas e menções por canal.
 *
 * Conta mensagem do canal e resposta no fio: a resposta à minha mensagem é a
 * que eu mais preciso ver. Mensagem minha nunca conta, nem a de canal que não
 * está nos marcos (arquivado ou de outra empresa).
 */
export function contarNaoLidas(
  mensagens: ReadonlyArray<Pick<MensagemDoChat, "canal_id" | "autor_id" | "created_at" | "mencionados">>,
  marcos: ReadonlyMap<string, string>,
  userId: string,
): Map<string, { nao_lidas: number; mencoes: number }> {
  const contagem = new Map<string, { nao_lidas: number; mencoes: number }>();
  for (const canalId of marcos.keys()) contagem.set(canalId, { nao_lidas: 0, mencoes: 0 });
  for (const m of mensagens) {
    const marco = marcos.get(m.canal_id);
    if (!marco || m.autor_id === userId) continue;
    if (Date.parse(m.created_at) <= Date.parse(marco)) continue;
    const c = contagem.get(m.canal_id);
    if (!c) continue;
    c.nao_lidas += 1;
    if (m.mencionados.includes(userId)) c.mencoes += 1;
  }
  return contagem;
}

/** O resumo do fio de cada mensagem do canal, a partir das respostas lidas. */
export function resumoDosFios(
  respostas: ReadonlyArray<Pick<MensagemDoChat, "resposta_a" | "created_at">>,
): Map<string, { respostas: number; ultima_resposta_em: string | null }> {
  const fios = new Map<string, { respostas: number; ultima_resposta_em: string | null }>();
  for (const r of respostas) {
    if (!r.resposta_a) continue;
    const atual = fios.get(r.resposta_a) ?? { respostas: 0, ultima_resposta_em: null };
    atual.respostas += 1;
    if (!atual.ultima_resposta_em || Date.parse(r.created_at) > Date.parse(atual.ultima_resposta_em)) {
      atual.ultima_resposta_em = r.created_at;
    }
    fios.set(r.resposta_a, atual);
  }
  return fios;
}

/** O endereço da tela que abre o canal e, se houver, o fio. */
export function enderecoDoChat(canalId: string, fioId?: string | null): string {
  const params = new URLSearchParams({ canal: canalId });
  if (fioId) params.set("fio", fioId);
  return `/app/equipe?${params.toString()}`;
}

/**
 * O par da conversa direta, em ordem. É a ordem que faz a mesma dupla ter uma
 * conversa só: (Ana, Bruno) e (Bruno, Ana) viram a mesma linha no índice único.
 */
export function parDaDireta(eu: string, outra: string): { pessoa_a: string; pessoa_b: string } {
  const [a, b] = [eu.toLowerCase(), outra.toLowerCase()].sort();
  return { pessoa_a: a!, pessoa_b: b! };
}

/** Canal da equipe: todos da empresa. Conversa direta: só as duas pessoas. */
export function enxergaCanal(canal: Pick<CanalDoChat, "tipo" | "pessoa_a" | "pessoa_b">, userId: string): boolean {
  if (canal.tipo !== "direta") return true;
  const eu = userId.toLowerCase();
  return canal.pessoa_a?.toLowerCase() === eu || canal.pessoa_b?.toLowerCase() === eu;
}

/** Na conversa direta, quem é a outra pessoa para quem está olhando. */
export function outraPessoa(canal: Pick<CanalDoChat, "tipo" | "pessoa_a" | "pessoa_b">, userId: string): string | null {
  if (canal.tipo !== "direta") return null;
  return canal.pessoa_a?.toLowerCase() === userId.toLowerCase() ? canal.pessoa_b : canal.pessoa_a;
}

/** Só o autor edita, e mensagem apagada não volta a ter texto. */
export function podeEditar(m: Pick<MensagemDoChat, "autor_id" | "apagada_em">, userId: string): boolean {
  return !m.apagada_em && !!m.autor_id && m.autor_id.toLowerCase() === userId.toLowerCase();
}

/** O autor apaga a sua; gerente e acima apagam a de qualquer um da empresa. */
export function podeApagar(
  m: Pick<MensagemDoChat, "autor_id" | "apagada_em">,
  userId: string,
  gerente: boolean,
): boolean {
  if (m.apagada_em) return false;
  return gerente || (!!m.autor_id && m.autor_id.toLowerCase() === userId.toLowerCase());
}

const IMAGENS: ReadonlyArray<{ tipo: string; ext: string; casa: (b: Uint8Array) => boolean }> = [
  { tipo: "image/png", ext: "png", casa: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x) },
  { tipo: "image/jpeg", ext: "jpg", casa: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { tipo: "image/gif", ext: "gif", casa: (b) => String.fromCharCode(...b.slice(0, 6)) === "GIF87a" || String.fromCharCode(...b.slice(0, 6)) === "GIF89a" },
  { tipo: "image/webp", ext: "webp", casa: (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP" },
];

/**
 * O tipo do anexo, decidido pelos BYTES, nunca pelo que o navegador disse.
 *
 * Imagem (PNG, JPEG, GIF, WEBP) e PDF são reconhecidos pela assinatura; o
 * resto vira arquivo comum, guardado como `.bin` e sempre baixado, nunca
 * aberto no navegador. É isso que impede um HTML ou SVG anexado de rodar
 * script na origem do CRM.
 */
export function tipoDoAnexo(bytes: Uint8Array): { tipo: string; ext: string; imagem: boolean } {
  for (const i of IMAGENS) if (bytes.length >= 12 && i.casa(bytes)) return { tipo: i.tipo, ext: i.ext, imagem: true };
  if (String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return { tipo: "application/pdf", ext: "pdf", imagem: false };
  return { tipo: "application/octet-stream", ext: "bin", imagem: false };
}

export function ehImagemDoChat(tipo: string): boolean {
  return IMAGENS.some((i) => i.tipo === tipo);
}

/** O nome que a tela mostra e o download sugere: sem pasta, sem caractere de controle, até 120. */
export function nomeSeguroDoArquivo(nome: string): string {
  const base = nome.split(/[\\/]/).pop() ?? "";
  const limpo = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").trim();
  return (limpo || "arquivo").slice(0, 120);
}

/** O caminho é DESTA empresa e deste canal, na forma que a rota gera? */
export function anexoPertenceAoCanal(caminho: string, orgId: string, canalId: string): boolean {
  const prefixo = `${orgId.toLowerCase()}/${canalId.toLowerCase()}/`;
  return (
    caminho.startsWith(prefixo) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|gif|webp|pdf|bin)$/.test(caminho.slice(prefixo.length))
  );
}

/** A mensagem como a tela recebe: anexos sem o caminho, apagada sem conteúdo. */
export function mensagemParaTela<T extends { anexos?: unknown; apagada_em?: string | null; corpo: string; mencionados?: string[] | null }>(
  m: T,
): Omit<T, "anexos"> & { anexos: AnexoNaTela[]; mencionados: string[] } {
  const guardados = Array.isArray(m.anexos) ? (m.anexos as AnexoGuardado[]) : [];
  return {
    ...m,
    corpo: m.apagada_em ? "" : m.corpo,
    mencionados: m.apagada_em ? [] : (m.mencionados ?? []),
    anexos: m.apagada_em
      ? []
      : guardados.map((a) => ({ nome: a.nome, tipo: a.tipo, tamanho: a.tamanho, imagem: ehImagemDoChat(a.tipo) })),
  };
}

/** O endereço de um anexo, pelo índice na mensagem. */
export function enderecoDoAnexo(mensagemId: string, indice: number): string {
  return `/api/v1/chat-da-equipe/mensagens/${mensagemId}/anexos/${indice}`;
}
