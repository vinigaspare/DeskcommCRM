/**
 * A ALTURA DA ÁREA DA GRADE (base E, Etapa 7).
 *
 * No computador a grade ocupa o que sobra da janela: desconta as faixas de
 * cima, a barra de busca (3.5rem), o cabeçalho da casca (`--abas-do-grupo`), o
 * respiro da página e o que esta tela põe acima da grade (a faixa de números e
 * a faixa de navegação, 10.5rem). Abaixo de `lg` a página rola e a grade tem
 * altura fixa.
 *
 * Mora num arquivo só porque o esqueleto de carregamento precisa da MESMA
 * altura: esqueleto menor que o conteúdo faz a tela pular quando o dado chega.
 */
export const ALTURA_NO_COMPUTADOR =
  "lg:h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px))-10.5rem)] lg:min-h-[28rem]";

/** A grade: altura fixa no celular, o que sobra da janela no computador. */
export const ALTURA_DA_AREA_DA_GRADE = `max-lg:h-[32rem] ${ALTURA_NO_COMPUTADOR}`;
