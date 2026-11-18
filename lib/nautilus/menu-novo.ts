/**
 * NAUTILUS: O MENU DA INTERFACE NOVA (Etapa 4 da repaginação, direção A).
 *
 * Os mesmos destinos do catálogo (`lib/navigation/catalogo.ts`), reagrupados
 * pelo trabalho do dia: Início, Conversas, Clientes, Divulgar, IA, Agenda e
 * Resultados no trilho, e Ajustes no rodapé. Quem decide O QUE cada papel vê
 * continua sendo `destinosDaInterface` (papel, perfil de interface, módulos e
 * capacidades): este módulo só recebe a lista já filtrada e decide ONDE cada
 * destino mora. Destino que nenhum grupo nomeia cai em Ajustes, para nada sumir
 * do menu (teste em menu-novo.test.ts).
 */
import type { NavDestination } from "@/lib/navigation/registry";
import { ChartLineUp, House } from "@/lib/ui/icons";

import { GRUPO_DO_AJUSTE } from "./indice-de-ajustes";

export type IdDoGrupoNovo =
  | "inicio"
  | "conversas"
  | "clientes"
  | "divulgar"
  | "ia"
  | "agenda"
  | "resultados"
  | "ajustes";

export interface DefinicaoDoGrupoNovo {
  id: IdDoGrupoNovo;
  label: string;
  /** Destinos do grupo, na ordem em que aparecem nas abas. */
  hrefs: readonly string[];
  /** Rotas que pertencem ao grupo sem estar nas abas (detalhe, criação). */
  prefixos?: readonly string[];
  /** Página com tudo do grupo, quando as abas não cabem tudo. */
  hub?: { href: string; label: string };
  /** Nome da tela no menu novo, quando o do catálogo é técnico demais. */
  rotulos?: Readonly<Record<string, string>>;
  /** Ajustes não lista abas: o índice de ajustes já é a lista. */
  semAbas?: boolean;
  /**
   * Telas que moram DENTRO de outra tela do grupo: não ganham aba própria, e
   * quando estão abertas acendem a aba da tela que as contém. A chave é o
   * endereço (ou o prefixo dele) e o valor é a aba que acende. Base E, Etapa 3:
   * a Nuvemshop, o canal oficial e os modelos dele moram em Conexões.
   */
  dentro?: Readonly<Record<string, string>>;
  /** Quantas abas este grupo mostra, quando o desenho da área pede menos que o padrão. */
  maximoDeAbas?: number;
}

/** Quantas abas o grupo mostra antes do "Tudo de...". A tela aberta sempre aparece. */
export const MAXIMO_DE_ABAS = 6;

