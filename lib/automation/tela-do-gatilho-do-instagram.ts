/**
 * NAUTILUS (9915): A TELA DOS GATILHOS DO INSTAGRAM.
 *
 * Peça pura que o editor em lista (`RuleEditor`) e o designer
 * (`desenho-da-regra.ts`) usam do mesmo jeito: lê o `trigger_config` gravado
 * para o estado da tela e devolve o `trigger_config` que vai para a API.
 *
 * A tela é DONA de quatro chaves: `media_ids`, `palavras`, `origem` e
 * `uma_vez_por_contato`. Ao salvar, essas quatro saem do que estava guardado
 * antes do merge do `configAoSalvarDaTela`: sem isso, apagar as palavras na
 * tela manteria as palavras antigas (o merge devolveria a chave guardada) e a
 * regra seguiria filtrando por algo que a pessoa já tirou. O resto do guardado
 * (chave que só a API grava) atravessa o salvar, como nos outros gatilhos.
 *
 * Lista vazia não é gravada: "nenhum post escolhido" e "nenhuma palavra" são o
 * "qualquer" do motor, e a ausência da chave diz isso sem inventar `[]`.
 */
import { configAoSalvarDaTela } from "@/lib/automation/config-ao-salvar";
import {
  GATILHO_DE_COMENTARIO,
  GATILHO_DE_DM,
  ORIGENS_DA_DM,
  type OrigemDaDm,
} from "@/lib/automation/gatilhos-do-instagram";

export type TelaDoInstagram = {
  /** Ids das mídias escolhidas. Vazio = qualquer post. */
  posts: string[];
  /**
   * As palavras como a pessoa digitou (uma por linha ou separadas por vírgula).
   * O texto cru fica na tela para a vírgula recém-digitada não sumir; vira
   * lista só ao salvar (`palavrasDoTexto`).
   */
  palavras: string;
  origem: OrigemDaDm;
};

export const TELA_DO_INSTAGRAM_VAZIA: TelaDoInstagram = { posts: [], palavras: "", origem: "qualquer" };

/** As chaves que a tela do Instagram desenha e grava. */
export const CHAVES_DA_TELA_DO_INSTAGRAM = ["media_ids", "palavras", "origem", "uma_vez_por_contato"] as const;

function objeto(config: unknown): Record<string, unknown> | null {
  return config && typeof config === "object" && !Array.isArray(config) ? (config as Record<string, unknown>) : null;
}

/** Uma palavra por linha ou separadas por vírgula; sem vazias e sem repetidas. */
export function palavrasDoTexto(texto: string): string[] {
  const vistas = new Set<string>();
  const lista: string[] = [];
  for (const parte of texto.split(/[\n,]/)) {
    const palavra = parte.trim();
    if (!palavra || vistas.has(palavra)) continue;
    vistas.add(palavra);
    lista.push(palavra);
  }
  return lista;
}

/** O estado da tela a partir do gravado. O que não é reconhecível volta vazio, sem inventar. */
export function telaDoInstagram(config: unknown): TelaDoInstagram {
  const c = objeto(config);
  if (!c) return { ...TELA_DO_INSTAGRAM_VAZIA };
  const posts = Array.isArray(c.media_ids) ? c.media_ids.filter((id): id is string => typeof id === "string") : [];
  const palavras = Array.isArray(c.palavras) ? c.palavras.filter((p): p is string => typeof p === "string") : [];
  const origem = (ORIGENS_DA_DM as readonly unknown[]).includes(c.origem) ? (c.origem as OrigemDaDm) : "qualquer";
  return { posts, palavras: palavras.join("\n"), origem };
}

/**
 * O `trigger_config` de um gatilho do Instagram, a partir da tela.
 *
 * `uma_vez_por_contato` vai sempre, ligado OU desligado (mesma regra do #2974
 * no gatilho de contato novo). A origem vai sempre no gatilho de DM, porque o
 * seletor sempre tem um valor.
 */
export function triggerConfigDoInstagram(entrada: {
  gatilhoDaRegra: string | null | undefined;
  configDaRegra: unknown;
  gatilhoDaTela: string;
  tela: TelaDoInstagram;
  umaVezPorContato: boolean;
}): Record<string, unknown> {
  const palavras = palavrasDoTexto(entrada.tela.palavras);
  const configDaTela: Record<string, unknown> = {};
  if (entrada.gatilhoDaTela === GATILHO_DE_COMENTARIO && entrada.tela.posts.length > 0) {
    configDaTela.media_ids = [...entrada.tela.posts];
  }
  if (palavras.length > 0) configDaTela.palavras = palavras;
  if (entrada.gatilhoDaTela === GATILHO_DE_DM) configDaTela.origem = entrada.tela.origem;
  configDaTela.uma_vez_por_contato = entrada.umaVezPorContato;

  const guardada = objeto(entrada.configDaRegra);
  const semAsChavesDaTela = guardada
    ? Object.fromEntries(
        Object.entries(guardada).filter(([chave]) => !(CHAVES_DA_TELA_DO_INSTAGRAM as readonly string[]).includes(chave)),
      )
    : entrada.configDaRegra;
  return configAoSalvarDaTela({
    gatilhoDaRegra: entrada.gatilhoDaRegra,
    configDaRegra: semAsChavesDaTela,
    gatilhoDaTela: entrada.gatilhoDaTela,
    configDaTela,
  });
}
