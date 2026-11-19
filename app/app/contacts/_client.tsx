"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useT } from "@/hooks/i18n/useT";
import {
  ArrowsClockwise,
  CaretDown,
  DotsThree,
  DownloadSimple,
  LinkIcon,
  MagnifyingGlass,
  Plus,
  Tag,
  UploadSimple,
  UsersThree,
} from "@/lib/ui/icons";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { PreviaDoContato } from "@/components/contacts/PreviaDoContato";
import type { Contact } from "@/lib/types/contacts";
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
import { useContactList } from "@/hooks/contacts/useContactList";
import { useBulkContacts, type AcaoEmLoteDeContatos } from "@/hooks/contacts/useBulkContacts";
import { useSelecaoEmLote } from "@/hooks/contacts/useSelecaoEmLote";
import { ContactsTable } from "@/components/contacts/ContactsTable";
import { BarraDeContatosEmLote } from "@/components/contacts/BarraDeContatosEmLote";
import { PontoDaEtiqueta } from "@/components/tags/PontoDaEtiqueta";
import { NewContactDialog } from "@/components/contacts/NewContactDialog";
import { ImportContactsDialog } from "@/components/contacts/ImportContactsDialog";
import { SyncPhoneContactsDialog } from "@/components/contacts/SyncPhoneContactsDialog";
import { TAG_DE_CLIENTE } from "@/lib/contacts/cliente";
import { queryDaExportacao, type FormatoDeExport } from "@/lib/contacts/exportar";
import { roleAtLeast } from "@/lib/auth/types";
import { ORIGEM_AGENDA_DO_CELULAR } from "@/lib/leads/origem-do-contato";
import { type ModoDeEtiqueta } from "@/lib/inbox/marcador-da-conversa";
import { useActiveOrg, usePermission } from "@/hooks/auth/AuthProvider";
import { MergeDialog } from "@/components/contacts/MergeDialog";
import { EmptyContacts, EmptyContactsFiltered } from "@/components/empty";
import type { ContactOrderBy } from "@/lib/schemas/contacts";
import { VisoesSalvas } from "@/components/visoes/VisoesSalvas";
import {
  COLUNAS_DOS_CONTATOS,
  filtrosDosContatosParaSalvar,
  filtrosDosContatosSalvos,
  type ColunaDosContatos,
} from "@/lib/visoes-salvas/regras";

/** Nautilus: o nome de cada coluna que dá para esconder na tabela. */
const ROTULO_DA_COLUNA: Record<ColunaDosContatos, string> = {
  email: "Email",
  telefone: "Telefone",
  etiquetas: "Tags",
  ultima_atividade: "Última atividade",
  status: "Status",
};
const CHAVE_DAS_COLUNAS = "nautilus:contatos:colunas-ocultas";

/**
 * As colunas que nascem escondidas para quem nunca escolheu: E-mail e Status.
 * O desenho aprovado não as tem (revisão de 18/11/2026): o e-mail ficava vazio
 * na maioria das linhas e o "Ativo" repetia em todas. As duas seguem em
 * "Escolher colunas", e o que é exceção no Status (bloqueado, pessoal…) vai
 * para o lado do nome enquanto a coluna estiver escondida.
 */
const COLUNAS_OCULTAS_DE_FABRICA: ColunaDosContatos[] = ["email", "status"];

function colunasGuardadas(): ColunaDosContatos[] {
  try {
    const guardado = window.localStorage.getItem(CHAVE_DAS_COLUNAS);
    if (guardado === null) return COLUNAS_OCULTAS_DE_FABRICA;
    const cru = JSON.parse(guardado) as unknown;
    return Array.isArray(cru) ? COLUNAS_DOS_CONTATOS.filter((c) => cru.includes(c)) : [];
  } catch {
    return COLUNAS_OCULTAS_DE_FABRICA;
  }
}

const SOURCE_OPTIONS = [
  { value: undefined, label: "Todas as origens" },
  { value: "manual", label: "Manual" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "site", label: "Site (landing page)" },
  { value: "nuvemshop", label: "Nuvemshop" },
  { value: "import_csv", label: "Importado (CSV)" },
  { value: ORIGEM_AGENDA_DO_CELULAR, label: "Agenda do celular" },
  // Os dois valores que a atribuição de anúncio grava em `contacts.source`
  // (`PlataformaDeAnuncio` em lib/leads/atribuicao-de-anuncio.ts). Sem eles, o
  // contato que veio de um clique em anúncio existe no banco e não é
  // alcançável por nenhum filtro desta tela. O handler aceita qualquer valor
  // (`_handler.ts:167` faz `eq("source", q.source)`), então a lista é a única
  // porta — e ela estava incompleta desde que a atribuição passou a existir.
  { value: "meta_ads", label: "Anúncio da Meta" },
  { value: "google_ads", label: "Anúncio do Google" },
];

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

