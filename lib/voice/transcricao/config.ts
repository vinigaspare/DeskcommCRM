/**
 * NAUTILUS: gravar e transcrever as ligações que a equipe faz pelo CRM ("Eu ligo"
 * pela API4COM e "Ligar pelo WhatsApp"). A empresa liga em Chamadas; nasce
 * desligado porque grava voz (dado sensível na LGPD) e transcreve com a chave
 * de IA da empresa.
 *
 * Mora em `organizations.settings.transcricao_de_ligacoes`. Sem dependência de
 * servidor: a tela e as rotas leem daqui.
 */
export interface ConfigDaTranscricao {
  ligada: boolean;
}

export function lerConfigDaTranscricao(settings: unknown): ConfigDaTranscricao {
  const t = (settings as { transcricao_de_ligacoes?: { ligada?: unknown } } | null)?.transcricao_de_ligacoes;
  return { ligada: t?.ligada === true };
}