export const GRUPOS_NOVOS: readonly DefinicaoDoGrupoNovo[] = [
  { id: "inicio", label: "Início", hrefs: ["/app/inicio", "/app/radar"] },
  {
    id: "conversas",
    label: "Conversas",
    hrefs: ["/app/inbox", "/app/equipe", "/app/templates", "/app/connections", "/app/integrations/nuvemshop"],
    // A Nuvemshop continua sendo destino do catálogo (e do menu inteiro, no
    // "Mais"), mas a porta dela é a tela de Conexões, no grupo E-commerce. O
    // canal oficial e os modelos dele têm endereço de Ajustes e são telas de
    // Conexões: abrem com o cabeçalho de Conversas.
    dentro: {
      "/app/integrations/nuvemshop": "/app/connections",
      "/app/settings/canal-oficial": "/app/connections",
      "/app/settings/templates": "/app/connections",
    },
  },
  {
    id: "clientes",
    label: "Clientes",
    // Base E, Etapa 4: as cinco abas do desenho primeiro (Funil, Contatos,
    // Tarefas, Produtos, Chamadas); o resto fica no "Mais". Quem não tem
    // Produtos ou Chamadas ligados vê as seguintes subirem para o lugar.
    hrefs: [
      "/app/kanban",
      "/app/contacts",
      "/app/tasks",
      "/app/products",
      "/app/calls",
      "/app/prospecting",
      "/app/calls/campanhas",
      "/app/tasks/planos",
      "/app/companies",
      "/app/people",
      "/app/proposals",
      "/app/comandas",
      "/app/imports",
      "/app/settings/tenant/pipelines",
    ],
    prefixos: ["/app/pipelines", "/app/leads", "/app/crm"],
    rotulos: { "/app/kanban": "Funil" },
    maximoDeAbas: 5,
    hub: { href: "/app/crm", label: "Mais" },
  },
  { id: "divulgar", label: "Divulgar", hrefs: ["/app/campaigns", "/app/webhooks"], rotulos: { "/app/webhooks": "Automações" } },
  {
    id: "ia",
    label: "IA",
    // As do dia a dia primeiro (Etapa 9); as técnicas ficam no fim e no
    // "Avançado" do hub, longe das abas.
    hrefs: [
      "/app/ai/agents",
      "/app/ai/acompanhar",
      "/app/ai/followups",
      "/app/ai/knowledge/sources",
      "/app/ai/cases",
      "/app/ai/knowledge/revisao",
      "/app/ai/inbox",
      "/app/ai/atendimento",
      "/app/ai/proposals",
      "/app/ai/usage",
      "/app/ai/memory",
      "/app/ai/skills",
      "/app/ai/routers",
      "/app/ai/runs",
      "/app/ai/credentials",
      "/app/ai/providers",
      "/app/ai/cases/avisos",
    ],
    // Base E (Etapa 6): cinco abas e o "Mais". Revisão e memória moram em
    // Conhecimento, alertas em Casos e execuções em Acompanhar.
    // Os nomes do desenho na trilha "Mais › tela" (o catálogo guarda os antigos).
    rotulos: {
      "/app/ai/knowledge/sources": "Conhecimento",
      "/app/ai/proposals": "Sugestões da IA",
      "/app/ai/credentials": "Chaves e modelos",
      "/app/ai/providers": "Chaves e modelos",
    },
    dentro: {
      "/app/ai/knowledge/revisao": "/app/ai/knowledge/sources",
      "/app/ai/memory": "/app/ai/knowledge/sources",
      "/app/ai/inbox": "/app/ai/cases",
      "/app/ai/runs": "/app/ai/acompanhar",
    },
    maximoDeAbas: 5,
    prefixos: ["/app/ai"],
    hub: { href: "/app/ai", label: "Mais" },
  },
  {
    id: "agenda",
    label: "Agenda",
    hrefs: ["/app/agenda", "/app/settings/tenant/agenda", "/app/agenda/avisos"],
    // Base E (Etapa 7): os nomes das abas como no desenho.
    rotulos: { "/app/settings/tenant/agenda": "Tipos de horário", "/app/agenda/avisos": "Avisos" },
  },
  {
    id: "resultados",
    label: "Resultados",
    // Base E (Etapa 8): cinco abas e o "Mais". Resultado por campanha e Google
    // moram em Anúncios, honorários em Faturamento e o histórico em Atividades.
    hrefs: [
      "/app/painel",
      "/app/metrics",
      "/app/ads/meta",
      "/app/faturamento",
      "/app/ai/evolution",
      "/app/activities",
      "/app/ads/campanhas",
      "/app/honorarios",
      "/app/audit",
      "/app/ads/google",
    ],
    rotulos: { "/app/painel": "Painel", "/app/metrics": "Desempenho", "/app/ads/meta": "Anúncios" },
    dentro: {
      "/app/ads/campanhas": "/app/ads/meta",
      "/app/ads/google": "/app/ads/meta",
      "/app/honorarios": "/app/faturamento",
      "/app/audit": "/app/activities",
    },
    maximoDeAbas: 5,
    prefixos: ["/app/analise"],
    hub: { href: "/app/analise", label: "Mais" },
  },
  // Ajustes recolhe o grupo Organização inteiro e qualquer destino sem casa.
  // As abas dele não são telas: são as seções do índice (`abasDosAjustes`).
  {
    id: "ajustes",
    label: "Ajustes",
    hrefs: [],
    prefixos: ["/app/settings", "/app/team", "/app/lgpd", "/app/extensions", "/app/integracao-dados", "/app/agencia"],
    hub: { href: "/app/settings", label: "Todos os ajustes" },
    semAbas: true,
    // Os nomes curtos do desenho (revisão visual de 18/11/2026): o do catálogo
    // aparecia na casca e discordava da tela ("API Tokens", "Trunk SIP").
    rotulos: {
      "/app/settings/api-tokens": "API",
      "/app/settings/assistente-externo": "Assistente externo",
      "/app/settings/atendimento": "Distribuição",
      "/app/settings/voip-trunk": "Ligações",
      "/app/settings/recuperacao": "Recuperação",
    },
  },
] as const;

