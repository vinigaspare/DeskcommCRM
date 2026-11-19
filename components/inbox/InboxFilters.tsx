"use client";
import { useT } from "@/hooks/i18n/useT";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CaretLeft, CaretRight, Funnel, MagnifyingGlass, X } from "@/lib/ui/icons";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { ChipDeEtiqueta } from "@/components/tags/ChipDeEtiqueta";
import { PontoDaEtiqueta } from "@/components/tags/PontoDaEtiqueta";
import { channelLabel, useChannelSessions } from "@/hooks/channels/useChannelSessions";
import type { SetorDaOrg } from "@/hooks/inbox/useSetoresDaOrg";
import { type ModoDeEtiqueta, marcadoresEscolhidos } from "@/lib/inbox/marcador-da-conversa";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useContactTagVocabulary } from "@/hooks/contacts/useContactTagVocabulary";
import { useConversationTagVocabulary } from "@/hooks/inbox/useConversationTags";
import { useConversationCounts } from "@/hooks/inbox/useConversationCounts";
import { roleAtLeast, type Role, type VisibilityMode } from "@/lib/auth/types";
import { SeletorDeAtendente } from "@/components/inbox/SeletorDeAtendente";

export type InboxTab = "unassigned" | "mine" | "all" | "closed" | "archived" | "ai";

/**
 * As abas na ORDEM DO DESENHO aprovado (lote 4 da revisão visual da base E,
 * decisão do dono que revogou a seção 16.6 do DESIGN.md): Fila, Minhas,
 * Automático e Todas numa linha, e o passado (Fechadas, Arquivadas) fora dela,
 * no painel "Filtros". A ordem anterior (#2498) punha "Automático" primeiro;
 * o desenho põe a fila de quem precisa de gente na frente.
 *
 * Só a ordem e o lugar mudaram: mesmos `value`, mesmos rótulos, mesmas
 * permissões (`visibleInboxTabs` filtra sem reordenar) e mesmas contagens
 * (`countFor` lê por chave, e a chave não acompanha a posição).
 */
const INBOX_TABS: { value: InboxTab; label: string }[] = [
  { value: "unassigned", label: "Fila" },
  { value: "mine", label: "Minhas" },
  // "IA", como no desenho (lote 4, decisão do dono): com "Automático" as quatro
  // abas não cabiam numa linha na coluna da lista. O estado continua se
  // chamando "Automático" no cabeçalho da conversa (`OwnerBadge`), e a aba diz
  // por extenso no `title` que são as conversas que a IA está atendendo.
  { value: "ai", label: "IA" },
  { value: "all", label: "Todas" },
  { value: "closed", label: "Fechadas" },
  // "Arquivadas" fica ao lado de "Fechadas" porque as duas são passado — e
  // separada dela porque são passados diferentes (#923): fechada é atendimento
  // encerrado, arquivada é o que saiu da fila de trabalho sem ser destruído.
  { value: "archived", label: "Arquivadas" },
];

/**
 * As abas do passado: fora da linha, escolhidas em "Mostrar" no painel
 * "Filtros". Continuam abas de verdade (`?filter=closed`, visão salva com
 * `tab: "closed"`): só o lugar onde se escolhe mudou.
 */
const ABAS_DO_PASSADO: readonly InboxTab[] = ["closed", "archived"];

/** A aba mora na linha (Fila, Minhas, Automático, Todas) ou no painel? */
export function abaDaLinha(tab: InboxTab): boolean {
  return !ABAS_DO_PASSADO.includes(tab);
}

/**
 * Visões visíveis por papel + escopo (G4-02, acceptance 1). 'Todas' fica oculta
 * para `agent` quando visibility_mode ≠ 'all'; viewer/manager/admin sempre veem.
 * É apenas cosmético — a RLS (G4-01) é quem garante o escopo mesmo via ?filter=all.
 */
export function visibleInboxTabs(role: Role, mode: VisibilityMode | undefined): InboxTab[] {
  const hideAll = role === "agent" && mode !== "all";
  return INBOX_TABS.filter((t) => !(t.value === "all" && hideAll)).map((t) => t.value);
}

export interface InboxFiltersValue {
  tab: InboxTab;
  search: string;
  onlyUnread: boolean;
  channel_session_id?: string;
  /** O setor escolhido no menu de filas. Sem setores cadastrados o seletor nem aparece. */
  sector_id?: string;
  /**
   * A etiqueta escolhida, ou VÁRIAS (#1274).
   *
   * `string` continua aceito e continua significando a MESMA coisa: é o que o
   * `InboxLayout`, o deep-link e qualquer chamada antiga produzem. Uma etiqueta
   * só nunca tem dois sentidos, porque o caminho singular da régua
   * (`aplicarMarcador`) é o mesmo de antes — byte a byte.
   */
  tag?: string | readonly string[];
  /** E ou OU entre as etiquetas escolhidas (#1274). `e` é o padrão. */
  tagMode?: ModoDeEtiqueta;
  /** A aba "Grupos" (Task 10): manda `is_group=true` na listagem. */
  onlyGroups?: boolean;
  /**
   * Só as conversas deste atendente (id do usuário). Filtro de GERENTE para cima;
   * ausente = todas. A aba Minhas já é "as minhas", então ali ele não vale.
   */
  assigned_to?: string;
}

/**
 * Trocar de aba, por QUALQUER caminho (clique na aba ou setas de "Aba anterior"/
 * "Próxima aba"). Minhas já é "só as minhas": um atendente escolhido antes não
 * vale ali, e seguir com ele deixaria as outras abas contando o atendente com o
 * seletor escondido.
 */
export function comAba(value: InboxFiltersValue, tab: InboxTab): InboxFiltersValue {
  return { ...value, tab, ...(tab === "mine" ? { assigned_to: undefined } : {}) };
}