export function ContactsListClient() {
  const t = useT();
  const orgAtiva = useActiveOrg();
  const clientesLigado = orgAtiva?.cliente_pela_agenda === true;
  // O filtro "Pessoais" lista quem saiu da operação, e a rota só o atende de
  // gerente para cima (o mesmo papel que marca e desmarca). Abaixo disso o
  // botão não aparece e uma visão salva com o filtro ligado não o liga.
  const podeVerPessoais = roleAtLeast(orgAtiva?.role, "manager");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // VÁRIAS etiquetas com E/OU (#1274). O estado é a LISTA, e uma etiqueta só é
  // a lista de um — o que faz "nenhuma escolha" e "vip escolhida" passarem pelo
  // mesmo caminho, e impede a segunda forma de nascer daqui.
  const [tags, setTags] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<ModoDeEtiqueta | undefined>(undefined);
  const [source, setSource] = useState<string | undefined>(undefined);
  // Só pessoais (spec 21, etapa 15 — filtro "Pessoais"): ligado lista SÓ
  // pessoais (`?pessoais=true`, etapa 13); desligado é o padrão que exclui.
  const [soPessoais, setSoPessoais] = useState(false);
  const [orderBy, setOrderBy] = useState<ContactOrderBy>("last_activity_at");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("desc");
  const [limit, setLimit] = useState<number>(25);
  // Nautilus: as colunas escondidas valem para esta pessoa neste navegador e
  // também entram na visão salva.
  const [colunasOcultas, setColunasOcultas] = useState<ColunaDosContatos[]>(
    COLUNAS_OCULTAS_DE_FABRICA,
  );
  useEffect(() => setColunasOcultas(colunasGuardadas()), []);
  const mudarColunas = useCallback((proximas: ColunaDosContatos[]) => {
    setColunasOcultas(proximas);
    try {
      window.localStorage.setItem(CHAVE_DAS_COLUNAS, JSON.stringify(proximas));
    } catch {
      // Sem armazenamento (janela privada): vale só até recarregar.
    }
  }, []);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [duplicadosOpen, setDuplicadosOpen] = useState(false);
  // Base E: o resumo do contato ao lado da lista. Guarda o id, e não a linha,
  // para o resumo acompanhar a lista quando ela recarrega.
  const [idEmPrevia, setIdEmPrevia] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filters = useMemo(
    () => ({
      search,
      tag: tags.length > 0 ? tags : undefined,
      tagMode,
      source,
      pessoais: (soPessoais && podeVerPessoais) || undefined,
      order_by: orderBy,
      order_dir: orderDir,
      limit,
    }),
    [search, tags, tagMode, source, soPessoais, podeVerPessoais, orderBy, orderDir, limit],
  );
  const q = useContactList(filters);

  // A lista vazia tem duas causas, e a tela precisa dizer qual. Com algum
  // filtro APLICADO (a mesma conta de `filters`: busca, etiquetas, origem e
  // Pessoais), vazio quer dizer que nada bateu com ele, e não que a empresa
  // está sem contatos. O modo E/OU sozinho não filtra nada, então não conta.
  const filtrandoALista =
    search !== "" || tags.length > 0 || source !== undefined || (soPessoais && podeVerPessoais);
  const limparFiltros = useCallback(() => {
    setSearchInput("");
    setSearch("");
    setTags([]);
    setTagMode(undefined);
    setSource(undefined);
    setSoPessoais(false);
  }, []);

  // LOTE (#2484, fatia F3): a seleção múltipla e a barra de ações dos contatos.
  // O portão de tela é o MESMO piso da edição individual (`contact.update` —
  // agent+); quem só lê nem vê a barra. (A rota ainda valida por conta própria:
  // este portão é de tela, a fonte da regra é a API.)
  const podeAgirEmLote = usePermission("contact.update");
  const podeMudarResponsavel = usePermission("contact.carteira");
  const selecao = useSelecaoEmLote();
  const lote = useBulkContacts();

  const rodarLote = useCallback(
    (args: AcaoEmLoteDeContatos) => {
      const ids = Array.from(selecao.selecionados);
      if (ids.length === 0) return;
      lote.mutate(
        { ids, ...args },
        {
          // A seleção é limpa depois do lote, aconteça o que acontecer: manter
          // marcados os contatos recusados (de outra organização, inexistentes)
          // deixaria a barra no lugar mensageando um lote que não existe mais.
          onSuccess: () => selecao.limpar(),
        },
      );
    },
    [lote, selecao],
  );

  const allContacts = useMemo(() => q.data?.pages.flatMap((p) => p.data) ?? [], [q.data]);

  const contatoEmPrevia = useMemo<Contact | null>(
    () => (idEmPrevia ? (allContacts.find((c) => c.id === idEmPrevia) ?? null) : null),
    [allContacts, idEmPrevia],
  );

  const tagOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of allContacts) for (const tag of c.tags) set.add(tag);
    // `cliente` na lista mesmo que nenhum contato da página carregada a tenha —
    // COM A REGRA LIGADA. As demais opções saem do que já foi paginado — o que
    // basta para etiqueta que a equipe criou e usa em bloco, e falha justamente
    // para esta, que o sistema escreve sozinho e cujo primeiro uso é "filtrar
    // quem já é cliente" numa base grande, onde a primeira página pode não ter
    // nenhum. Desligada, a opção fixa ofereceria um filtro de uma regra que não
    // roda; quem já tem a etiqueta continua aparecendo pela linha de cima.
    if (clientesLigado) set.add(TAG_DE_CLIENTE);
    return Array.from(set).sort();
  }, [allContacts, clientesLigado]);

  const handleSort = useCallback(
    (column: ContactOrderBy) => {
      if (column === orderBy) {
        setOrderDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setOrderBy(column);
        setOrderDir(column === "display_name" ? "asc" : "desc");
      }
    },
    [orderBy],
  );

  // O MESMO gate da rota (`requireRole("manager")`): um botão que só devolve
  // 403 é armadilha — quem tem papel de leitura nem vê a porta.
  const podeExportar = roleAtLeast(orgAtiva?.role, "manager");

  /**
   * Exportar é exportar o QUE A TELA ESTÁ MOSTRANDO: os mesmos filtros da lista
   * viajam na query (busca, etiquetas em E/OU, origem, pessoais), sem `cursor`
   * nem `limit` — o arquivo é o conjunto filtrado inteiro, não a página que a
   * pessoa rolou até aqui.
   */
  const exportar = useCallback(
    (formato: FormatoDeExport) => {
      const qs = queryDaExportacao(formato, {
        search,
        tags,
        tagMode,
        source,
        pessoais: soPessoais,
        order_by: orderBy,
        order_dir: orderDir,
      });
      // `Content-Disposition: attachment` na resposta faz o navegador baixar,
      // não navegar — o mesmo gesto do "Exportar CSV" da tela de auditoria.
      window.location.href = `/api/v1/contacts/export?${qs}`;
    },
    [search, tags, tagMode, source, soPessoais, orderBy, orderDir],
  );

  const chip =
    "h-11 shrink-0 gap-1.5 border-transparent bg-surface px-3.5 text-sm shadow-xs lg:h-9";

  return (
    <div className="space-y-4">
      <h2 className="sr-only">{t("Contatos")}</h2>

      {/* O botão principal da tela vai para o cabeçalho da casca, ao lado do
          título "Clientes". No celular fica só o "+", com o mesmo nome.

          O menu "Importar e exportar" mora ao lado dele, como secundário, a
          exemplo do desenho aprovado (revisão de 18/11/2026). No fim da faixa
          de filtros ele passava da borda direita e saía cortado. */}
      <NoCabecalho>
        {/*
              Trazer e levar a base, num menu só: importar por CSV, sincronizar
              a agenda do celular pareado (#2736), ver duplicados e exportar o
              que a tela está mostrando. Exportar segue o MESMO portão da rota
              (`requireRole("manager")`): quem só lê nem vê o item.
            */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="max-md:w-11 max-md:px-0"
              data-testid="contatos-importar-e-exportar"
              aria-label={t("Importar e exportar")}
            >
              <DotsThree size={16} weight="bold" aria-hidden className="md:hidden" />
              <UploadSimple size={16} aria-hidden className="max-md:hidden" />
              <span className="max-md:hidden">{t("Importar e exportar")}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setImportOpen(true)}>
              <UploadSimple size={16} aria-hidden className="mr-2" />
              {t("Importar CSV")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSyncOpen(true)}>
              <ArrowsClockwise size={16} aria-hidden className="mr-2" />
              {t("Sincronizar agenda")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDuplicadosOpen(true)}>
              <UsersThree size={16} aria-hidden className="mr-2" />
              {t("Ver duplicados")}
            </DropdownMenuItem>
            {podeExportar && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => exportar("csv")}>
                  <DownloadSimple size={16} aria-hidden className="mr-2" />
                  {t("Exportar CSV")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportar("vcf")}>
                  <DownloadSimple size={16} aria-hidden className="mr-2" />
                  {t("Exportar vCard")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          onClick={() => setCreateOpen(true)}
          aria-label={t("Adicionar contato")}
          className="max-md:w-11 max-md:px-0"
        >
          <Plus size={16} weight="bold" aria-hidden />
          <span className="max-md:hidden">{t("Adicionar contato")}</span>
        </Button>
      </NoCabecalho>

      {/* Busca em pílula e filtros em chips, direto sobre o fundo da página.
          No celular os chips rolam para o lado numa linha só. */}
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="relative w-full lg:w-80">
          <MagnifyingGlass
            size={18}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            placeholder={t("Buscar por nome, email ou telefone…")}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="h-11 w-full rounded-full border-transparent bg-surface pl-11 shadow-xs lg:h-9"
          />
        </div>

        <div className="-mx-1 flex min-w-0 items-center gap-2 overflow-x-auto px-1 py-1 lg:flex-1 lg:flex-nowrap lg:overflow-visible">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className={chip}
                disabled={tagOptions.length === 0}
              >
                {/* Base E: o filtro com ícone, como o desenho aprovado. */}
                {tags[0] ? (
                  <PontoDaEtiqueta tag={tags[0]} className="mr-2" />
                ) : (
                  <Tag size={16} aria-hidden className="text-muted-foreground" />
                )}
                {/* Resumo, e não a lista inteira: o gatilho tem a largura do filtro de
                    origem ao lado. Uma etiqueta mostra o nome; duas mostram a
                    primeira e o resto em contagem. */}
                {tags.length === 0
                  ? `${t("Tag")}: ${t("todas")}`
                  : tags.length === 1
                    ? `${t("Tag")}: ${tags[0]}`
                    : `${t("Tag")}: ${tags[0]} +${tags.length - 1}`}
                <CaretDown size={12} aria-hidden className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>{t("Tag")}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  setTags([]);
                  setTagMode(undefined);
                }}
              >
                {t("Todas")}
              </DropdownMenuItem>
              {/* O E/OU so aparece com DUAS etiquetas: com uma so o parametro nao
                  muda o resultado, e um controle que nao muda nada e pior do que
                  nenhum. */}
              {tags.length > 1 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuRadioGroup
                    value={tagMode === "ou" ? "ou" : "e"}
                    onValueChange={(modo) => setTagMode(modo === "ou" ? "ou" : undefined)}
                  >
                    <DropdownMenuRadioItem value="e">{t("Todas (E)")}</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="ou">
                      {t("Qualquer uma (OU)")}
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </>
              )}
              <DropdownMenuSeparator />
              {/* `DropdownMenuCheckboxItem` marca e NAO fecha o menu — e o
                  `onSelect` com `preventDefault` trava esse comportamento, porque
                  o item de checkbox fecha por padrao. Sem isso, escolher a segunda
                  etiqueta exigiria reabrir o menu. */}
              {tagOptions.map((tagOption) => (
                <DropdownMenuCheckboxItem
                  key={tagOption}
                  checked={tags.includes(tagOption)}
                  onCheckedChange={() => {
                    const escolhida = tags.includes(tagOption);
                    const proximas = escolhida
                      ? tags.filter((et) => et !== tagOption)
                      : [...tags, tagOption];
                    setTags(proximas);
                    // O modo so faz sentido com DUAS: com uma so ele nao muda o
                    // resultado, e o `&modo=ou` na URL seria ruido.
                    setTagMode(proximas.length > 1 ? tagMode : undefined);
                  }}
                  onSelect={(e) => e.preventDefault()}
                >
                  <PontoDaEtiqueta tag={tagOption} className="mr-2" />
                  {tagOption}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className={chip}>
                <LinkIcon size={16} aria-hidden className="text-muted-foreground" />
                {t(SOURCE_OPTIONS.find((s) => s.value === source)?.label ?? "Origem")}
                <CaretDown size={12} aria-hidden className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {SOURCE_OPTIONS.map((s) => (
                <DropdownMenuItem key={s.label} onClick={() => setSource(s.value)}>
                  {t(s.label)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Só pessoais: o filtro que acha quem saiu da operação — e a porta do
              desmarcar em lote mental (abre a ficha e desmarca um a um). O
              `data-testid` é contrato do e2e da spec. */}
          {podeVerPessoais && (
            <Button
              variant={soPessoais ? "default" : "outline"}
              size="sm"
              // Ligado, a mesma altura do chip (só sem o fundo claro): a
              // classe solta deixava o botão em 32px ao lado dos outros em 36px.
              className={
                soPessoais ? "h-11 shrink-0 gap-1.5 px-3.5 text-sm shadow-xs lg:h-9" : chip
              }
              data-testid="filtro-pessoais"
              aria-pressed={soPessoais}
              onClick={() => setSoPessoais((v) => !v)}
            >
              {/* "Só pessoais", e não "Pessoais": o chip é um FILTRO que liga e
                  desliga, e o nome sozinho lia como uma categoria. */}
              {t("Só pessoais")}
            </Button>
          )}

          <VisoesSalvas
            tela="contatos"
            filtrosAtuais={() =>
              filtrosDosContatosParaSalvar({
                search,
                tags,
                tagMode,
                source,
                soPessoais,
                orderBy,
                orderDir,
                limit: limit as 25 | 50 | 100,
                colunasOcultas,
              })
            }
            aoAplicar={(bruto) => {
              const v = filtrosDosContatosSalvos(
                bruto,
                SOURCE_OPTIONS.flatMap((s) => (s.value ? [s.value] : [])),
              );
              setSearchInput(v.search);
              setSearch(v.search);
              setTags(v.tags);
              setTagMode(v.tagMode);
              setSource(v.source);
              setSoPessoais(v.soPessoais && podeVerPessoais);
              setOrderBy(v.orderBy);
              setOrderDir(v.orderDir);
              setLimit(v.limit);
              mudarColunas(v.colunasOcultas);
            }}
          />

          {(search || tags.length > 0 || source || soPessoais) && (
            <Button variant="ghost" size="sm" className="shrink-0" onClick={limparFiltros}>
              {t("Limpar filtros")}
            </Button>
          )}

          {/* À direita: o que arruma a tabela e o que traz ou leva a base. */}
          <div className="flex shrink-0 items-center gap-2 lg:ml-auto">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className={chip}>
                  {t("Escolher colunas")}
                  {colunasOcultas.length > 0 ? (
                    <span className="text-muted-foreground">
                      ({COLUNAS_DOS_CONTATOS.length - colunasOcultas.length + 1})
                    </span>
                  ) : null}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>{t("Colunas visíveis")}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {COLUNAS_DOS_CONTATOS.map((coluna) => (
                  <DropdownMenuCheckboxItem
                    key={coluna}
                    checked={!colunasOcultas.includes(coluna)}
                    onCheckedChange={(ligada) =>
                      mudarColunas(
                        ligada
                          ? colunasOcultas.filter((c) => c !== coluna)
                          : COLUNAS_DOS_CONTATOS.filter(
                              (c) => c === coluna || colunasOcultas.includes(c),
                            ),
                      )
                    }
                    onSelect={(e) => e.preventDefault()}
                  >
                    {t(ROTULO_DA_COLUNA[coluna])}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("Itens por página")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={String(limit)}
                  onValueChange={(n) => setLimit(Number(n))}
                >
                  {PAGE_SIZE_OPTIONS.map((n) => (
                    <DropdownMenuRadioItem
                      key={n}
                      value={String(n)}
                      onSelect={(e) => e.preventDefault()}
                    >
                      {n} {t("por página")}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {q.isLoading ? (
          // O esqueleto tem a altura da primeira página (cabeçalho e linhas),
          // para a tela não pular quando a lista chega.
          <Card
            className="space-y-2 p-3 max-md:bg-transparent max-md:p-1 max-md:shadow-none"
            aria-busy
          >
            <Skeleton className="h-10 w-full rounded-full max-md:hidden" />
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-[60px] w-full rounded-xl max-md:h-[132px]" />
            ))}
          </Card>
        ) : q.isError ? (
          <Card className="p-6 text-center">
            <p className="text-sm text-error-fg">{t("Erro ao carregar contatos.")}</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => q.refetch()}>
              {t("Tentar novamente")}
            </Button>
          </Card>
        ) : allContacts.length === 0 ? (
          <Card className="p-2">
            {filtrandoALista ? (
              <EmptyContactsFiltered
                primary={{ label: t("Limpar filtros"), onClick: limparFiltros }}
              />
            ) : (
              <EmptyContacts />
            )}
          </Card>
        ) : (
          <>
            {/* Abaixo de `md` a tabela vira cartão e o cabeçalho some, levando a
                caixa "selecionar todas": este botão é a porta que a substitui. */}
            {podeAgirEmLote && (
              <Button
                size="sm"
                variant="ghost"
                // Texto, e não botão cheio de largura inteira: é um atalho, e o
                // desenho aprovado não tem a faixa. O alvo segue com 44px.
                // `-my-2.5` (revisão de 19/11/2026): o alvo de 44px somado ao
                // vão da coluna deixava ~40px vazios acima e abaixo da frase. A
                // margem negativa devolve esse ar sem encolher o alvo. Esconder
                // até a primeira caixa marcada, como a revisão pediu, apagaria a
                // porta que `contatos-em-cartao-no-celular.spec.ts` (passo 4) usa
                // sem nada marcado.
                className="-my-2.5 min-h-11 self-start px-1 text-accent-700 md:hidden"
                onClick={() => selecao.selecionarTodos(allContacts.map((c) => c.id))}
              >
                {t("Selecionar todos os contatos visíveis")}
              </Button>
            )}
            {/* No computador a tabela mora num cartão só. No celular cada linha é
                o próprio cartão, então o de fora some. */}
            <Card className="p-2 max-md:rounded-none max-md:bg-transparent max-md:p-0 max-md:shadow-none">
              <ContactsTable
                contacts={allContacts}
                orderBy={orderBy}
                orderDir={orderDir}
                onSort={handleSort}
                colunasOcultas={colunasOcultas}
                // Sem `contact.update` não há barra, então as caixas seriam um
                // controle que marca e não leva a nada: a tabela só as desenha
                // quando recebe `onAlternarSelecao`.
                selecionados={podeAgirEmLote ? selecao.selecionados : undefined}
                onAlternarSelecao={podeAgirEmLote ? selecao.alternar : undefined}
                onSelecionarTodosVisiveis={
                  podeAgirEmLote
                    ? () => selecao.selecionarTodos(allContacts.map((c) => c.id))
                    : undefined
                }
                onAbrirPrevia={(c) => setIdEmPrevia(c.id)}
                contatoEmPrevia={idEmPrevia}
              />
            </Card>
            <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {allContacts.length} {allContacts.length === 1 ? t("contato") : t("contatos")}
                {q.hasNextPage ? ` ${t("carregados — há mais resultados")}` : ""}
              </p>
              {q.hasNextPage && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => q.fetchNextPage()}
                  disabled={q.isFetchingNextPage}
                >
                  {q.isFetchingNextPage ? t("Carregando…") : t("Carregar mais")}
                </Button>
              )}
            </div>
          </>
        )}

        {podeAgirEmLote && (
          <BarraDeContatosEmLote
            quantidade={selecao.quantidade}
            pendente={lote.isPending}
            onAdicionarEtiqueta={(tag) => rodarLote({ action: "tag", op: "add", tag })}
            onRemoverEtiqueta={(tag) => rodarLote({ action: "tag", op: "remove", tag })}
            onMudarResponsavel={
              podeMudarResponsavel
                ? (donoUserId) =>
                    rodarLote({ action: "carteira", dono_user_id: donoUserId, origem: "manual" })
                : undefined
            }
            onPreencherCampo={(chave, valor) => rodarLote({ action: "custom-field", chave, valor })}
            onLimpar={selecao.limpar}
          />
        )}
      </div>

      <PreviaDoContato contato={contatoEmPrevia} onFechar={() => setIdEmPrevia(null)} />
      <NewContactDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ImportContactsDialog open={importOpen} onOpenChange={setImportOpen} />
      <SyncPhoneContactsDialog open={syncOpen} onOpenChange={setSyncOpen} />
      <MergeDialog open={duplicadosOpen} onOpenChange={setDuplicadosOpen} />
    </div>
  );
}
