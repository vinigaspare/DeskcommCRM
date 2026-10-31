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
 *
 * Nautilus (9916): o gatilho de clique em botão guarda a automação e o botão
 * "continuar fluxo" que o disparam (`regra_id` e `botao_id`).
 */
import { configAoSalvarDaTela } from "@/lib/automation/config-ao-salvar";
import { PASSO_SE, caminhosDoSe, type AcaoCrua } from "@/lib/automation/passos";
import {
  GATILHO_DE_BOTAO,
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
  /** Gatilho de botão: a automação que mandou a DM com o botão. `""` = não escolhida. */
  regra_id: string;
  /** Gatilho de botão: o id do botão dentro da ação. `""` = não escolhido. */
  botao_id: string;
};

export const TELA_DO_INSTAGRAM_VAZIA: TelaDoInstagram = {
  posts: [],
  palavras: "",
  origem: "qualquer",
  regra_id: "",
  botao_id: "",
};

/** As chaves que a tela do Instagram desenha e grava. */
export const CHAVES_DA_TELA_DO_INSTAGRAM = [
  "media_ids",
  "palavras",
  "origem",
  "regra_id",
  "botao_id",
  "uma_vez_por_contato",
] as const;

/** Um botão "continuar fluxo" de uma DM, como o gatilho de botão o escolhe. */
export type BotaoDeFluxo = { id: string; titulo: string };

/**
 * Os botões "continuar fluxo" das DMs de uma regra, em ordem e sem repetir id.
 * Desce nos dois caminhos de cada "se": a DM com botão pode estar dentro de uma
 * ramificação.
 */
export function botoesDeFluxo(acoes: readonly AcaoCrua[] | null | undefined): BotaoDeFluxo[] {
  const achados: BotaoDeFluxo[] = [];
  const percorrer = (lista: readonly AcaoCrua[]) => {
    for (const acao of lista) {
      if (!acao || typeof acao.type !== "string") continue;
      if (acao.type === PASSO_SE) {
        const { sim, nao } = caminhosDoSe(acao);
        percorrer(sim);
        percorrer(nao);
        continue;
      }
      if (acao.type !== "instagram_send_dm") continue;
      const botoes = Array.isArray(acao.config?.botoes) ? (acao.config.botoes as unknown[]) : [];
      for (const b of botoes) {
        if (!b || typeof b !== "object") continue;
        const { id, titulo, tipo } = b as Record<string, unknown>;
        if (tipo !== "fluxo" || typeof id !== "string" || !id) continue;
        if (achados.some((x) => x.id === id)) continue;
        achados.push({ id, titulo: typeof titulo === "string" ? titulo : id });
      }
    }
  };
  percorrer(acoes ?? []);
  return achados;
}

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
  const regraId = typeof c.regra_id === "string" ? c.regra_id : "";
  const botaoId = typeof c.botao_id === "string" ? c.botao_id : "";
  return { posts, palavras: palavras.join("\n"), origem, regra_id: regraId, botao_id: botaoId };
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
  const configDaTela: Record<string, unknown> = {};
  if (entrada.gatilhoDaTela === GATILHO_DE_BOTAO) {
    // Os dois são obrigatórios no schema: sem a escolha, a chave fica de fora e
    // a recusa da porta diz o que falta ("Escolha a automação e o botão...").
    if (entrada.tela.regra_id) configDaTela.regra_id = entrada.tela.regra_id;
    if (entrada.tela.botao_id) configDaTela.botao_id = entrada.tela.botao_id;
  } else {
    const palavras = palavrasDoTexto(entrada.tela.palavras);
    if (entrada.gatilhoDaTela === GATILHO_DE_COMENTARIO && entrada.tela.posts.length > 0) {
      configDaTela.media_ids = [...entrada.tela.posts];
    }
    if (palavras.length > 0) configDaTela.palavras = palavras;
    if (entrada.gatilhoDaTela === GATILHO_DE_DM) configDaTela.origem = entrada.tela.origem;
  }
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
