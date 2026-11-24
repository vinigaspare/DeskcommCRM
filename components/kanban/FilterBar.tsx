"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useT } from "@/hooks/i18n/useT";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PontoDaEtiqueta } from "@/components/tags/PontoDaEtiqueta";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useAssignableAgents } from "@/hooks/kanban/useAssignableAgents";
import type { Lead, OwnerKind } from "@/lib/types/leads";
import { marcadoresDoCard } from "@/lib/kanban/marcadores-do-card";
import type { OpcoesDoQuadro } from "@/lib/kanban/quadro-por-etapa";
import { OwnerBadge } from "./OwnerBadge";
import {
  agentOwnerFilter,
  filtersFromParams,
  filtersToParams,
  marcadoresDoFiltro,
  parseAgentOwnerFilter,
  type LeadFilters,
} from "@/lib/kanban/filters";
import { categoriaDoMotivo } from "@/lib/leads/motivos-de-perda-do-funil";
import { rotuloDoMotivoDePerda } from "@/lib/schemas/leads";
import {
  CaretDown,
  ChartLineUp,
  MagnifyingGlass,
  SlidersHorizontal,
  Warning,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { VisoesSalvas } from "@/components/visoes/VisoesSalvas";

/**
 * O resumo do que a tela mostra ("133 negócios · R$ 148.300"), que a página
 * calcula da MESMA lista filtrada que o quadro desenha. Na faixa ele é o último
 * da fila: o primeiro a ir para o painel "Filtros" quando não cabe.
 */
export interface ResumoDaFaixa {
  rotulo: string;
  /** Há negócio parado: o resumo leva o triângulo de atenção. */
  atencao: boolean;
  /** O resumo do funil por extenso (`ResumoDoFunil`). */
  detalhe: ReactNode;
}

interface FilterBarProps {
  filters: LeadFilters;
  onChange: (next: LeadFilters) => void;
  leads: Lead[];
  /**
   * O que o funil INTEIRO tem para oferecer (etiquetas das três caixas e motivos
   * de perda), contado no banco sem os filtros. O quadro pagina por coluna e
   * chega já filtrado: tirar as opções de `leads` mostraria só as da página — e,
   * com uma etiqueta escolhida, só ela. Sem `opcoes`, as opções saem de `leads`.
   */
  opcoes?: OpcoesDoQuadro | null;
  /**
   * O `settings` do funil do quadro (issue #1537) — é dele que sai a categoria
   * de cada motivo, que não é coluna do lead nem está no card. Sem isto o filtro
   * de categoria não teria o que oferecer.
   */
  settings?: Record<string, unknown>;
  resumo?: ResumoDaFaixa | null;
}

/**
 * Base E: cada filtro é uma pílula curta, branca e sem contorno, com a seta
 * junto do texto, na altura do controle segmentado ao lado (36px no
 * computador, 44px onde o dedo aciona). Entra por cima da variante `outline`.
 */
const CHIP = "h-11 gap-1.5 border-transparent px-3.5 text-sm shadow-xs lg:h-9";
/** No painel "Filtros": uma linha por filtro, na largura do painel. */
const LINHA = "h-11 w-full justify-between gap-2 px-3.5 text-sm lg:h-10";
/** O `gap-2` da faixa, em px: entra na conta de quantos cabem. */
const VAO = 8;

/**
 * A ordem da faixa é a ordem de prioridade. Quem não cabe na linha sai pelo
 * FIM e vai para o painel "Filtros", na mesma ordem.
 *
 * "Só atrasados" não disputa a linha (lote 4): o desenho põe "Só parados" na
 * faixa, e o filtro de previsão vencida mora sempre no painel, depois dos
 * filtros que não couberam e antes do resumo.
 */
type IdDoItem =
  | "busca"
  | "dona"
  | "etiqueta"
  | "parados"
  | "status"
  | "motivo"
  | "categoria"
  | "atrasados"
  | "resumo";

const STATUS_OPTIONS: Array<{ value: NonNullable<LeadFilters["status"]>; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "open", label: "Abertos" },
  { value: "won", label: "Ganhos" },
  { value: "lost", label: "Perdidos" },
];

