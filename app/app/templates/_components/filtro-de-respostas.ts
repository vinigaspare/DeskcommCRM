/**
 * O FILTRO DA BIBLIOTECA DE RESPOSTAS RÁPIDAS (base E, Etapa 3).
 *
 * A busca e o "Só minhas" são um RECORTE do que a tela já carregou: nenhum dos
 * dois vai ao servidor, e nenhum muda a ordem. O filtro por GRUPO não mora
 * aqui: ele escolhe qual seção aparece (`soASecao`, em `ListaDeRespostas`), e a
 * seção continua inteira, que é o que deixa o arrasto valer dentro dela.
 */

/** O valor do controle para "sem filtro". */
export const FILTRO_TODOS = "todos";
/** O valor do controle para as respostas pessoais de quem está na tela. */
export const FILTRO_SO_MINHAS = "so-minhas";

/** O mínimo da resposta que o filtro lê. */
export interface RespostaFiltravel {
  title: string;
  body: string;
  shortcut: string | null;
  owner_user_id: string | null;
}

/** Caixa baixa e sem acento: quem digita "preco" acha "Preço". */
function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * A busca olha o título, o atalho e o texto da mensagem. O atalho casa com ou
 * sem a barra: a tela mostra "/oi", e é assim que a pessoa lembra dele.
 */
export function casaComABusca(resposta: RespostaFiltravel, busca: string): boolean {
  const termo = semAcento(busca.trim());
  if (termo === "") return true;
  const semBarra = termo.replace(/^\/+/, "");
  const atalho = semAcento(resposta.shortcut ?? "").replace(/^\/+/, "");
  if (semBarra !== "" && atalho.includes(semBarra)) return true;
  // Quem digitou só a barra quer ver as respostas que têm atalho.
  if (semBarra === "") return atalho !== "";
  return semAcento(resposta.title).includes(termo) || semAcento(resposta.body).includes(termo);
}

/** `true` quando a busca ou o "Só minhas" tiram alguma coisa da lista. */
export function ehRecorte(filtro: { busca: string; soMinhas: boolean }): boolean {
  return filtro.soMinhas || filtro.busca.trim() !== "";
}

/** A lista recortada, na MESMA ordem em que chegou. */
export function filtrarRespostas<T extends RespostaFiltravel>(
  respostas: readonly T[],
  filtro: { busca: string; soMinhas: boolean; usuario: string },
): T[] {
  return respostas.filter(
    (resposta) =>
      (!filtro.soMinhas || resposta.owner_user_id === filtro.usuario) &&
      casaComABusca(resposta, filtro.busca),
  );
}
