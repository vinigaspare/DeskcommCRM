/**
 * NAUTILUS: a campanha em passos (repaginação, Etapa 8).
 *
 * Na interface nova a "Nova campanha" pergunta uma coisa de cada vez: público,
 * mensagem, ritmo e revisar. O formulário é o mesmo (mesmo estado, mesmo
 * salvar, mesmo rascunho); aqui ficam só as regras puras: a ordem dos passos,
 * o que cada um exige para seguir, os modelos de partida e a prévia do texto.
 */
import { renderizar } from "@/lib/campanhas/renderizador";

export const PASSOS_DA_CAMPANHA = ["publico", "mensagem", "ritmo", "revisar"] as const;
export type PassoDaCampanha = (typeof PASSOS_DA_CAMPANHA)[number];

export const ROTULO_DO_PASSO: Record<PassoDaCampanha, string> = {
  publico: "Público",
  mensagem: "Mensagem",
  ritmo: "Ritmo",
  revisar: "Revisar",
};

/** O que o formulário já sabe, para dizer se o passo deixa seguir. */
export interface ProntoDaCampanha {
  nome: boolean;
  /** Número (WhatsApp) ou domínio e remetente (e-mail) escolhidos. */
  envio: boolean;
  criterio: boolean;
  baseLegal: boolean;
  mensagem: boolean;
}

/** O que pode faltar num passo. A tela escreve a frase de cada um. */
export type FaltaDaCampanha = "nome" | "envio" | "baseLegal" | "criterio" | "mensagem";

/** O que falta no passo, na ordem em que aparece na tela. Vazio = pode seguir. */
export function faltaNoPasso(passo: PassoDaCampanha, p: ProntoDaCampanha): FaltaDaCampanha[] {
  const falta: FaltaDaCampanha[] = [];
  if (passo === "publico") {
    if (!p.nome) falta.push("nome");
    if (!p.envio) falta.push("envio");
    if (!p.baseLegal) falta.push("baseLegal");
    if (!p.criterio) falta.push("criterio");
  }
  if (passo === "mensagem" && !p.mensagem) falta.push("mensagem");
  return falta;
}

/** O primeiro passo que ainda não deixa seguir, ou null quando tudo está pronto. */
export function primeiroPassoPendente(p: ProntoDaCampanha): PassoDaCampanha | null {
  return PASSOS_DA_CAMPANHA.find((passo) => faltaNoPasso(passo, p).length > 0) ?? null;
}

export interface ModeloDeCampanha {
  id: string;
  nome: string;
  descricao: string;
  /** O que o modelo preenche. Público por etiqueta fica com a pessoa: a etiqueta é da empresa. */
  campos: { nome: string; semInteracaoDias: string; texto: string };
}

export const MODELOS_DE_CAMPANHA: readonly ModeloDeCampanha[] = [
  {
    id: "reativar",
    nome: "Reativar quem sumiu",
    descricao: "Para quem não fala com você há 60 dias.",
    campos: {
      nome: "Reativação de clientes parados",
      semInteracaoDias: "60",
      texto: '{{saudacao}}, {{primeiro_nome|"tudo bem"}}! Faz tempo que a gente não se fala. Posso te contar o que tem de novo por aqui?',
    },
  },
  {
    id: "retorno",
    nome: "Lembrete de retorno",
    descricao: "Para quem foi atendido há um mês e pode voltar.",
    campos: {
      nome: "Lembrete de retorno",
      semInteracaoDias: "30",
      texto: '{{saudacao}}, {{primeiro_nome|"tudo bem"}}! Já faz um mês do seu último atendimento. Quer que eu veja um horário para você?',
    },
  },
  {
    id: "novidade",
    nome: "Novidade para clientes",
    descricao: "Um aviso curto para quem já é cliente. Escolha a etiqueta no público.",
    campos: {
      nome: "Novidade para clientes",
      semInteracaoDias: "",
      texto: '{{saudacao}}, {{primeiro_nome|"tudo bem"}}! Temos uma novidade e lembrei de você: (conte a novidade aqui). Quer saber mais?',
    },
  },
];

/** Nome de exemplo da prévia: a pessoa vê como o texto chega, não um código. */
export const NOME_DE_EXEMPLO = "Maria Souza";

/** O texto como chega no celular do cliente de exemplo, agora, no fuso da empresa. */
export function previaDaMensagem(texto: string, agora: Date, fuso: string): string {
  return renderizar(texto, { nome: NOME_DE_EXEMPLO }, { agora, fuso }).texto;
}