export const GRUPOS_NO_TRILHO: readonly IdDoGrupoNovo[] = [
  "inicio",
  "conversas",
  "clientes",
  "divulgar",
  "ia",
  "agenda",
  "resultados",
];

/**
 * As quatro áreas da barra do celular, na ordem da base E: Início e Conversas,
 * o "+" no meio, Agenda e Clientes. A última posição é "Mais", com o menu inteiro.
 */
export const GRUPOS_NA_BARRA_DO_CELULAR: readonly IdDoGrupoNovo[] = ["inicio", "conversas", "agenda", "clientes"];

export interface GrupoNovo {
  id: IdDoGrupoNovo;
  label: string;
  /** Para onde o trilho leva: o primeiro destino visível do grupo, ou o hub. */
  href: string;
  itens: NavDestination[];
  hub?: { href: string; label: string };
  prefixos: readonly string[];
  semAbas: boolean;
  /** Ver `DefinicaoDoGrupoNovo.dentro`. */
  dentro: Readonly<Record<string, string>>;
  maximoDeAbas: number;
}

/**
 * Telas que só existem na interface nova e não estão no catálogo do menu de
 * hoje. Os dados de cada uma passam pela RLS. `soQuemVe`: a tela só entra no
 * menu de quem já vê aquele destino do catálogo (a mesma régua de papel).
 */
export const TELAS_DA_INTERFACE_NOVA: readonly (NavDestination & { soQuemVe?: string })[] = [
  {
    href: "/app/inicio",
    label: "Hoje",
    description: "O que precisa de você hoje.",
    icon: House,
    group: "atendimento",
  },
  {
    href: "/app/ai/acompanhar",
    label: "Acompanhar",
    description: "O que a IA respondeu, onde passou para uma pessoa e quanto gastou.",
    icon: ChartLineUp,
    group: "ia",
    soQuemVe: "/app/ai/usage",
  },
];

/** Monta o menu a partir dos destinos que este usuário já pode ver. */
export function montarMenuNovo(visiveis: readonly NavDestination[]): GrupoNovo[] {
  const hrefsVisiveis = new Set(visiveis.map((d) => d.href));
  const telasNovas = TELAS_DA_INTERFACE_NOVA.filter((d) => !d.soQuemVe || hrefsVisiveis.has(d.soQuemVe));
  const porHref = new Map([...telasNovas, ...visiveis].map((d) => [d.href, d]));
  const usados = new Set<string>();
  const grupos: GrupoNovo[] = [];
  for (const g of GRUPOS_NOVOS) {
    const itens = g.hrefs
      .map((h) => porHref.get(h))
      .filter((d): d is NavDestination => d !== undefined)
      .map((d) => (g.rotulos?.[d.href] ? { ...d, label: g.rotulos[d.href]! } : d));
    for (const d of itens) usados.add(d.href);
    grupos.push({ id: g.id, label: g.label, href: "", itens, hub: g.hub, prefixos: g.prefixos ?? [], semAbas: !!g.semAbas, dentro: g.dentro ?? {}, maximoDeAbas: g.maximoDeAbas ?? MAXIMO_DE_ABAS });
  }
  const ajustes = grupos.find((g) => g.id === "ajustes")!;
  const rotulosDosAjustes = GRUPOS_NOVOS.find((g) => g.id === "ajustes")?.rotulos ?? {};
  for (const d of visiveis) {
    if (usados.has(d.href)) continue;
    ajustes.itens.push(rotulosDosAjustes[d.href] ? { ...d, label: rotulosDosAjustes[d.href]! } : d);
  }
  return grupos
    .map((g) => ({ ...g, href: g.itens[0]?.href ?? g.hub?.href ?? "" }))
    .filter((g) => g.itens.length > 0);
}

