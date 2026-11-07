/**
 * O MENU DE FILAS NA ENTRADA: a configuração e a regra, puras.
 *
 * Mora em `organizations.settings.menu_filas`. Desligado por padrão: só o booleano
 * `true` em `ativo` liga, e config quebrada no jsonb vale como desligada. Depende
 * do módulo `setores` da instalação; quem confere é o handler e o rodízio.
 *
 * A lista de opções vai no fim da mensagem, escrita pelo sistema a partir dos
 * setores: assim o cliente nunca lê um número que não leva a lugar nenhum, e
 * renomear um setor não pede para reescrever o texto.
 */
import { z } from "zod";

export const TAMANHO_MAXIMO_DO_TEXTO = 1000;
/** Depois de duas mensagens de opção inválida, a terceira resposta errada tira do menu. */
export const MAXIMO_DE_INVALIDAS = 2;
/** Sem resposta por este tempo desde a última pergunta, sai do menu sem setor. */
export const PRAZO_DO_MENU_MS = 30 * 60 * 1000;
/** Conta no máximo uma resposta inválida neste intervalo: rajada não é tentativa. */
export const INTERVALO_ENTRE_INVALIDAS_S = 60;

export interface OpcaoDoMenu {
  numero: number;
  setor_id: string;
}

export interface ConfigMenuFilas {
  ativo: boolean;
  mensagem: string;
  opcoes: OpcaoDoMenu[];
  mensagem_invalida: string;
}

export const CONFIG_PADRAO: ConfigMenuFilas = {
  ativo: false,
  mensagem: "",
  opcoes: [],
  mensagem_invalida: "",
};

/** O corpo do PATCH de `/api/v1/settings/menu-filas`. */
export const menuFilasEntradaSchema = z
  .object({
    ativo: z.boolean(),
    mensagem: z.string().trim().max(TAMANHO_MAXIMO_DO_TEXTO),
    opcoes: z
      .array(z.object({ numero: z.number().int().min(1).max(9), setor_id: z.string().uuid() }))
      .max(9),
    mensagem_invalida: z.string().trim().max(TAMANHO_MAXIMO_DO_TEXTO),
  })
  .superRefine((c, ctx) => {
    if (new Set(c.opcoes.map((o) => o.numero)).size !== c.opcoes.length) {
      ctx.addIssue({ code: "custom", path: ["opcoes"], message: "Cada opção precisa de um número diferente." });
    }
    if (new Set(c.opcoes.map((o) => o.setor_id)).size !== c.opcoes.length) {
      ctx.addIssue({ code: "custom", path: ["opcoes"], message: "Cada setor pode aparecer em uma opção só." });
    }
    if (!c.ativo) return;
    if (c.opcoes.length === 0) {
      ctx.addIssue({ code: "custom", path: ["opcoes"], message: "Inclua pelo menos uma opção para poder ligar." });
    }
    if (c.mensagem === "") {
      ctx.addIssue({ code: "custom", path: ["mensagem"], message: "Escreva a mensagem do menu para poder ligar." });
    }
    if (c.mensagem_invalida === "") {
      ctx.addIssue({
        code: "custom",
        path: ["mensagem_invalida"],
        message: "Escreva a mensagem de opção inválida para poder ligar.",
      });
    }
  });

/** Nunca lança. O que não passa pela validação da tela não liga nada. */
export function lerConfigMenuFilas(settings: Record<string, unknown> | null | undefined): ConfigMenuFilas {
  const lido = menuFilasEntradaSchema.safeParse(settings?.menu_filas);
  return lido.success ? lido.data : CONFIG_PADRAO;
}

/**
 * O número que a mensagem escolheu, ou `null`. Só a mensagem que É a escolha:
 * "2", "2.", "opção 2", "2️⃣". Texto com um número no meio ("quero 2 camisas") é
 * resposta inválida, nunca escolha sem querer.
 */
export function numeroDaResposta(texto: string | null | undefined): number | null {
  const limpo = (texto ?? "").trim().toLowerCase();
  const achado = /^(?:op[cç][aã]o\s*)?([1-9])(?:️?⃣)?[\s.!)-]*$/u.exec(limpo);
  return achado ? Number(achado[1]) : null;
}

export interface OpcaoComNome extends OpcaoDoMenu {
  nome: string;
}

export interface SetorDoMenu {
  id: string;
  name: string;
  /** Membros com vínculo ativo e papel de atendimento. */
  membrosAtivos: number;
}

/**
 * As opções que o cliente pode escolher, por número. Setor apagado sai, e setor sem
 * atendente ativo também: escolher uma fila vazia só faria o cliente esperar.
 */
export function opcoesVigentes(
  config: Pick<ConfigMenuFilas, "opcoes">,
  setores: ReadonlyArray<SetorDoMenu>,
): OpcaoComNome[] {
  const nomes = new Map(setores.filter((s) => s.membrosAtivos > 0).map((s) => [s.id, s.name]));
  return config.opcoes
    .filter((o) => nomes.has(o.setor_id))
    .map((o) => ({ ...o, nome: nomes.get(o.setor_id)! }))
    .sort((a, b) => a.numero - b.numero);
}

/** O texto configurado mais a lista de opções, escrita pelo sistema. */
export function textoComOpcoes(texto: string, opcoes: readonly OpcaoComNome[]): string {
  return `${texto}\n\n${opcoes.map((o) => `${o.numero} - ${o.nome}`).join("\n")}`;
}
