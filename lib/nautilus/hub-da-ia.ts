/**
 * NAUTILUS: o "Tudo de IA" da interface nova (Etapa 9).
 *
 * De 24 telas para três grupos: montar o agente, acompanhar o que ele faz e,
 * recolhido, o avançado (provedores, credenciais, roteadores, memória e o resto
 * que só quem configura a fundo abre). Recebe as seções que o catálogo já
 * filtrou pelo papel: só reagrupa, nunca mostra o que o papel não vê.
 */
import type { NavDestination } from "@/lib/navigation/registry";

export interface SecaoDoHub {
  section: string;
  items: NavDestination[];
  /** Começa fechada (o "Avançado"). */
  recolhida?: boolean;
}

export const MONTAR_O_AGENTE: readonly string[] = [
  "/app/ai/agents",
  "/app/ai/knowledge/sources",
  "/app/ai/followups",
  "/app/ai/atendimento",
];

export const AVANCADO_DA_IA: readonly string[] = [
  "/app/ai/routers",
  "/app/ai/credentials",
  "/app/ai/providers",
  "/app/ai/memory",
  "/app/ai/skills",
  "/app/ai/runs",
  "/app/ai/usage",
  "/app/ai/evolution",
];

/**
 * O nome que a tela tem na própria trilha ("Mais › tela"). O catálogo guarda o
 * nome antigo ("Propostas"), e o hub mostrava um nome e a trilha outro para o
 * mesmo destino. A fonte é o `rotulos` do grupo IA em `menu-novo.ts`.
 */
export const ROTULOS_NO_HUB_DA_IA: Readonly<Record<string, string>> = {
  "/app/ai/proposals": "Sugestões da IA",
};

function comRotulo(d: NavDestination): NavDestination {
  const rotulo = ROTULOS_NO_HUB_DA_IA[d.href];
  return rotulo ? { ...d, label: rotulo } : d;
}

function naOrdem(itens: NavDestination[], ordem: readonly string[]): NavDestination[] {
  return [...itens].sort((a, b) => ordem.indexOf(a.href) - ordem.indexOf(b.href));
}

export function reagruparHubDaIa(
  secoes: readonly { section: string; items: NavDestination[] }[],
  acompanhar: NavDestination | null,
): SecaoDoHub[] {
  const todos = secoes.flatMap((s) => s.items).map(comRotulo);
  const montar = naOrdem(
    todos.filter((d) => MONTAR_O_AGENTE.includes(d.href)),
    MONTAR_O_AGENTE,
  );
  const avancado = naOrdem(
    todos.filter((d) => AVANCADO_DA_IA.includes(d.href)),
    AVANCADO_DA_IA,
  );
  const resto = todos.filter(
    (d) => !MONTAR_O_AGENTE.includes(d.href) && !AVANCADO_DA_IA.includes(d.href),
  );
  const acompanharItens = acompanhar ? [acompanhar, ...resto] : resto;
  return [
    { section: "Montar o agente", items: montar },
    // "Acompanhar e decidir": a seção não repete o nome da primeira tela dela.
    { section: "Acompanhar e decidir", items: acompanharItens },
    { section: "Avançado", items: avancado, recolhida: true },
  ].filter((s) => s.items.length > 0);
}