function casa(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** O grupo da página aberta: o destino mais específico vence, depois os prefixos. */
export function grupoDaPagina(pathname: string, menu: readonly GrupoNovo[]): GrupoNovo | null {
  // Tela que mora dentro de outra vem primeiro: o endereço dela pode ter o
  // prefixo de outro grupo (o canal oficial tem endereço de Ajustes). Só vale
  // para quem alcança a tela que a contém.
  for (const g of menu) {
    for (const [endereco, aba] of Object.entries(g.dentro)) {
      if (casa(pathname, endereco) && g.itens.some((d) => d.href === aba)) return g;
    }
  }
  let melhor: { g: GrupoNovo; n: number } | null = null;
  for (const g of menu) {
    for (const d of g.itens) if (casa(pathname, d.href) && (!melhor || d.href.length > melhor.n)) melhor = { g, n: d.href.length };
  }
  if (melhor) return melhor.g;
  for (const g of menu) {
    if (g.hub && casa(pathname, g.hub.href)) return g;
    if (g.prefixos.some((p) => casa(pathname, p))) return g;
  }
  return null;
}

/** A aba ativa dentro do grupo: o destino mais específico que casa com a página. */
export function abaDaPagina(pathname: string, grupo: GrupoNovo | null): string | null {
  if (!grupo) return null;
  for (const [endereco, aba] of Object.entries(grupo.dentro)) {
    if (casa(pathname, endereco) && grupo.itens.some((d) => d.href === aba)) return aba;
  }
  let melhor: string | null = null;
  for (const d of grupo.itens) if (casa(pathname, d.href) && (!melhor || d.href.length > melhor.length)) melhor = d.href;
  if (melhor) return melhor;
  // O quadro e a ficha do negócio moram em outro endereço, mas são a aba Funis.
  for (const [href, apelidos] of Object.entries(APELIDOS_DA_ABA)) {
    if (grupo.itens.some((d) => d.href === href) && apelidos.some((p) => casa(pathname, p))) return href;
  }
  return null;
}

/** Endereços que acendem uma aba sem começar com o href dela. */
export const APELIDOS_DA_ABA: Readonly<Record<string, readonly string[]>> = {
  "/app/kanban": ["/app/pipelines", "/app/leads"],
};

/**
 * As abas que o grupo mostra: as primeiras `MAXIMO_DE_ABAS`. Em Ajustes, só a
 * tela aberta (o índice é o hub).
 *
 * A tela aberta que ficou de fora NÃO ganha aba temporária: ela mora em "Mais",
 * e quem acende é o "Mais", com a trilha "Mais › tela" (`telaNoMais`). Era assim
 * no desenho aprovado; a aba temporária empurrava o trilho e às vezes mostrava o
 * nome antigo da tela (revisão visual de 18/11/2026).
 */
export function abasVisiveis(grupo: GrupoNovo, aba: string | null): NavDestination[] {
  if (grupo.semAbas) return grupo.itens.filter((d) => d.href === aba);
  // Quem mora dentro de outra tela não ganha aba.
  const comAba = grupo.itens.filter((d) => !(d.href in grupo.dentro));
  // Sem "Mais" para onde ir, a tela aberta continua aparecendo como aba.
  const primeiras = comAba.slice(0, grupo.maximoDeAbas);
  const aberta = aba ? comAba.find((d) => d.href === aba) : undefined;
  if (!grupo.hub && aberta && !primeiras.includes(aberta)) return [...primeiras, aberta];
  return primeiras;
}

/**
 * A tela aberta quando ela mora em "Mais" (ficou fora das abas visíveis), para a
 * casca acender o "Mais" e escrever a trilha. `null` quando a tela tem aba.
 */
export function telaNoMais(grupo: GrupoNovo, aba: string | null): NavDestination | null {
  if (!grupo.hub || grupo.semAbas || !aba) return null;
  if (abasVisiveis(grupo, aba).some((d) => d.href === aba)) return null;
  return grupo.itens.find((d) => d.href === aba) ?? null;
}

/**
 * AS SEÇÕES DE AJUSTES (revisão visual de 18/11/2026).
 *
 * O desenho aprovado põe no cabeçalho de Ajustes as seções do índice (Todos,
 * Conta, Empresa, Canais, Equipe e Avançado) e, abaixo do título, a trilha
 * "Conta › Perfil". Antes a casca mostrava "<tela> | Todos os ajustes" e cada
 * tela empilhava embaixo a fileira das irmãs: dois seletores, até quatro em
 * Equipe. Agora a seção leva ao índice só com as telas dela, e a trilha diz
 * onde a pessoa está.
 *
 * A seção de cada tela é a do índice (`GRUPO_DO_AJUSTE`); Cobrança mora em
 * Empresa, como no desenho, e tela que o índice não nomeia vai para Avançado.
 */
export type IdDaSecaoDeAjustes = "todos" | "conta" | "empresa" | "canais" | "equipe" | "avancado";

export const SECOES_DOS_AJUSTES: readonly { id: IdDaSecaoDeAjustes; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "conta", label: "Conta" },
  { id: "empresa", label: "Empresa" },
  { id: "canais", label: "Canais" },
  { id: "equipe", label: "Equipe" },
  { id: "avancado", label: "Avançado" },
];

