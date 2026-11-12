/**
 * NAUTILUS (Fase 2 do plano de paridade com a 3C): o vocabulário da ligação que
 * a pessoa faz pelo CRM. Sem dependência de servidor: a ficha e a tela de
 * Chamadas importam daqui, e `ligacao-humana.ts` reexporta.
 */

/** O que a pessoa marca depois de desligar. */
export const RESULTADOS_DA_PESSOA = [
  "conversou",
  "agendou",
  "pediu_retorno",
  "sem_interesse",
  "numero_errado",
  "nao_atendeu",
  "caixa_postal",
] as const;
export type ResultadoDaPessoa = (typeof RESULTADOS_DA_PESSOA)[number];

export const ROTULO_DO_RESULTADO_DA_PESSOA: Record<ResultadoDaPessoa, string> = {
  conversou: "Conversou",
  agendou: "Marcou horário",
  pediu_retorno: "Pediu retorno",
  sem_interesse: "Não tem interesse",
  numero_errado: "Número errado",
  nao_atendeu: "Não atendeu",
  caixa_postal: "Caixa postal",
};

/** Por que a API4COM recusou o pedido, na língua da tela. */
export const RECUSAS_DA_API4COM = [
  "token_invalido",
  "plano",
  "ramal",
  "numero_invalido",
  "webphone_offline",
  "limite",
  "indisponivel",
] as const;
export type RecusaDaApi4com = (typeof RECUSAS_DA_API4COM)[number];

export const MENSAGEM_DA_RECUSA: Record<RecusaDaApi4com | "sem_linha" | "em_ligacao", string> = {
  sem_linha: "Você ainda não conectou o seu telefone. Cole o seu token da API4COM em Configurações › Perfil, em Telefone.",
  token_invalido: "A API4COM recusou o seu token. Cole um token novo em Configurações › Perfil, em Telefone.",
  plano: "O seu plano na API4COM não permite ligar agora. Fale com quem administra a conta da API4COM.",
  ramal: "A API4COM não achou o seu ramal. Tente de novo; se continuar, conecte o telefone de novo em Configurações › Perfil, em Telefone.",
  numero_invalido: "A API4COM recusou o número do contato. Confira o telefone na ficha.",
  webphone_offline: "O seu Webphone da API4COM está fechado ou offline. Abra a extensão no Chrome, confira se aparece \"Você está online\" e tente de novo.",
  limite: "Foram muitas ligações neste minuto. Espere um pouco e tente de novo.",
  indisponivel: "A API4COM está indisponível agora. Tente de novo em alguns segundos.",
  em_ligacao: "Você já está numa ligação. Desligue no Webphone antes de ligar de novo.",
};

export function recusaDoStatus(status: number | null): RecusaDaApi4com {
  if (status === 401) return "token_invalido";
  if (status === 402 || status === 403) return "plano";
  if (status === 404) return "ramal";
  if (status === 422) return "numero_invalido";
  if (status === 424) return "webphone_offline";
  if (status === 429) return "limite";
  return "indisponivel";
}

export interface MetadadoDaLigacaoHumana {
  ramal: string;
  recusa?: RecusaDaApi4com | null;
  sem_retorno?: boolean;
  resultado?: ResultadoDaPessoa | null;
  anotacao?: string | null;
  registrado_em?: string | null;
}

export function lerLigacaoHumana(metadata: unknown): MetadadoDaLigacaoHumana | null {
  const m = (metadata as { ligacao_humana?: unknown } | null)?.ligacao_humana;
  return m && typeof m === "object" ? (m as MetadadoDaLigacaoHumana) : null;
}

