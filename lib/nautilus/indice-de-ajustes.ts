/**
 * NAUTILUS: o índice de Configurações da interface nova (Etapa 11).
 *
 * As telas de ajuste, que o hub de hoje junta em "Sua empresa" quase inteiras,
 * viram seis grupos pela pergunta de quem procura: Sua conta, Sua empresa,
 * Canais, Equipe, Cobrança e Avançado (este, fechado). Recebe só os destinos
 * que o papel já vê e reagrupa; nunca mostra o que o catálogo escondeu. Tela
 * nova que ninguém pôs num grupo cai no Avançado, para não sumir.
 */
export interface GrupoDeAjustes {
  id: "conta" | "empresa" | "canais" | "equipe" | "cobranca" | "avancado";
  titulo: string;
  hrefs: string[];
  recolhido?: boolean;
}

const ORDEM: readonly Omit<GrupoDeAjustes, "hrefs">[] = [
  { id: "conta", titulo: "Sua conta" },
  { id: "empresa", titulo: "Sua empresa" },
  { id: "canais", titulo: "Canais" },
  { id: "equipe", titulo: "Equipe" },
  { id: "cobranca", titulo: "Cobrança" },
  { id: "avancado", titulo: "Avançado", recolhido: true },
];

export const GRUPO_DO_AJUSTE: Readonly<Record<string, GrupoDeAjustes["id"]>> = {
  "/app/settings/profile": "conta",
  "/app/settings/security": "conta",
  "/app/settings/notifications": "conta",
  "/app/settings/aplicativo": "conta",
  "/app/settings/tenant": "empresa",
  "/app/settings/marca": "empresa",
  "/app/settings/tenant/agenda": "empresa",
  "/app/agenda/avisos": "empresa",
  "/app/settings/metas": "empresa",
  "/app/settings/recuperacao": "empresa",
  "/app/settings/tags": "empresa",
  "/app/settings/central-de-ajuda": "empresa",
  "/app/settings/tenant/proposals": "empresa",
  "/app/settings/tenant/proposals/modelos": "empresa",
  "/app/settings/tenant/financeiro": "empresa",
  "/app/connections": "canais",
  "/app/settings/email": "canais",
  "/app/settings/instagram": "canais",
  "/app/settings/chat-do-site": "canais",
  "/app/settings/meta-ads": "canais",
  "/app/settings/conversoes": "canais",
  "/app/team": "equipe",
  "/app/settings/atendimento": "equipe",
  "/app/settings/billing": "cobranca",
};

/**
 * Palavras que a pessoa digita e que nem o nome nem a explicação da tela têm
 * ("senha" não aparece em Segurança). Só ajudam a achar; não aparecem na tela.
 */
export const PALAVRAS_DO_AJUSTE: Readonly<Record<string, string>> = {
  "/app/settings/security": "senha login acesso duas etapas 2fa",
  "/app/settings/profile": "nome foto idioma fuso",
  "/app/settings/notifications": "aviso alerta email push",
  "/app/settings/marca": "logo cor identidade",
  "/app/connections": "whatsapp numero qr code conectar canal",
  "/app/team": "convidar usuario pessoas atendente vendedor",
  "/app/settings/billing": "pagamento fatura plano assinatura cartao",
  "/app/settings/tags": "etiquetas",
  "/app/settings/tenant": "empresa cnpj dados lgpd",
  "/app/settings/api-tokens": "integracao chave api",
  "/app/settings/recuperacao": "perdido perda reativar retomar cliente follow-up",
};

/** Os destinos visíveis, nos seis grupos e na ordem do mapa; grupo vazio sai. */
export function agruparAjustes(visiveis: readonly string[]): GrupoDeAjustes[] {
  const ordemDoMapa = Object.keys(GRUPO_DO_AJUSTE);
  const posicao = (h: string) => {
    const i = ordemDoMapa.indexOf(h);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return ORDEM.map((g) => ({
    ...g,
    hrefs: visiveis
      .filter((h) => (GRUPO_DO_AJUSTE[h] ?? "avancado") === g.id)
      .sort((a, b) => posicao(a) - posicao(b)),
  })).filter((g) => g.hrefs.length > 0);
}

/** Minúsculo e sem acento, para "notificacoes" achar "Notificações". */
export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

/** A busca do índice: todas as palavras precisam aparecer no nome ou na explicação. */
export function casaComABusca(termo: string, ...campos: string[]): boolean {
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return true;
  const alvo = normalizar(campos.join(" "));
  return palavras.every((p) => alvo.includes(p));
}