/** A configuração guiada é o caminho por todos os ajustes, não uma seção. */
const TELA_DA_GUIADA = "/app/settings/configuracao-guiada";

/** A seção de uma tela de Ajustes. */
export function secaoDoAjuste(href: string): IdDaSecaoDeAjustes {
  if (href === TELA_DA_GUIADA) return "todos";
  const grupo = GRUPO_DO_AJUSTE[href];
  if (!grupo) return "avancado";
  return grupo === "cobranca" ? "empresa" : grupo;
}

/** O endereço da seção: o índice, filtrado pela seção. "Todos" é o índice inteiro. */
export function hrefDaSecao(id: IdDaSecaoDeAjustes): string {
  return id === "todos" ? "/app/settings" : `/app/settings?secao=${id}`;
}

/** A seção pedida no endereço do índice; valor desconhecido vale "Todos". */
export function secaoDoEndereco(valor: string | null | undefined): IdDaSecaoDeAjustes {
  return SECOES_DOS_AJUSTES.find((s) => s.id === valor)?.id ?? "todos";
}

export interface AbasDosAjustes {
  abas: { href: string; label: string; ativa: boolean }[];
  /** "Conta › Perfil": a seção e a tela aberta. Ausente no índice. */
  trilha?: { de: string; href: string; tela: string };
}

/**
 * As abas do cabeçalho de Ajustes e a trilha. Só aparece a seção em que esta
 * pessoa tem pelo menos uma tela; "Todos" sempre. No índice acende a seção do
 * endereço; numa tela, a seção dela.
 */
export function abasDosAjustes(grupo: GrupoNovo, pathname: string, secaoNaBusca: string | null | undefined): AbasDosAjustes {
  const noIndice = !!grupo.hub && pathname === grupo.hub.href;
  const aba = noIndice ? null : abaDaPagina(pathname, grupo);
  const tela = aba ? grupo.itens.find((d) => d.href === aba) : undefined;
  const comTela = new Set(grupo.itens.map((d) => secaoDoAjuste(d.href)));
  const aberta: IdDaSecaoDeAjustes | null = noIndice ? secaoDoEndereco(secaoNaBusca) : tela ? secaoDoAjuste(tela.href) : null;
  const abas = SECOES_DOS_AJUSTES.filter((s) => s.id === "todos" || comTela.has(s.id) || s.id === aberta).map((s) => ({
    href: hrefDaSecao(s.id),
    label: s.label,
    ativa: s.id === aberta,
  }));
  if (!tela || !aberta) return { abas };
  // A configuração guiada escreve a própria volta, "‹ Todos os ajustes", acima
  // das colunas (revisão visual de 18/11/2026, lote 3).
  if (tela.href === TELA_DA_GUIADA) return { abas };
  const secao = SECOES_DOS_AJUSTES.find((s) => s.id === aberta)!;
  // "Equipe › Equipe" não diz nada: a seção já é o nome da tela.
  if (secao.label === tela.label) return { abas };
  return {
    abas,
    trilha: { de: aberta === "todos" ? (grupo.hub?.label ?? secao.label) : secao.label, href: hrefDaSecao(aberta), tela: tela.label },
  };
}