interface Props {
  value: InboxFiltersValue;
  onChange: (next: InboxFiltersValue) => void;
  /** Os setores da empresa. Sem nenhum, o seletor nem aparece. */
  setores?: readonly SetorDaOrg[];
  /**
   * Base E: o que a tela põe ao lado da busca (o modo de seleção). Sem isto
   * cada controle ganhava uma linha própria, e no celular a lista começava
   * depois da dobra.
   */
  acoes?: ReactNode;
  /**
   * As visões salvas, no pé do botão "Filtros": salvar a combinação de
   * filtros com nome é parte de filtrar, e fora dele o gatilho ocupava um
   * lugar ao lado da busca, que no desenho vai sozinha.
   */
  visoes?: ReactNode;
}

export function InboxFilters({ value, onChange, setores, acoes, visoes }: Props) {
  const t = useT();
  const [searchInput, setSearchInput] = useState(value.search);
  const tabsListRef = useRef<HTMLDivElement>(null);
  const [moreTabs, setMoreTabs] = useState({ left: false, right: false });
  const updateMoreTabs = useCallback(() => {
    const list = tabsListRef.current;
    if (!list) return;
    const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
    const next = { left: list.scrollLeft > 1, right: list.scrollLeft < maxScroll - 1 };
    setMoreTabs((previous) =>
      previous.left === next.left && previous.right === next.right ? previous : next,
    );
  }, []);
  useEffect(() => {
    const list = tabsListRef.current;
    if (!list) return;
    const centerSelectedTab = () => {
      // Deixar a aba só na borda esconde as vizinhas. Centralizar mostra o
      // contexto dos dois lados, salvo nas extremidades naturais da faixa.
      const selected = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
      if (selected) {
        const selectedCenter =
          selected.getBoundingClientRect().left -
          list.getBoundingClientRect().left +
          list.scrollLeft +
          selected.offsetWidth / 2;
        const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
        list.scrollLeft = Math.max(0, Math.min(maxScroll, selectedCenter - list.clientWidth / 2));
      }
      updateMoreTabs();
    };
    centerSelectedTab();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(centerSelectedTab);
    observer.observe(list);
    list.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => observer.observe(tab));
    return () => observer.disconnect();
  }, [value.tab, updateMoreTabs]);
  /**
   * O campo escuta o valor de FORA — e só ele.
   *
   * O estado do campo é próprio porque o debounce mora nele. O preço era não
   * saber quando o filtro morria por outro caminho: "Limpar filtros" zerava a
   * busca aplicada e deixava o termo escrito na tela, mostrando uma busca que
   * não valia mais — a mesma mentira de tela que esta entrega existe para matar.
   *
   * A ref guarda o que ESTE campo propagou. Valor de fora diferente dela = a
   * mudança veio de outro lugar, e o campo adota. Igual = foi o próprio campo, e
   * adotar atropelaria quem continuou digitando.
   *
   * ⚠️ O QUE O TESTE ALCANÇA, E O QUE NÃO. Tirar este efeito reprova o primeiro
   * caso de `tests/unit/limpar-filtros-limpa-o-campo.test.tsx` — medido. Já a
   * marca lá embaixo, no timer, NÃO é alcançada por teste determinístico: ela
   * defende a corrida entre o timer disparar e este efeito rodar, e nessa fresta
   * o teste nunca consegue digitar. Medido também: sabotá-la deixa os dois casos
   * verdes. Está escrito aqui em vez de fingir cobertura que não existe.
   */
  const propagado = useRef(value.search);
  useEffect(() => {
    if (value.search !== propagado.current) {
      propagado.current = value.search;
      setSearchInput(value.search);
    }
  }, [value.search]);
  const { data: channels } = useChannelSessions({ refetchInterval: 30_000 });
  const mostrarSeletorDeSetor = (setores?.length ?? 0) > 0;
  const { activeOrg } = useAuth();
  /**
   * As opções são a UNIÃO das duas caixas — as mesmas que o filtro consulta
   * (`conversations.tags` ou `contacts.tags`, no handler da lista).
   *
   * Vinham só do vocabulário de CONVERSA: o marcador escrito no contato nem
   * aparecia para ser escolhido. Quem oferece e quem filtra lendo fontes
   * diferentes é o defeito espelhado — ou a opção existe e devolve vazio, ou o
   * marcador que funciona nunca é oferecido.
   */
  const orgId = activeOrg?.orgId ?? null;
  const { data: tagsDeConversa } = useConversationTagVocabulary(orgId);
  const { data: tagsDeContato } = useContactTagVocabulary(orgId);
  const tagVocabulary = useMemo(
    () =>
      tagsDeConversa == null && tagsDeContato == null
        ? undefined
        : [...new Set([...(tagsDeConversa ?? []), ...(tagsDeContato ?? [])])].sort((a, b) =>
            a.localeCompare(b),
          ),
    [tagsDeConversa, tagsDeContato],
  );
  // A lista de etiquetas escolhida, normalizada pelo MESMO caminho do servidor
  // (`marcadoresEscolhidos`): sem vazio, sem repetido, com a ordem da primeira
  // aparição. Duas fontes de verdade para "quantas etiquetas estão escolhidas"
  // fariam a tela mostrar um filtro e a lista aplicar outro.
  const etiquetas = useMemo(
    () => marcadoresEscolhidos(typeof value.tag === "string" ? [value.tag] : (value.tag ?? [])),
    [value.tag],
  );
  // Os MESMOS filtros que a lista aplicou. Badge que conta o que a aba não mostra
  // manda o atendente procurar trabalho que não existe — a regra já estava escrita
  // na rota; faltava alcançar os filtros ao lado da aba.
  const { data: counts } = useConversationCounts(activeOrg?.orgId ?? null, {
    assigned_to: value.assigned_to,
    unread: value.onlyUnread,
    tag: etiquetas,
    tagMode: value.tagMode,
    channel_session_id: value.channel_session_id,
    sector_id: value.sector_id,
  });

  // Filtro por ATENDENTE: só para gerente ou acima (a lista de quem atende é da
  // gestão; o atendente comum continua vendo só o escopo dele, que a RLS impõe).
  const podeFiltrarPorAtendente = roleAtLeast(activeOrg?.role, "manager");
  const mostrarSeletorDeAtendente = podeFiltrarPorAtendente && value.tab !== "mine";

  const tabs = activeOrg
    ? visibleInboxTabs(activeOrg.role, activeOrg.visibility_mode)
    : INBOX_TABS.map((t) => t.value);
  // A linha leva só as quatro do trabalho; o passado mora no painel.
  const tabsDaLinha = tabs.filter(abaDaLinha);
  const tabsDoPassado = tabs.filter((tab) => !abaDaLinha(tab));
  const noPassado = !abaDaLinha(value.tab);
  // As setas andam pela LINHA. Com o passado escolhido nenhuma aba da linha
  // está ativa: a próxima é a primeira, a anterior é a última.
  const moveTab = (direction: -1 | 1) => {
    const atual = tabsDaLinha.indexOf(value.tab);
    const next =
      atual === -1
        ? tabsDaLinha[direction === 1 ? 0 : tabsDaLinha.length - 1]
        : tabsDaLinha[atual + direction];
    if (next) onChange(comAba(value, next));
  };
  // Sair do passado volta para a última aba da linha que a pessoa usou, e não
  // para uma fixa: quem estava em Minhas, olhou as fechadas e voltou, continua
  // em Minhas. Não é "Abertas": "Todas" mostra também as fechadas
  // (`tabToFilter` não filtra status), e o nome mentiria para quem volta a ela.
  // Estado ajustado durante a renderização, como o vocabulário mais abaixo:
  // o seletor "Mostrar" lê o nome dela no mesmo render.
  const [ultimaDaLinha, setUltimaDaLinha] = useState<InboxTab>(
    abaDaLinha(value.tab) ? value.tab : "unassigned",
  );
  if (abaDaLinha(value.tab) && value.tab !== ultimaDaLinha) setUltimaDaLinha(value.tab);
  const voltarParaALinha = () => onChange(comAba(value, ultimaDaLinha));
  const rotuloDaAba = (tab: InboxTab) => t(INBOX_TABS.find((a) => a.value === tab)!.label);
  const countFor: Partial<Record<InboxTab, number>> = {
    // `fila` é o nome novo; `unassigned` é o alias que a rota versionada mantém.
    // O `??` cobre a janela em que a página ainda lê um cache de react-query
    // gravado antes do deploy — sem ele o badge sumiria por alguns segundos.
    unassigned: counts?.fila ?? counts?.unassigned,
    // A aba do automático ganhou contador junto com o significado: ela deixou de
    // filtrar `ai_handling` (2 conversas) e passou a mostrar o que o robô conduz
    // (47, na instalação onde isto foi medido). Um número que existe na API e não
    // aparece na tela é trabalho feito que ninguém vê.
    ai: counts?.automatico,
    mine: counts?.mine,
    all: counts?.all,
    closed: counts?.closed,
    archived: counts?.archived,
  };
  // Filtrar por um número que saiu da lista (o operador acabou de excluir o
  // canal) deixa o inbox mostrando um subconjunto — às vezes vazio — sem nada na
  // tela dizendo que há filtro. O número some do dropdown junto com o canal, e o
  // alternador inteiro sumiria com ele se sobrasse menos de dois.
  const filtroForaDaLista =
    value.channel_session_id != null &&
    channels != null &&
    !channels.some((c) => c.id === value.channel_session_id);
  // Alternador só aparece com 2+ números — com um só não há o que alternar.
  const showChannelSwitch = (channels?.length ?? 0) >= 2 || filtroForaDaLista;
  /**
   * O SELETOR NÃO PODE SUMIR DEBAIXO DO MENU ABERTO.
   *
   * A condicional abaixo decide a EXISTÊNCIA do `<Select>`, e ela lê duas
   * queries em voo — as duas com `orgId` na chave e `enabled: !!orgId`. Um
   * único render em que o vocabulário volte a indefinido ou vazio (chave nova,
   * refetch, organização piscando) não escondia só o controle: DESMONTAVA o
   * Select, e o menu que o operador tinha acabado de abrir fechava sozinho, com
   * o gatilho de volta em "Todas as tags". Era o filtro fechando na cara de
   * quem ia escolher, e o `filtro-por-marcador-pela-tela.spec.ts` intermitente.
   *
   * Por isso o seletor passa a usar o último vocabulário NÃO-VAZIO que esta
   * tela conheceu: enquanto o de agora oscila, o de antes segura o controle
   * montado. O quadro nunca teve o defeito pelo mesmo motivo por outro caminho
   * — `components/kanban/FilterBar.tsx` mantém o gatilho montado e só o desliga
   * (`disabled`) sem opções. A lembrança faz o mesmo serviço sem estrear um
   * controle morto para a organização que ainda não tem etiqueta nenhuma: essa
   * continua sem o seletor, que é o que a condicional sempre quis dizer.
   *
   * Medido em `tests/unit/inbox-filtro-de-tag-nao-desmonta.test.tsx`.
   */
  const [ultimoVocabulario, setUltimoVocabulario] = useState<string[]>([]);
  if (tagVocabulary != null && tagVocabulary.length > 0 && tagVocabulary !== ultimoVocabulario) {
    // Ajuste de estado DURANTE a renderização (o padrão que a documentação do
    // React chama de "adjusting state when props change"): o React reinicia o
    // render deste componente com o valor novo antes de pintar, então o seletor
    // nunca chega à tela com o vocabulário velho. Efeito aqui não serviria —
    // ele roda DEPOIS da pintura, e a janela de um frame é exatamente a que
    // desmonta o Select.
    setUltimoVocabulario(tagVocabulary);
  }
  const vocabularioDoSeletor =
    tagVocabulary != null && tagVocabulary.length > 0 ? tagVocabulary : ultimoVocabulario;
  // O MESMO tratamento, agora para a etiqueta. Sem ele, o seletor inteiro some
  // com o filtro AINDA APLICADO — a lista fica num subconjunto, às vezes vazio,
  // e nada na tela diz que há filtro nem oferece como tirá-lo.
  // "Conhecido" e "não-vazio" são coisas diferentes, e é o primeiro que vale
  // aqui: a organização cuja ÚLTIMA etiqueta acabou de ser apagada responde
  // vocabulário vazio, e é justamente ela que precisa do seletor de volta para
  // desfazer o filtro que continua valendo.
  const vocabularioConhecido = tagVocabulary != null || ultimoVocabulario.length > 0;
  // ⚠️ A VALIDAÇÃO DO FILTRO ÓRFÃO PASSOU A SER SOBRE A LISTA (#1274). Com uma
  // etiqueta só, "está no vocabulário" é uma pergunta; com VÁRIAS, é outra: basta
  // uma das escolhidas ter sumido do vocabulário para o operador precisar da
  // válvula. O sintoma sem isto seria o pior dos dois: um filtro de duas
  // etiquetas, uma delas apagada, e a tela sem dizer que há filtro nenhum.
  // ⚠️ `&&` AQUI DEVOLVERIA `false | string[]`, e `false.length` não existe. A
  // forma é um ternário que devolve SEMPRE lista: o resto do componente só
  // precisa do comprimento, e um `false` no meio obrigaria cada uso a checar.
  const etiquetasForaDoVocabulario =
    etiquetas.length > 0 && vocabularioConhecido
      ? etiquetas.filter((tag) => !vocabularioDoSeletor.includes(tag))
      : [];
  const mostrarSeletorDeTag =
    vocabularioDoSeletor.length > 0 || etiquetasForaDoVocabulario.length > 0;
  // O menu não fecha a cada clique: quem escolhe duas etiquetas não pode ter de
  // reabrir o menu entre a primeira e a segunda, e o `DropdownMenuCheckboxItem`
  // é o item que NÃO fecha (o `Select` de hoje fecha). A regra é do componente,
  // e por isso o gatilho é um botão com `aria-expanded` em vez de um `Select`.
  const opcoesDoSeletor = [...vocabularioDoSeletor, ...etiquetasForaDoVocabulario];
  /**
   * A BUSCA DENTRO DO SELETOR (#2498) — e ela é de propósito SEM consulta.
   *
   * O vocabulário inteiro já está no navegador (as mesmas duas caixas que o
   * filtro consulta), então filtrar aqui custa um `filter` em memória. O que a
   * busca NÃO pode fazer é mexer em `value`: `tag`/`tagMode` são a CHAVE da
   * query de contagens e do pedido da lista, e cada tecla que os alterasse
   * mandaria uma ida ao servidor por caractere digitado — o oposto do que a
   * issue pede.
   *
   * O estado mora aqui e é ZERADO ao fechar o menu (`onOpenChange`): um termo
   * esquecido reabriria o seletor já filtrado, sem dizer que há filtro — a
   * mesma tela que mente que esta entrega existe para matar.
   */
  const [buscaDeEtiqueta, setBuscaDeEtiqueta] = useState("");
  const termoDaEtiqueta = buscaDeEtiqueta.trim().toLocaleLowerCase();
  const opcoesVisiveis = termoDaEtiqueta
    ? opcoesDoSeletor.filter((tag) => tag.toLocaleLowerCase().includes(termoDaEtiqueta))
    : opcoesDoSeletor;
  const alternaEtiqueta = (tag: string) => {
    const escolhida = etiquetas.includes(tag);
    const proximas = escolhida ? etiquetas.filter((t) => t !== tag) : [...etiquetas, tag];
    onChange({
      ...value,
      tag: proximas.length === 0 ? undefined : proximas,
      // O `modo` só faz sentido com DUAS: ao voltar para uma etiqueta só, ele
      // sai, porque `?tag=vip&modo=ou` é um link que não significa nada e
      // polui a URL (e a chave de cache do react-query) à toa.
      tagMode: proximas.length > 1 ? value.tagMode : undefined,
    });
  };

  // O timer lê o valor MAIS RECENTE, não o do render em que foi agendado.
  //
  // Antes, o efeito dependia só de `[searchInput]` e a closure capturava `value`
  // inteiro — `tab` incluso. Digitar e trocar de aba em menos de 250 ms fazia o
  // timer disparar com a aba VELHA e devolver o operador à aba anterior, sem ele
  // ter pedido. Some em teste manual: quem sabe do defeito digita devagar.
  //
  // As refs são o que permite manter `[searchInput]` como única dependência (pôr
  // `value`/`onChange` ali reagendaria o timer a cada render e a busca nunca
  // fecharia) SEM pagar o preço da closure velha.
  const valorRef = useRef(value);
  const onChangeRef = useRef(onChange);
  // A atualização vai num efeito, e não no corpo do render: escrever em ref
  // durante a renderização é proibido pela regra `react-hooks/refs` — o React
  // pode renderizar sem efetivar, e aí a ref passa a apontar para um estado que
  // nunca chegou à tela. O efeito roda depois do commit, quando `value` é real.
  useEffect(() => {
    valorRef.current = value;
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const t = setTimeout(() => {
      const atual = valorRef.current;
      if (searchInput !== atual.search) {
        // Marca ANTES de propagar: se o efeito de sincronização rodar depois de
        // a pessoa ter digitado mais uma tecla, ele veria o valor que ESTE campo
        // acabou de mandar e o adotaria por cima do que já está na tela. Sem
        // teste que alcance — ver o aviso no efeito lá em cima.
        propagado.current = searchInput;
        onChangeRef.current({ ...atual, search: searchInput });
      }
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Os chips de apertar: mesma figura em todos, só o estado muda. No celular a
  // linha mora sobre o fundo da página, fora do cartão da lista, e o cinza
  // `surface-elevated` some ali: o chip desligado vira branco com sombra
  // curta, como o botão secundário (DESIGN.md 25).
  const classeDoChip = (ligado: boolean) =>
    cn(
      "ds-alvo-44 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors",
      "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      ligado
        ? "bg-accent text-accent-foreground"
        : "bg-surface-elevated text-foreground hover:bg-neutral-200 max-md:bg-surface max-md:shadow-xs",
    );
  // Os seletores do painel "Filtros": um por linha, na largura do painel, e o
  // ligado em azul claro, para o filtro aplicado se reconhecer de relance.
  const classeDoSeletor = (ligado: boolean) =>
    cn(
      "ds-alvo-44 h-9 w-full justify-between gap-1 rounded-full border-transparent bg-surface-elevated px-3 text-sm shadow-none",
      ligado && "border-accent bg-accent-soft text-accent",
    );
  /**
   * O BOTÃO "FILTROS" (base E, lote 3 da revisão visual).
   *
   * O desenho tem duas linhas de filtro acima das conversas: a fila e três
   * chips. Os seletores que só existem para alguns (número com dois ou mais
   * canais, setor, etiqueta, atendente para gerente) e as visões salvas
   * moravam na linha de chips e ao lado da busca; a linha rolava para o lado e
   * cortava o último ("Todas as tags" pela metade). Agora eles moram num
   * painel, e o botão diz quantos estão ligados: filtro aplicado nunca fica sem
   * sinal na tela, que é a regra dos seletores lá em cima (o número removido,
   * a etiqueta apagada).
   *
   * O painel não fecha ao escolher: quem liga etiqueta e atendente faz as duas
   * coisas de uma vez. Os menus de dentro (Select, DropdownMenu) são camadas
   * do Radix acima do painel, e clicar neles não o fecha.
   */
  // "Mostrar: Fechadas" (ou Arquivadas) conta como filtro ligado: a lista
  // deixou de ser a de trabalho, e o botão precisa dizer isso mesmo fechado.
  const filtrosLigados = [
    noPassado,
    value.channel_session_id != null,
    value.sector_id != null,
    etiquetas.length > 0,
    podeFiltrarPorAtendente && value.assigned_to != null,
  ].filter(Boolean).length;
  // No celular "Não lidas" e "Grupos" moram dentro do painel (ver a linha de
  // chips), e o selo do botão conta os dois junto com os demais.
  const ligadosNoCelular = filtrosLigados + (value.onlyUnread ? 1 : 0) + (value.onlyGroups ? 1 : 0);
  // A faixa da fila rola para o lado quando as quatro não cabem (a coluna de
  // 272px é o caso comum no computador). O esmaecimento na ponta diz que há
  // mais opções; no computador as setas ficam ao lado, para quem usa mouse.
  const esmaecimento =
    moreTabs.left && moreTabs.right
      ? "[mask-image:linear-gradient(to_right,transparent,black_2rem,black_calc(100%_-_2rem),transparent)]"
      : moreTabs.right
        ? "[mask-image:linear-gradient(to_right,black_calc(100%_-_2rem),transparent)]"
        : moreTabs.left
          ? "[mask-image:linear-gradient(to_right,transparent,black_2rem)]"
          : undefined;

  return (
    <div>
      {/* No celular o bloco fica sobre o fundo da página, alinhado ao cartão
          da lista, como no desenho: busca, fila e chips por cima, as conversas
          no cartão (ver a coluna da lista em `InboxLayout`). */}
      {/* No celular o bloco vira grade de duas linhas (revisão de 390px,
          19/11/2026): a busca divide a primeira com o botão "Filtros" e a
          fila fica na segunda. Eram cinco andares de controle antes da
          primeira conversa; a linha de chips sumiu dali. */}
      <div className="space-y-3 px-4 pt-4 pb-2 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:space-y-0 max-md:gap-x-1.5 max-md:gap-y-3 max-md:px-0 max-md:pt-0 max-md:pb-3">
        {/* Base E: a busca vai quase sozinha na linha, só com o modo de
            seleção ao lado. Os filtros raros e as visões salvas moram no botão
            "Filtros", no fim da linha de chips. */}
        <div className="flex items-center gap-1.5 max-md:col-start-1 max-md:row-start-1">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlass
              size={15}
              weight="regular"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-subtle"
              aria-hidden
            />
            {/* A busca alcança apenas `conversations.last_message_preview`, a
                ÚLTIMA mensagem, truncada em 200 caracteres já na ingestão
                (`grep -rn 'slice(0, 200)' lib/channels/` mostra onde), além do
                nome e do telefone. O texto curto não promete o histórico: o
                anterior ("Buscar por nome, telefone ou última mensagem…") era
                cortado no meio pela coluna de 272px. Alcançar o histórico é
                projeto próprio (índice trigram + retenção + LGPD). */}
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t("Buscar conversa")}
              className="h-9 rounded-full border-transparent bg-surface-elevated pl-9 shadow-none focus-visible:border-border focus-visible:bg-background max-md:h-11 max-md:bg-surface max-md:shadow-xs"
              aria-label={t("Buscar conversas")}
            />
          </div>
          {acoes ? <div className="flex shrink-0 items-center gap-1">{acoes}</div> : null}
        </div>
        {/* A FILA NUMA LINHA (lote 4 da revisão visual, o dono revogou a seção
            16.6 do DESIGN.md): Fila, Minhas, Automático e Todas, na ordem do
            desenho, no controle segmentado de vidro com a ativa em branco, igual
            no computador e no celular. Fechadas e Arquivadas moram em "Mostrar",
            no painel "Filtros"; com uma delas escolhida nenhuma aba da linha fica
            ativa, e o selo na linha de chips diz onde a pessoa está.

            A CONTA DA LARGURA, com a SF Pro (a fonte do Mac; a Inter, que é a
            reserva, dá o mesmo a 1px) a 15px, `px-3.5` e o contador de dois
            dígitos: Fila 75, Minhas 101, Automático 132, Todas 95 (a ativa em
            semibold ganha até 4px). Com os 2px entre opções, a borda e o `p-1`
            do trilho e o `px-3` do bloco, as quatro só cabem sem rolar com a
            coluna a partir de uns 450px. No padrão de 272px a faixa mostra uns
            218px: rola para o lado, abre centrada na ativa, esmaece a ponta que
            continua e, no computador, mostra as setas para quem usa mouse.

            `shrink-0` + `whitespace-nowrap` seguem valendo: rótulo não encolhe
            nem parte no meio, e `grow` reparte a sobra quando a coluna é larga.
            A cor do trilho dentro do cartão da lista é a regra do
            `data-trilho-no-cartao` em `app/interface-nova.css`, que começa no
            `md`: no celular a faixa fica sobre o fundo e o vidro é o branco. */}
        <Tabs
          value={value.tab}
          onValueChange={(v) => onChange(comAba(value, v as InboxTab))}
          className="max-md:col-span-2 max-md:row-start-2"
        >
          <div className="flex items-center">
            {moreTabs.left ? (
              <button
                type="button"
                onClick={() => moveTab(-1)}
                aria-label={t("Aba anterior")}
                className="mr-1 flex w-4 shrink-0 items-center justify-center text-text-muted hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:hidden"
              >
                <CaretLeft size={13} aria-hidden />
              </button>
            ) : (
              <span className="w-0 shrink-0" aria-hidden />
            )}
            <TabsList
              ref={tabsListRef}
              onScroll={updateMoreTabs}
              data-trilho-no-cartao=""
              className={cn(
                "h-auto min-w-0 flex-1 [scrollbar-width:none] flex-nowrap justify-start gap-x-0.5 overflow-x-auto rounded-full p-1",
                esmaecimento,
              )}
            >
              {tabsDaLinha.map((tab) => {
                const meta = INBOX_TABS.find((t) => t.value === tab)!;
                const count = countFor[tab];
                return (
                  <TabsTrigger
                    key={tab}
                    value={tab}
                    // A aba é filtro da lista, não tem painel próprio (`TabsContent`): sem isto
                    // o Radix aponta `aria-controls` para um id que não existe (achado do axe).
                    aria-controls={undefined}
                    title={tab === "ai" ? t("Conversas que a IA está atendendo") : undefined}
                    // A opção do controle segmentado: branca com sombra curta
                    // quando ativa (o `TabsTrigger` de base), em 15px, com o
                    // contador no mesmo tamanho do rótulo, como no desenho.
                    className="shrink-0 grow gap-1 border-0 px-3.5 text-[15px] text-foreground md:px-1.5 md:text-[14px]"
                  >
                    {t(meta.label)}
                    {/* O contador na cor do rótulo, como no desenho: o cinza mais
                        claro de antes fazia o número parecer desligado. */}
                    {typeof count === "number" && <span className="tabular-nums">{count}</span>}
                    {/* Nautilus (Etapa 15): enquanto os contadores não chegam, o lugar de dois
                        dígitos fica reservado; no celular as abas quebravam linha quando o
                        número chegava, e a lista inteira pulava (CLS 0,166). Na virada, a Beta
                        (sem conversa) mostrou o avesso: o zero sumia, as abas voltavam a uma
                        linha e a lista subia (CLS 0,126). O zero aparece, como nas abas
                        da Agenda, e a altura não depende de haver conversa. */}
                    {typeof count !== "number" && (
                      <span className="invisible tabular-nums" aria-hidden>
                        00
                      </span>
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            {moreTabs.right ? (
              <button
                type="button"
                onClick={() => moveTab(1)}
                aria-label={t("Próxima aba")}
                className="ml-1 flex w-4 shrink-0 items-center justify-center text-text-muted hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:hidden"
              >
                <CaretRight size={13} aria-hidden />
              </button>
            ) : (
              <span className="w-0 shrink-0" aria-hidden />
            )}
          </div>
        </Tabs>

        {/* A linha de chips do desenho: os filtros de um toque ("Não lidas" e
            "Grupos") e o botão "Filtros", que guarda o resto. */}
        <div className="flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto py-0.5 max-md:col-start-2 max-md:row-start-1 md:-mx-3 md:px-3">
          {/* O SELO DO PASSADO. Com "Mostrar: Fechadas" (ou Arquivadas) a linha
              de abas fica sem nenhuma ativa, e sem este selo a pessoa não saberia
              que lista está vendo. Ele diz qual é, com o contador, e um toque
              volta para a aba da linha em que ela estava. */}
          {noPassado && (
            <button
              type="button"
              onClick={voltarParaALinha}
              aria-label={`${rotuloDaAba(value.tab)}${
                typeof countFor[value.tab] === "number" ? ` ${countFor[value.tab]}` : ""
              }: ${t("Voltar para")} ${rotuloDaAba(ultimaDaLinha)}`}
              title={`${t("Voltar para")} ${rotuloDaAba(ultimaDaLinha)}`}
              className={classeDoChip(true)}
            >
              {rotuloDaAba(value.tab)}
              {typeof countFor[value.tab] === "number" && (
                <span className="tabular-nums">{countFor[value.tab]}</span>
              )}
              <X size={12} weight="bold" aria-hidden />
            </button>
          )}
          {/* Botão pressionável em vez de Switch: o Switch com rótulo pedia uma
              linha inteira só para si numa coluna de 272px. "Não lidas", no
              feminino: o que se filtra são conversas. */}
          <button
            type="button"
            aria-pressed={value.onlyUnread}
            onClick={() => onChange({ ...value, onlyUnread: !value.onlyUnread })}
            className={cn(classeDoChip(value.onlyUnread), "max-md:hidden")}
          >
            {t("Não lidas")}
          </button>
          {/* MESMO PADRÃO do botão acima. "Grupos" manda `is_group=true` na
              listagem — sem ele a aba mostra tudo, individual e grupo
              misturados. */}
          <button
            type="button"
            aria-pressed={value.onlyGroups ?? false}
            onClick={() => onChange({ ...value, onlyGroups: !value.onlyGroups })}
            className={cn(classeDoChip(value.onlyGroups ?? false), "max-md:hidden")}
          >
            {t("Grupos")}
          </button>
          {/* O painel existe sempre: "Mostrar" mora nele. */}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  classeDoChip(false),
                  // No celular o botão divide a linha com a busca, na altura dela.
                  "max-md:h-11 max-md:px-3.5",
                  filtrosLigados > 0 && "md:bg-accent-soft md:text-accent md:hover:bg-accent-soft",
                  ligadosNoCelular > 0 &&
                    "max-md:bg-accent-soft max-md:text-accent max-md:shadow-none",
                )}
              >
                <Funnel size={14} aria-hidden />
                {t("Filtros")}
                {filtrosLigados > 0 && (
                  <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] leading-none font-semibold text-accent-foreground tabular-nums max-md:hidden">
                    {filtrosLigados}
                  </span>
                )}
                {ligadosNoCelular > 0 && (
                  <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-xs leading-none font-semibold text-accent-foreground tabular-nums md:hidden">
                    {ligadosNoCelular}
                  </span>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" aria-label={t("Filtros")} className="w-72 space-y-2 p-3">
              {/* No celular os dois filtros de um toque moram aqui, como
                  interruptores: a linha de chips custava um andar inteiro acima
                  da lista. No computador eles seguem na linha de chips. */}
              <div className="divide-y divide-border border-b border-border pb-1 md:hidden">
                <label className="flex min-h-11 items-center justify-between gap-3 text-[15px]">
                  {t("Não lidas")}
                  <Switch
                    checked={value.onlyUnread}
                    onCheckedChange={(ligado) => onChange({ ...value, onlyUnread: ligado })}
                  />
                </label>
                <label className="flex min-h-11 items-center justify-between gap-3 text-[15px]">
                  {t("Grupos")}
                  <Switch
                    checked={value.onlyGroups ?? false}
                    onCheckedChange={(ligado) => onChange({ ...value, onlyGroups: ligado })}
                  />
                </label>
              </div>
              {/* "Mostrar": a aba da linha em que a pessoa está (ou a última,
                  se ela está no passado), Fechadas ou Arquivadas. É a mesma aba
                  de sempre (`?filter=closed`), escolhida aqui porque fora da
                  linha ela não cabe na coluna de 272px. Seletor, e não controle
                  segmentado: com os contadores, as três opções pedem uns 350px,
                  e o painel tem 264. */}
              <Select
                value={noPassado ? value.tab : "linha"}
                onValueChange={(v) =>
                  v === "linha" ? voltarParaALinha() : onChange(comAba(value, v as InboxTab))
                }
              >
                <SelectTrigger className={classeDoSeletor(noPassado)} aria-label={t("Mostrar")}>
                  <span className="flex min-w-0 items-center gap-1 truncate">
                    <span className={cn(!noPassado && "text-text-muted")}>{t("Mostrar")}:</span>
                    <SelectValue />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="linha">
                    {rotuloDaAba(ultimaDaLinha)}
                    {typeof countFor[ultimaDaLinha] === "number" && (
                      <span className="ml-1.5 tabular-nums">{countFor[ultimaDaLinha]}</span>
                    )}
                  </SelectItem>
                  {tabsDoPassado.map((tab) => (
                    <SelectItem key={tab} value={tab}>
                      {rotuloDaAba(tab)}
                      {typeof countFor[tab] === "number" && (
                        <span className="ml-1.5 tabular-nums">{countFor[tab]}</span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {showChannelSwitch && (
                <Select
                  value={value.channel_session_id ?? "all"}
                  onValueChange={(v) =>
                    onChange({ ...value, channel_session_id: v === "all" ? undefined : v })
                  }
                >
                  <SelectTrigger
                    className={classeDoSeletor(value.channel_session_id != null)}
                    aria-label={t("Filtrar por número de WhatsApp")}
                  >
                    <SelectValue placeholder={t("Todos os números")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Todos os números")}</SelectItem>
                    {filtroForaDaLista && value.channel_session_id != null && (
                      <SelectItem value={value.channel_session_id}>
                        {t("Número removido")}
                      </SelectItem>
                    )}
                    {channels?.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {channelLabel(c)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {mostrarSeletorDeSetor && (
                <Select
                  value={value.sector_id ?? "all"}
                  onValueChange={(v) =>
                    onChange({ ...value, sector_id: v === "all" ? undefined : v })
                  }
                >
                  <SelectTrigger
                    className={classeDoSeletor(value.sector_id != null)}
                    aria-label={t("Filtrar por setor")}
                  >
                    <SelectValue placeholder={t("Todos os setores")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Todos os setores")}</SelectItem>
                    {setores?.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {mostrarSeletorDeTag && (
                <DropdownMenu
                  onOpenChange={(aberto) => {
                    if (!aberto) setBuscaDeEtiqueta("");
                  }}
                >
                  {/*
                    ⚠️ POR QUE ISTO DEIXOU DE SER UM `Select` (#1274).
                    O `Select` do Radix é de escolha ÚNICA e — o que mata a
                    multi-seleção — FECHA o menu a cada item escolhido. Para uma
                    etiqueta só isso era certo; para duas, o operador teria de
                    reabrir o menu entre a primeira e a segunda, e o custo do
                    segundo clique é o que faz a feature parecer idiota. O
                    `DropdownMenuCheckboxItem` marca e NÃO fecha, que é a
                    diferença entre um filtro de duas etiquetas e um formulário.

                    O gatilho continua com `aria-label="Filtrar por tag"` e a MESMA
                    aparência de cápsula, porque quem procura este controle no
                    Inbox (e o teste `inbox-filtro-de-tag-nao-desmonta`, que
                    vigia a desmontagem) não pode ver o filtro mudar de figura.
                  */}
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        classeDoSeletor(etiquetas.length > 0),
                        "flex items-center truncate border text-left",
                        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden",
                      )}
                      // O nome acessível leva junto o texto que está à vista
                      // ("Todas as tags" ou a etiqueta escolhida): quem comanda
                      // por voz fala o que lê, e o axe reprova o botão cujo nome
                      // não contém o próprio texto (label-content-name-mismatch).
                      aria-label={`${t("Filtrar por tag")}: ${
                        etiquetas.length > 0
                          ? `${etiquetas[0]}${etiquetas.length > 1 ? ` +${etiquetas.length - 1}` : ""}`
                          : t("Todas as tags")
                      }`}
                    >
                      {etiquetas.length > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          {/* O CHIP da primeira etiqueta + o resto resumido: a coluna
                              é de 280 px e três chips não cabem. A cor continua sendo
                              a mesma que a lista mostra ao lado — mesma razão do
                              `border-accent`, que é o que faz o filtro ativo se
                              reconhecer de relance. */}
                          <ChipDeEtiqueta tag={etiquetas[0]!} className="h-5 px-1.5 text-[11px]" />
                          {etiquetas.length > 1 && (
                            <span className="text-[11px] tabular-nums">
                              +{etiquetas.length - 1}
                            </span>
                          )}
                        </span>
                      ) : (
                        t("Todas as tags")
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuLabel>{t("Todas as tags")}</DropdownMenuLabel>
                    {/*
                      A BUSCA (#2498): filtra o vocabulário que já está aqui dentro,
                      sem tocar em `value` — ver o comentário junto de
                      `opcoesVisiveis`. Ela fica ACIMA dos itens de propósito: o
                      "Todas as tags" (que limpa o filtro) e o E/OU continuam
                      alcançáveis mesmo com a lista toda filtrada, que é quando mais
                      se precisa deles.
                    */}
                    <div className="px-2 pb-1">
                      <Input
                        value={buscaDeEtiqueta}
                        onChange={(e) => setBuscaDeEtiqueta(e.target.value)}
                        onKeyDown={(e) => {
                          // O typeahead do Radix lê QUALQUER tecla imprimível que
                          // suba do conteúdo e salta o foco para o item que começa
                          // com ela — dentro de um campo de texto isso rouba a
                          // segunda letra. `stopPropagation` só nas caracteres:
                          // Escape continua subindo e fecha o menu.
                          if (e.key.length === 1) e.stopPropagation();
                        }}
                        placeholder={t("Buscar etiqueta")}
                        aria-label={t("Buscar etiqueta")}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs shadow-none focus-visible:border-border"
                      />
                    </div>
                    <DropdownMenuItem
                      onClick={() => onChange({ ...value, tag: undefined, tagMode: undefined })}
                    >
                      {t("Todas as tags")}
                    </DropdownMenuItem>
                    {/*
                      O E/OU só aparece havendo DUAS etiquetas. Com uma só o parâmetro
                      não muda o resultado, e um botão que não muda nada é um
                      controle morto — a mesma razão pela qual o seletor some quando
                      a organização não tem vocabulário.
                    */}
                    {etiquetas.length > 1 && (
                      <>
                        <DropdownMenuSeparator />
                        {/* Rádio, e não item comum: marca o modo ATIVO (e só ele) e
                            expõe `aria-checked` a quem usa leitor de tela. */}
                        <DropdownMenuRadioGroup
                          value={value.tagMode === "ou" ? "ou" : "e"}
                          onValueChange={(modo) =>
                            onChange({ ...value, tagMode: modo === "ou" ? "ou" : undefined })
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
                    {/* As órfãs entram na lista: sem elas o gatilho mostraria o
                        resumo de um filtro cujas opções não estão mais lá, e o
                        operador não teria como tirá-las. */}
                    {opcoesVisiveis.map((tag) => (
                      <DropdownMenuCheckboxItem
                        key={tag}
                        checked={etiquetas.includes(tag)}
                        onCheckedChange={() => alternaEtiqueta(tag)}
                        onSelect={(e) => e.preventDefault()}
                      >
                        {/* Ponto, não chip: a opção é uma linha de 280 px que já
                            divide espaço com o filtro de número. O nome continua
                            sendo o que se lê; a cor só acelera o reconhecimento
                            de quem já conhece o vocabulário da operação. */}
                        <span className="inline-flex items-center gap-2">
                          <PontoDaEtiqueta tag={tag} />
                          {tag}
                        </span>
                      </DropdownMenuCheckboxItem>
                    ))}
                    {/* Dizer que NADA casou é diferente de uma lista vazia: sem
                        esta linha o operador lê um menu em branco e acha que o
                        seletor quebrou. Só existe quando há busca — sem termo,
                        lista vazia é o caso "organização sem etiqueta", que o
                        seletor nem deveria estar desenhando. */}
                    {termoDaEtiqueta !== "" && opcoesVisiveis.length === 0 && (
                      <p className="px-2 py-1.5 text-xs text-text-subtle">
                        {t("Nenhuma etiqueta com esse texto")}
                      </p>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {mostrarSeletorDeAtendente && (
                <SeletorDeAtendente
                  className={classeDoSeletor(value.assigned_to != null)}
                  value={value.assigned_to}
                  onChange={(atendente) => onChange({ ...value, assigned_to: atendente })}
                />
              )}
              {visoes ? <div className="border-t border-border pt-2">{visoes}</div> : null}
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}