/** Quantos filtros estão ligados: é o número do botão "Filtros". */
function filtrosLigados(f: LeadFilters): number {
  return [
    f.search,
    f.owner && f.owner !== "any",
    marcadoresDoFiltro(f.tag).length > 0,
    f.stalledOnly,
    f.overdueOnly,
    f.lostReason,
    f.lostCategory,
    f.status && f.status !== "all",
  ].filter(Boolean).length;
}

/**
 * OS FILTROS DO QUADRO, NUMA LINHA SÓ (revisão visual de 18/11/2026, lote 3).
 *
 * O desenho aprovado tem uma faixa só: visões, busca, "Dona", "Etiqueta", "Só
 * parados" e "Visões". A faixa do código quebrava em três linhas no computador.
 * "Só parados" usa a régua do Início (`estaParado`); "Só atrasados" (previsão
 * de fechamento vencida) fica sempre no painel.
 * Agora os filtros entram na linha enquanto couberem, na ordem de prioridade
 * (`IdDoItem`); o que não cabe sai pelo fim e mora no painel "Filtros", que
 * abre no botão ao lado. Nenhum filtro some: ou está na linha, ou no painel.
 *
 * Como sabe o que cabe: os itens são medidos onde estão (`offsetWidth`) e
 * somados contra a largura do grupo. O que fica de fora continua montado na
 * linha, mas invisível e fora do fluxo (`invisible absolute`, `aria-hidden`):
 * é assim que a largura dele segue medível quando a janela cresce de novo. Antes
 * da primeira medida (a página vinda do servidor), a linha mostra todos e o grupo
 * corta o excesso sem quebrar linha: nada empurra o quadro para baixo.
 *
 * Este componente desenha `contents`: o grupo, o botão "Filtros" e "Visões"
 * são filhos diretos da faixa da página, ao lado do seletor de funil e das
 * visões do quadro.
 */
