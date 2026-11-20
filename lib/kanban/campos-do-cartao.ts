/**
 * "Campos do cartão" (base E, lote 5): o que cada cartão do funil mostra.
 *
 * O desenho aprovado do funil tem o painel com as chaves. A escolha é de QUEM
 * OLHA o quadro, não da empresa: fica no navegador, por funil, como a largura de
 * uma coluna. Não vai ao banco porque nada no servidor depende dela, e uma
 * escolha de vista não pode mudar o quadro de um colega.
 *
 * O padrão mostra TUDO o que o cartão já mostrava antes do painel existir
 * (telefone, última mensagem e dias na etapa inclusive). O desenho desliga três
 * desses por padrão, mas esconder de quem já usa o produto o que ele via ontem
 * é tirar recurso distribuído; quem quiser o cartão enxuto do desenho desliga.
 */

export const CAMPOS_DO_CARTAO = [
  "valor",
  "dona",
  "etiquetas",
  "origem",
  "canal",
  "telefone",
  "ultimaMensagem",
  "diasNaEtapa",
] as const;

export type CampoDoCartao = (typeof CAMPOS_DO_CARTAO)[number];

export type EscolhaDosCampos = Record<CampoDoCartao, boolean>;

export const CAMPOS_PADRAO: EscolhaDosCampos = {
  valor: true,
  dona: true,
  etiquetas: true,
  origem: true,
  canal: true,
  telefone: true,
  ultimaMensagem: true,
  diasNaEtapa: true,
};

/** Rótulo de tela de cada chave, na ordem do painel. */
export const ROTULO_DO_CAMPO: Record<CampoDoCartao, string> = {
  valor: "Valor",
  dona: "Responsável",
  etiquetas: "Etiquetas",
  origem: "Origem",
  canal: "Canal",
  telefone: "Telefone e e-mail",
  ultimaMensagem: "Última mensagem",
  diasNaEtapa: "Dias na etapa",
};

export function chaveDosCampos(pipelineId: string): string {
  return `nautilus:campos-do-cartao:${pipelineId}`;
}

/**
 * Lê o que o navegador guardou. Qualquer coisa estranha (JSON quebrado, chave
 * desconhecida, valor que não é booleano) cai no padrão daquela chave: uma
 * preferência corrompida nunca pode esvaziar o cartão.
 */
export function lerEscolha(bruto: string | null | undefined): EscolhaDosCampos {
  if (!bruto) return { ...CAMPOS_PADRAO };
  let dado: unknown;
  try {
    dado = JSON.parse(bruto);
  } catch {
    return { ...CAMPOS_PADRAO };
  }
  const escolha = { ...CAMPOS_PADRAO };
  if (dado && typeof dado === "object") {
    for (const campo of CAMPOS_DO_CARTAO) {
      const v = (dado as Record<string, unknown>)[campo];
      if (typeof v === "boolean") escolha[campo] = v;
    }
  }
  return escolha;
}

/** Quantas chaves estão fora do padrão: o contador do botão do painel. */
export function quantasMudaram(escolha: EscolhaDosCampos): number {
  return CAMPOS_DO_CARTAO.filter((c) => escolha[c] !== CAMPOS_PADRAO[c]).length;
}