export function FilterBar({ filters, onChange, leads, opcoes, settings, resumo }: FilterBarProps) {
  const t = useT();
  const user = useUser();
  const { data: members } = useAssignableMembers(true);
  const { data: agents } = useAssignableAgents(true);
  const [searchInput, setSearchInput] = useState(filters.search ?? "");
  // Nautilus: a busca que chega por uma visão salva já foi aplicada junto com os
  // outros filtros. Sem esta marca, o atraso abaixo regravava a busca sobre os
  // filtros de ANTES (a URL nova ainda não tinha chegado) e apagava o resto da
  // visão: medido no funil, a visão "abertos + Clínica" voltava só com "Clínica".
  const buscaDaVisao = useRef<string | null>(null);

  // Debounce search 250ms
  useEffect(() => {
    const t = setTimeout(() => {
      if (buscaDaVisao.current !== null && buscaDaVisao.current === searchInput) {
        buscaDaVisao.current = null;
        return;
      }
      if ((filters.search ?? "") !== searchInput) {
        onChange({ ...filters, search: searchInput });
      }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  /**
   * Quem OFERECE lê a MESMA regra de quem FILTRA (`applyFilters`) — ver
   * lib/kanban/marcadores-do-card.ts. Antes eram só `l.tags`, a caixa do
   * negócio: o marcador escrito no CONTATO não aparecia aqui nem casava lá.
   *
   * Com o quadro por coluna, quem oferece é o banco (`opcoes`: as três caixas,
   * sobre o funil inteiro e sem os filtros). Sem `opcoes`, a varredura é a dos
   * negócios recebidos, como sempre foi.
   */
  const tagOptions = useMemo(() => {
    if (opcoes) return opcoes.etiquetas;
    const set = new Set<string>();
    for (const l of leads) for (const t of marcadoresDoCard(l)) set.add(t);
    return Array.from(set).sort();
  }, [leads, opcoes]);

  const filteredAgentId = parseAgentOwnerFilter(filters.owner);

  /**
   * Responsáveis atribuíveis numa lista única — humanos e agentes ordenados
   * juntos. O dono de um lead é UM campo; quem pode ser dono aparece numa lista
   * só. A distinção é geométrica (avatar), nunca posicional.
   */
  const assignees = useMemo(() => {
    type Row = {
      key: string;
      owner: string;
      name: string;
      kind: OwnerKind;
      version: number | null;
    };
    const rows: Row[] = [
      ...(members ?? [])
        .filter((m) => m.user_id !== user.id)
        .map((m) => ({
          key: `u:${m.user_id}`,
          owner: m.user_id,
          name: m.full_name ?? t("Sem nome"),
          kind: "user" as OwnerKind,
          version: null,
        })),
      ...(agents ?? []).map((a) => ({
        key: `a:${a.agent_id}`,
        owner: agentOwnerFilter(a.agent_id),
        name: a.name,
        kind: "ai" as OwnerKind,
        version: a.version_number,
      })),
    ];
    return rows.sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
  }, [members, agents, user.id, t]);
  // "Dona", como no desenho aprovado (era "Responsável"). O dono de um negócio
  // é um campo só, humano ou agente; o nome do filtro é que mudou.
  const ownerLabel =
    filters.owner === "unassigned"
      ? t("Sem dona")
      : !filters.owner || filters.owner === "any"
        ? t("todas")
        : filteredAgentId
          ? (agents?.find((a) => a.agent_id === filteredAgentId)?.name ?? t("Agente"))
          : filters.owner === user.id
            ? t("Eu")
            : (members?.find((m) => m.user_id === filters.owner)?.full_name ?? t("Dona"));

  const statusLabel = t(
    STATUS_OPTIONS.find((o) => o.value === (filters.status ?? "all"))?.label ?? "Todos",
  );

  // ⚠️ O RÓTULO DO GATILHO RESUME, E NÃO CORTA O FILTRO (#1274). O nome da
  // primeira etiqueta e o resto viram contagem: o que importa na tela é que há
  // filtro com DUAS etiquetas, e não qual é a segunda — ela está no menu, com a
  // caixa marcada. Uma etiqueta só mostra o nome dela, como sempre. Sem
  // etiqueta escolhida o gatilho diz só "Etiqueta", como o desenho.
  const marcadoresEscolhidos = marcadoresDoFiltro(filters.tag);
  const tagLabel =
    marcadoresEscolhidos.length === 0
      ? t("Etiqueta")
      : marcadoresEscolhidos.length === 1
        ? `${t("Etiqueta")}: ${marcadoresEscolhidos[0]}`
        : `${t("Etiqueta")}: ${marcadoresEscolhidos[0]} +${marcadoresEscolhidos.length - 1}`;
  const alternaEtiqueta = (tag: string) => {
    const escolhida = marcadoresEscolhidos.includes(tag);
    const proximas = escolhida
      ? marcadoresEscolhidos.filter((m) => m !== tag)
      : [...marcadoresEscolhidos, tag];
    onChange({
      ...filters,
      tag: proximas.length === 0 ? undefined : proximas,
      // O modo só faz sentido com DUAS: `?tag=vip&modo=ou` é um link que não
      // significa nada, e a chave de cache/url mudaria à toa.
      tagMode: proximas.length > 1 ? filters.tagMode : undefined,
    });
  };

  /**
   * Motivo e categoria da perda (issue #1537). As opções vêm do que ESTÁ no
   * quadro, não do cadastro: um motivo que nenhum card tem nunca acharia nada.
   * A categoria resolve pela MESMA régua de quem filtra (`applyFilters` →
   * `categoriaDoMotivo`), porque filtrar por uma regra e mostrar por outra é o
   * defeito que o filtro de marcador já teve.
   */
  const motivosPerdidos = useMemo(() => {
    if (opcoes) return opcoes.motivos;
    const set = new Set<string>();
    for (const l of leads) if (l.status === "lost" && l.lost_reason) set.add(l.lost_reason);
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [leads, opcoes]);
  const categoriasPerdidas = useMemo(() => {
    const set = new Set<string>();
    for (const motivo of motivosPerdidos) {
      const categoria = categoriaDoMotivo(motivo, settings);
      if (categoria) set.add(categoria);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [motivosPerdidos, settings]);
  /** Só com a aba em Perdidos: fora dela os dois filtros esconderiam tudo. */
  const mostraPerda = (filters.status ?? "all") === "lost" && motivosPerdidos.length > 0;
  // Canônico vira o rótulo traduzido; motivo próprio do funil é dado e sai como está.
  const rotuloDoMotivo = (motivo: string) => {
    const rotulo = rotuloDoMotivoDePerda(motivo);
    return rotulo === motivo ? motivo : t(rotulo);
  };
  const motivoLabel = filters.lostReason ? rotuloDoMotivo(filters.lostReason) : t("Todos");
  const categoriaLabel = filters.lostCategory ?? t("Todas");

  const quantosLigados = filtrosLigados(filters);

  // ─── O que cabe na linha ────────────────────────────────────────────────
  const itens: IdDoItem[] = [
    "busca",
    "dona",
    "etiqueta",
    "parados",
    "status",
    ...(mostraPerda ? (["motivo"] as const) : []),
    ...(mostraPerda && categoriasPerdidas.length > 0 ? (["categoria"] as const) : []),
    ...(resumo ? (["resumo"] as const) : []),
  ];
  const grupoRef = useRef<HTMLDivElement | null>(null);
  const medidas = useRef(new Map<IdDoItem, HTMLDivElement>());
  // `null` até a primeira medida: aí todos ficam na linha e o grupo corta.
  const [quantosCabem, setQuantosCabem] = useState<number | null>(null);
  const [painelAberto, setPainelAberto] = useState(false);
  const chaveDosItens = itens.join("|");
  const medir = useCallback(() => {
    const grupo = grupoRef.current;
    // Com o painel aberto a linha não se rearruma: um filtro que pulasse do
    // painel para a linha no meio da escolha fecharia o menu dele.
    if (!grupo || painelAberto) return;
    // O `p-1` do grupo (a folga do anel de foco) não é lugar de filtro.
    const livre = grupo.clientWidth - 8;
    let usado = 0;
    let cabem = 0;
    for (const id of chaveDosItens.split("|") as IdDoItem[]) {
      const el = medidas.current.get(id);
      if (!el) break;
      const proximo = usado + (cabem > 0 ? VAO : 0) + el.offsetWidth;
      if (proximo > livre) break;
      usado = proximo;
      cabem += 1;
    }
    setQuantosCabem(cabem);
  }, [chaveDosItens, painelAberto]);
  // Toda renderização pode mudar a largura de um rótulo ("Dona: todas" vira
  // "Dona: Ana Beatriz"), então a medida é refeita depois de cada uma. O
  // `setState` com o mesmo número não renderiza de novo.
  useLayoutEffect(medir);
  useEffect(() => {
    const grupo = grupoRef.current;
    if (!grupo || typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(() => medir());
    observador.observe(grupo);
    return () => observador.disconnect();
  }, [medir]);
  const naLinha = quantosCabem ?? itens.length;
  // O painel: os filtros que não couberam, "Só atrasados" (que mora sempre
  // aqui) e, por último, o resumo, quando ele também não coube.
  const sobraram = itens.slice(naLinha);
  const noPainel: IdDoItem[] = [
    ...sobraram.filter((id) => id !== "resumo"),
    "atrasados",
    ...sobraram.filter((id) => id === "resumo"),
  ];

  // ─── Cada filtro, na linha ou no painel ────────────────────────────────
  // O gatilho de cada menu de filtro: o rótulo com a seta junto (na linha) ou
  // na ponta (no painel).
  const gatilho = (
    painel: boolean,
    rotulo: ReactNode,
    opcoes?: { antes?: ReactNode; disabled?: boolean },
  ) => (
    <DropdownMenuTrigger asChild>
      <Button
        variant="outline"
        size="sm"
        className={painel ? LINHA : CHIP}
        disabled={opcoes?.disabled}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {opcoes?.antes}
          <span className="max-w-48 truncate">{rotulo}</span>
        </span>
        <CaretDown size={14} weight="bold" aria-hidden className="text-muted-foreground" />
      </Button>
    </DropdownMenuTrigger>
  );

  const desenhar = (id: IdDoItem, painel: boolean): ReactNode => {
    switch (id) {
      case "busca":
        return (
          <div className={cn("relative", painel ? "w-full" : "w-44")}>
            <MagnifyingGlass
              size={16}
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              // O desenho aprovado diz "Buscar negócio"; a busca é pelo título dele.
              placeholder={t("Buscar negócio")}
              aria-label={t("Buscar negócio pelo título")}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className={cn(
                "h-11 w-full rounded-full pl-10 lg:h-9",
                painel ? "lg:h-10" : "border-transparent bg-surface shadow-xs lg:h-9",
              )}
            />
          </div>
        );
      case "dona":
        return (
          <DropdownMenu>
            {gatilho(painel, `${t("Dona")}: ${ownerLabel}`)}
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>{t("Dona")}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onChange({ ...filters, owner: "any" })}>
                {t("Todas")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onChange({ ...filters, owner: "unassigned" })}>
                {t("Sem dona")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onChange({ ...filters, owner: user.id })}>
                {t("Eu")}
              </DropdownMenuItem>
              {/*
                Humanos e agentes numa lista SÓ, ordenados juntos por nome. Não existe
                separador entre eles: separador agrupa, e agrupar comunica "as pessoas,
                e depois também os bots" — segregação por posição, que é a mesma ideia
                do badge "AI" colorido que o contrato de UI proíbe. Quem distingue é o
                avatar (disco preenchido = humano, círculo vazado com anel = agente),
                reusando o OwnerBadge do card para os dois não divergirem.
                O separador ACIMA (linha do "Eu") fica: ele divide as opções meta
                (Todas / Sem dona / Eu) das pessoas, e ali agrupar está certo.
              */}
              {assignees.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  {assignees.map((a) => (
                    <DropdownMenuItem
                      key={a.key}
                      onClick={() => onChange({ ...filters, owner: a.owner })}
                    >
                      <OwnerBadge ownerKind={a.kind} ownerName={a.name} agentVersion={a.version} />
                    </DropdownMenuItem>
                  ))}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      case "etiqueta":
        return (
          <DropdownMenu>
            {gatilho(painel, tagLabel, {
              disabled: tagOptions.length === 0,
              antes: marcadoresEscolhidos[0] ? (
                <PontoDaEtiqueta tag={marcadoresEscolhidos[0]} />
              ) : null,
            })}
            <DropdownMenuContent align="start">
              <DropdownMenuItem
                onClick={() => onChange({ ...filters, tag: undefined, tagMode: undefined })}
              >
                {t("Todas")}
              </DropdownMenuItem>
              {/* O E/OU só aparece com DUAS etiquetas. Com uma só o parâmetro não
                  muda o resultado — e um controle que não muda nada é pior do que
                  nenhum. */}
              {marcadoresEscolhidos.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioGroup
                    value={filters.tagMode === "ou" ? "ou" : "e"}
                    onValueChange={(modo) =>
                      onChange({ ...filters, tagMode: modo === "ou" ? "ou" : undefined })
                    }
                  >
                    <DropdownMenuRadioItem value="e">{t("Todas (E)")}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="ou">
                      {t("Qualquer uma (OU)")}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </>
              )}
              <DropdownMenuSeparator />
              {/* Checkbox, e não item comum: `DropdownMenuCheckboxItem` marca e NÃO
                  fecha o menu, que é o que permite escolher a segunda etiqueta sem
                  reabrir o menu. O `onSelect` com `preventDefault` trava esse
                  comportamento, porque o item de checkbox fecha por padrão. */}
              {tagOptions.map((tag) => (
                <DropdownMenuCheckboxItem
                  key={tag}
                  checked={marcadoresEscolhidos.includes(tag)}
                  onCheckedChange={() => alternaEtiqueta(tag)}
                  onSelect={(e) => e.preventDefault()}
                >
                  <PontoDaEtiqueta tag={tag} className="mr-2" />
                  {tag}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      case "parados":
        // Liga e desliga, como pílula: o desenho não tem caixa de seleção aqui.
        // Parado é a régua do Início e da ficha (`estaParado`, `DIAS_PARA_PARADO`).
        return (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={!!filters.stalledOnly}
            onClick={() => onChange({ ...filters, stalledOnly: !filters.stalledOnly })}
            className={cn(
              painel ? cn(LINHA, "justify-start") : CHIP,
              filters.stalledOnly && "bg-accent-soft text-accent-700 hover:bg-accent-soft",
            )}
            data-testid="filtro-parados"
          >
            {t("Só parados")}
          </Button>
        );
      case "atrasados":
        // O filtro de sempre (aberto com previsão de fechamento vencida), só no
        // painel desde o lote 4. O rótulo encurtou de "Apenas atrasados" no lote 3.
        return (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={!!filters.overdueOnly}
            onClick={() => onChange({ ...filters, overdueOnly: !filters.overdueOnly })}
            className={cn(
              painel ? cn(LINHA, "justify-start") : CHIP,
              filters.overdueOnly && "bg-accent-soft text-accent-700 hover:bg-accent-soft",
            )}
          >
            {t("Só atrasados")}
          </Button>
        );
      case "status":
        return (
          <DropdownMenu>
            {gatilho(painel, `${t("Status")}: ${statusLabel}`)}
            <DropdownMenuContent align="start">
              {STATUS_OPTIONS.map((o) => (
                <DropdownMenuItem
                  key={o.value}
                  onClick={() => onChange({ ...filters, status: o.value })}
                >
                  {t(o.label)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      case "motivo":
        return (
          <DropdownMenu>
            {gatilho(painel, `${t("Motivo")}: ${motivoLabel}`)}
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => onChange({ ...filters, lostReason: undefined })}>
                {t("Todos")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {motivosPerdidos.map((motivo) => (
                <DropdownMenuItem
                  key={motivo}
                  onClick={() => onChange({ ...filters, lostReason: motivo })}
                >
                  {rotuloDoMotivo(motivo)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      case "categoria":
        return (
          <DropdownMenu>
            {gatilho(painel, `${t("Categoria")}: ${categoriaLabel}`)}
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => onChange({ ...filters, lostCategory: undefined })}>
                {t("Todas")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {categoriasPerdidas.map((categoria) => (
                <DropdownMenuItem
                  key={categoria}
                  onClick={() => onChange({ ...filters, lostCategory: categoria })}
                >
                  {categoria}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      case "resumo": {
        if (!resumo) return null;
        const Icone = resumo.atencao ? Warning : ChartLineUp;
        const icone = (
          <Icone
            aria-hidden
            className={resumo.atencao ? "text-warning-fg" : "text-muted-foreground"}
          />
        );
        // No painel o resumo já vem aberto: rótulo e as frases do funil.
        if (painel) {
          return (
            <div className="space-y-2" data-testid="resumo-no-painel">
              <p className="flex items-center gap-2 text-sm font-medium tabular-nums">
                {icone}
                {resumo.rotulo}
              </p>
              {resumo.detalhe}
            </div>
          );
        }
        // Na linha, abre o resumo do funil (acúmulo na primeira etapa, sem valor,
        // parados), que já foi faixa de largura inteira em cima do quadro.
        return (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn(CHIP, "tabular-nums")}
                data-testid="resumo-da-faixa"
              >
                {icone}
                {resumo.rotulo}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-2">
              {resumo.detalhe}
            </PopoverContent>
          </Popover>
        );
      }
    }
  };

  const visoesSalvas = (
    <VisoesSalvas
      tela="funil"
      filtrosAtuais={() => ({ qs: filtersToParams(filters) })}
      aoAplicar={(f) => {
        const aplicados = filtersFromParams(
          new URLSearchParams(typeof f.qs === "string" ? f.qs : ""),
        );
        buscaDaVisao.current = aplicados.search ?? "";
        setSearchInput(aplicados.search ?? "");
        onChange(aplicados);
      }}
    />
  );

  return (
    <div className="contents">
      {/*
        A linha. `min-w-46` é o que cabe a busca (176px mais a folga): abaixo disso o grupo desce
        para a linha de baixo (tablet) em vez de espremer. No celular ele não
        aparece, e tudo mora no painel. `p-1 -m-1` é folga para o anel de foco
        e a sombra das pílulas, que o `overflow-hidden` cortaria.
      */}
      <div
        ref={grupoRef}
        className="relative -m-1 flex min-w-46 flex-1 items-center gap-2 overflow-hidden p-1 max-sm:hidden"
        data-testid="filtros-do-quadro"
      >
        {itens.map((id, i) => {
          const fora = i >= naLinha;
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) medidas.current.set(id, el);
                else medidas.current.delete(id);
              }}
              aria-hidden={fora || undefined}
              className={cn(
                "shrink-0",
                fora && "pointer-events-none invisible absolute top-0 left-0",
              )}
            >
              {desenhar(id, false)}
            </div>
          );
        })}
      </div>

      {/* O botão existe sempre: "Só atrasados" mora no painel. */}
      <Popover open={painelAberto} onOpenChange={setPainelAberto}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(CHIP, "relative shrink-0 max-sm:w-11 max-sm:px-0")}
            aria-label={quantosLigados > 0 ? `${t("Filtros")} (${quantosLigados})` : t("Filtros")}
            data-testid="abrir-filtros"
          >
            <SlidersHorizontal aria-hidden />
            <span className="max-sm:sr-only">{t("Filtros")}</span>
            {quantosLigados > 0 ? (
              <span className="text-accent-700 tabular-nums max-sm:absolute max-sm:top-1 max-sm:right-1.5 max-sm:text-xs">
                {quantosLigados}
              </span>
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-[min(20rem,calc(100vw-2rem))] space-y-2 p-3"
          aria-label={t("Filtros")}
          data-testid="painel-de-filtros"
        >
          {noPainel.map((id) => (
            <div key={id}>{desenhar(id, true)}</div>
          ))}
          <div className="sm:hidden">{visoesSalvas}</div>
          {quantosLigados > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => {
                setSearchInput("");
                onChange({ status: "all" });
              }}
            >
              {t("Limpar filtros")}
            </Button>
          ) : null}
        </PopoverContent>
      </Popover>

      {/* Nautilus: as visões salvas de quem está logado. Guardam a mesma string
          dos links do funil e voltam pelo mesmo `filtersFromParams`. No
          computador ficam na faixa; no celular moram no painel "Filtros"
          (acima). Revisão de 19/11/2026: no celular o botão descia para uma
          linha de 44px só dele, entre o seletor de funil e as etapas. São duas
          instâncias porque a troca é por largura, e só a visível conta para o
          leitor de tela. */}
      <div className="shrink-0 max-sm:hidden">{visoesSalvas}</div>
    </div>
  );
}
