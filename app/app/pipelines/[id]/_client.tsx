"use client";
import { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/hooks/i18n/useT";
import { useBoard } from "@/hooks/kanban/useBoard";

function formatError(err: unknown, t: (texto: string) => string): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const obj = err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
    if (typeof obj.message === "string") {
      const code = typeof obj.code === "string" ? ` [${obj.code}]` : "";
      return `${obj.message}${code}`;
    }
    try {
      return JSON.stringify(err);
    } catch {
      return t("Erro desconhecido");
    }
  }
  return String(err);
}
import Link from "next/link";
import { EsqueletoDoQuadro } from "@/components/kanban/EsqueletoDoQuadro";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";
import { CalendarioDoFunil } from "@/components/kanban/CalendarioDoFunil";
import { ListaDoFunil } from "@/components/kanban/ListaDoFunil";
import { FilterBar } from "@/components/kanban/FilterBar";
import { CamposDoCartao } from "@/components/kanban/CamposDoCartao";
import { BulkActionBar } from "@/components/kanban/BulkActionBar";
import { NewLeadDialog } from "@/components/kanban/NewLeadDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { CalendarBlank, Gear, Kanban, List, Plus } from "@/lib/ui/icons";
import { resumoDoFunil } from "@/lib/nautilus/funil";
import { formatSomaPorMoeda, formatValorDoNegocio, MOEDA_PADRAO, somaPorMoeda } from "@/lib/money";
import type { LeadFilters } from "@/lib/kanban/filters";
import { filtersFromParams, filtersToParams } from "@/lib/kanban/filters";
import { totaisDoQuadro } from "@/lib/kanban/quadro-por-etapa";
import type { Pipeline, Stage } from "@/lib/kanban/types";
import { ROLE_RANK, type Role } from "@/lib/auth/types";
import { cn } from "@/lib/utils";
import { ResumoDoFunil } from "@/components/nautilus/ResumoDoFunil";

/**
 * AS TRÊS VISÕES DO FUNIL (#2770, #3172).
 *
 * Quadro é o padrão — é o que todo mundo já conhece, e a aba nova não pode
 * sequestrar a tela de quem só quer mover card.
 */
type Visao = "quadro" | "calendario" | "lista";

/**
 * A VISÃO PEDIDA NA URL (#3172, item 4 do CR).
 *
 * `?visao=lista` é a forma de chegar na Lista SEM passar pelo quadro: o link
 * colado no chat, o favorito do navegador, o F5. Sem isso, a única porta para
 * a aba seria a leitura cara que ela existe para não pagar.
 *
 * Valor fora das três cai no quadro, como um `modo` de etiqueta fora dos dois
 * cai no `e` (`lib/kanban/filters.ts`): a URL é deep-link, e um parâmetro colado
 * à mão não derruba a tela.
 */
function visaoDoParam(bruto: string | null): Visao {
  return bruto === "lista" || bruto === "calendario" ? bruto : "quadro";
}

/**
 * BASE E (Etapa 4): a lista de funis saiu do menu e virou destino do seletor.
 * `/app/kanban` sozinho leva ao quadro do funil padrão; com `?gerenciar=1` ele
 * mostra a lista onde se cria, renomeia, reordena, arquiva e importa.
 */
const GERENCIAR_FUNIS = "/app/kanban?gerenciar=1";
/** O valor da opção "Gerenciar funis" no seletor. Não é id de funil nenhum. */
const OPCAO_GERENCIAR = "__gerenciar__";

/**
 * A largura do seletor de funil na faixa. No celular a base desconta o botão
 * "Filtros" ao lado dele (44px) e o vão de 8px: a linha de cima fica cheia e
 * as visões descem sempre. No computador, o nome inteiro até 14rem.
 */
const SELETOR_NA_FAIXA = "max-sm:basis-[calc(100%-3.25rem)] sm:w-auto sm:max-w-56";

/**
 * ONDE O SELETOR APARECE (lote 4 da revisão visual). O desenho o põe no
 * cabeçalho, ao lado de "Novo negócio", como pílula de vidro "Funil: Pacientes".
 * Ele só cabe ali quando as abas de Clientes não precisam rolar, e a conta é
 * esta, em px de CSS: menu largo 252 (228 + 24 de margem) + cabeçalho 48 de
 * respiro + título 121 + vãos 32 + abas 503 + seletor até 224 (`max-w-56`) + 8
 * + "Novo negócio" 152 = 1340. A 1280 (`xl`) faltam até 60 px e as abas rolam;
 * 1400 deixa folga para a fonte de fora da Apple, um pouco mais larga.
 *
 * Abaixo disso o seletor fica no começo da faixa do quadro, como antes. É o
 * mesmo componente desenhado nos dois lugares; o CSS mostra um ou outro, e o
 * estado (o funil aberto) é da URL, não de quem desenha.
 */
const SO_NO_CABECALHO = "hidden min-[1400px]:contents";
const SO_NA_FAIXA = "contents min-[1400px]:hidden";

/**
 * O seletor de funil. Com vários funis, lista os vivos e, no fim, "Gerenciar
 * funis" (a lista onde se cria, renomeia e arquiva). Trocar zera a query
 * string: filtro de um funil aplicado no outro é resultado fantasma. Com um
 * funil só não há o que trocar, e o que fica é o caminho para a lista.
 *
 * "Funil:" na frente no cabeçalho (como o desenho) e no celular, onde ele é uma
 * linha sozinho; na faixa do computador ele fica logo abaixo da aba "Funil" e o
 * prefixo seria repetição.
 */
function SeletorDeFunil({
  onde,
  pipelineId,
  nomeAtual,
  funis,
}: {
  onde: "cabecalho" | "faixa";
  pipelineId: string;
  nomeAtual: string;
  funis: Array<{ id: string; name: string }>;
}) {
  const t = useT();
  const router = useRouter();
  const noCabecalho = onde === "cabecalho";
  // No cabeçalho a pílula tem a altura do botão principal ao lado (40px).
  const forma = noCabecalho ? "h-10 w-auto max-w-56 shrink-0" : cn("h-11 lg:h-9", SELETOR_NA_FAIXA);
  const prefixo = (
    <span
      aria-hidden
      className={cn("shrink-0 font-normal text-muted-foreground", !noCabecalho && "sm:hidden")}
    >
      {t("Funil")}:
    </span>
  );
  if (funis.length <= 1) {
    return (
      <Link
        href={GERENCIAR_FUNIS}
        prefetch={false}
        data-testid="gerenciar-funis"
        data-onde={onde}
        className={cn(
          "ds-vidro inline-flex min-w-0 items-center gap-2 rounded-full px-4 text-[15px] font-medium text-foreground [--vidro-sombra:var(--shadow-xs)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:text-sm",
          forma,
        )}
      >
        {prefixo}
        <span className="min-w-0 flex-1 truncate">{nomeAtual}</span>
        <Gear size={16} aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="sr-only">{t("Gerenciar funis")}</span>
      </Link>
    );
  }
  return (
    <Select
      value={funis.some((f) => f.id === pipelineId) ? pipelineId : undefined}
      onValueChange={(id) => {
        if (id === OPCAO_GERENCIAR) router.push(GERENCIAR_FUNIS);
        else if (id !== pipelineId) router.push(`/app/pipelines/${id}`);
      }}
    >
      <SelectTrigger
        aria-label={`${t("Trocar de funil")}: ${nomeAtual}`}
        data-testid="trocar-funil"
        data-onde={onde}
        className={cn(
          "ds-vidro min-w-0 justify-start gap-2 rounded-full px-4 text-[15px] font-medium [--vidro-sombra:var(--shadow-xs)] focus:ring-2 focus:ring-ring lg:text-sm [&>span]:truncate",
          forma,
        )}
      >
        {prefixo}
        <SelectValue placeholder={nomeAtual} />
        <span aria-hidden className={cn("flex-1", noCabecalho ? "hidden" : "sm:hidden")} />
      </SelectTrigger>
      <SelectContent>
        {funis.map((f) => (
          <SelectItem key={f.id} value={f.id} data-testid={`trocar-funil-opcao-${f.id}`}>
            {f.name}
          </SelectItem>
        ))}
        <SelectSeparator />
        <SelectItem value={OPCAO_GERENCIAR} data-testid="trocar-funil-gerenciar">
          {t("Gerenciar funis")}
        </SelectItem>
      </SelectContent>
    </Select>
  );
}

/** As três visões, na ordem do controle. */
const VISOES = [
  { id: "quadro", icone: Kanban },
  { id: "lista", icone: List },
  { id: "calendario", icone: CalendarBlank },
] as const;

export function PipelinePageClient({
  pipelineId,
  initialName,
  role,
  funis,
  funilInicial,
  etapasIniciais,
}: {
  pipelineId: string;
  initialName: string;
  role: Role;
  /**
   * Os funis vivos da organização (`id` + `name`, na ordem da lista) — a MESMA
   * partição da tela de Funis. É o que alimenta o seletor de troca rápida do
   * cabeçalho; sem ele o quadro não sabe que existem outros funis.
   */
  funis: Array<{ id: string; name: string }>;
  /**
   * O FUNIL, da leitura leve — `crm_pipelines` menos os negócios (#3172, item 4
   * do CR). É dele que a aba Lista tira o `settings` da ficha e o vocabulário,
   * sem depender do quadro: um funil com milhares de negócios não pode ter a
   * lista refém da leitura que estoura o `statement_timeout`.
   */
  funilInicial: Pipeline;
  /** As etapas vivas, na mesma leitura leve — a lista mostra o nome de cada uma. */
  etapasIniciais: Stage[];
}) {
  const t = useT();
  /**
   * A VISÃO DO FUNIL (#2770, #3172, item 4 do CR).
   *
   * Nasce na URL (`?visao=`) e continua sendo OLHAR MOMENTÂNEO: trocar de aba
   * não é navegar, e o quadro volta no lugar onde ficou. O que mudou com o item
   * 4 é que ela passou a ser DIZÍVEL — o endereço da lista é compartilhável e
   * sobrevive ao F5 —, e é por ele que se chega na aba sem passar pelo quadro.
   *
   * `lista` é a terceira aba (#3172): uma linha por negócio, paginada no banco
   * pela rota `…/leads`. Ela NÃO reaproveita a lista que o quadro já leu — é
   * justamente o funil grande, que não cabe numa leitura só, que ela existe
   * para atender.
   */
  const searchParams = useSearchParams();
  const visaoDaUrl = visaoDoParam(searchParams.get("visao"));
  const [visao, setVisao] = useState<Visao>(visaoDaUrl);
  /**
   * O ajuste de estado no RENDER quando a URL muda — o mesmo padrão que o
   * `NewLeadDialog` usa para o contato dele. Um link para o MESMO funil com
   * `?visao=lista` é navegação de cliente: o componente não desmonta, o
   * `useState` inicial não roda de novo, e sem esta comparação a URL diria
   * "lista" enquanto a tela mostrasse o quadro — uma mentira com cara de link
   * quebrado. Em `useEffect` seria um render a mais com a tela errada na tela.
   */
  const [visaoDaUrlAnterior, setVisaoDaUrlAnterior] = useState(visaoDaUrl);
  if (visaoDaUrl !== visaoDaUrlAnterior) {
    setVisaoDaUrlAnterior(visaoDaUrl);
    setVisao(visaoDaUrl);
  }
  /**
   * ⚠️ A LEITURA CARA SÓ QUANDO ELA É A RESPOSTA (#3172, item 4 do CR).
   *
   * O quadro monta todas as colunas (uma página de cada, com os totais do
   * funil inteiro contados no banco); a Lista lê só a página dela. Com a Lista
   * aberta, `enabled: false` desliga a consulta do quadro — e com ela o canal
   * de realtime e a rede de segurança —, e o que a tela paga é a página da
   * rota `…/leads` mais as duas consultas leves do server component.
   *
   * Quadro e Calendário olham o mesmo funil e a MESMA barra. Quem filtra é o
   * banco, sobre o funil inteiro (migration 9976): o quadro vem por coluna, com
   * o total exato de cada uma, e o Calendário com um teto único que ele diz.
   */
  const filters = useMemo(() => filtersFromParams(searchParams), [searchParams]);
  const {
    data,
    isLoading,
    error,
    pulses,
    realtimeStatus,
    seguranca,
    carregarMais,
    carregandoEtapas,
  } = useBoard(pipelineId, searchParams.get("lead"), {
    enabled: visao !== "lista",
    filtros: filters,
    visao: visao === "calendario" ? "calendario" : "quadro",
  });
  const router = useRouter();
  const pathname = usePathname();
  const setFilters = useCallback(
    (next: LeadFilters) => {
      const p = new URLSearchParams(filtersToParams(next));
      /**
       * A VISÃO ATRAVESSA A REESCRITA DO FILTRO: ela mora na mesma query string,
       * e `filtersToParams` monta a string do zero. Digitar na busca com a
       * Lista aberta apagaria o `?visao=lista` — e o ajuste do render lá em
       * cima leria isso como "pediram o quadro", devolvendo o quadro no meio da
       * digitação.
       */
      const visaoPedida = searchParams.get("visao");
      if (visaoPedida) p.set("visao", visaoPedida);
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );
  /**
   * Trocar de visão ESCREVE na URL (#3172, item 4 do CR): é o que faz o
   * endereço da Lista ser compartilhável e sobreviver ao F5. O quadro é o
   * padrão e não ganha parâmetro — link antigo não muda de significado.
   *
   * Os DEMAIS parâmetros ficam onde estão: trocar de visão não é reescrever a
   * consulta (o filtro e o `?lead=` seguem valendo quando se volta ao quadro).
   */
  const mudarVisao = useCallback(
    (proxima: Visao) => {
      setVisao(proxima);
      const p = new URLSearchParams(searchParams.toString());
      if (proxima === "quadro") p.delete("visao");
      else p.set("visao", proxima);
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [newOpen, setNewOpen] = useState(false);
  // A etapa em que o diálogo nasce: `null` pelo botão do cabeçalho (primeira
  // etapa aberta, como sempre), o id da coluna pelo "Adicionar" do pé dela.
  const [etapaDoNovo, setEtapaDoNovo] = useState<string | null>(null);
  const abrirNovo = useCallback((etapa: string | null) => {
    setEtapaDoNovo(etapa);
    setNewOpen(true);
  }, []);

  /**
   * Os negócios que a tela desenha JÁ vêm filtrados do banco (a barra inteira,
   * motivo e categoria da perda inclusive, sobre o funil inteiro). Filtrar de
   * novo aqui, em memória, seria filtrar a PÁGINA — e era isso que errava.
   */
  const filteredLeads = data?.leads ?? [];
  // NÃO é a conta do FilterBar: o seletor de filtro lista as três caixas
  // (`marcadoresDoCard`: negócio, contato e conversa), e esta lista, a da tag em
  // lote, só `lead.tags` — é lá que a ação em lote grava (#852). O `useMemo` é o
  // mesmo cuidado de lá: solta no corpo, a conta roda em toda renderização
  // e devolve um array NOVO a cada vez. E esta página re-renderiza a cada tecla
  // da busca (o debounce do FilterBar mexe na query string) e a cada mudança de
  // seleção de card.
  const tagsDoQuadro = useMemo(
    () => [...new Set((data?.leads ?? []).flatMap((l) => l.tags))].sort(),
    [data?.leads],
  );
  const nomeAtual = data?.pipeline.name ?? initialName;
  /**
   * O RESUMO DA FAIXA: quantos negócios o FILTRO alcança e quanto somam. Vem da
   * soma das colunas que o banco contou (o funil inteiro, não a página), e a
   * soma é por moeda, como no total de cada coluna (`StageColumn`): nunca se
   * somam moedas diferentes. Sem `colunas` (resposta antiga), a conta é a da
   * lista carregada, como era.
   */
  const doQuadro = data?.colunas ? totaisDoQuadro(data.colunas) : null;
  const totaisDaTela =
    doQuadro?.totais ??
    somaPorMoeda(
      filteredLeads,
      (l) => l.value_cents,
      (l) => l.currency ?? MOEDA_PADRAO,
    );
  // A Lista pagina no banco e não sabe o total: ali o resumo não aparece, em
  // vez de mostrar a conta de um quadro que nem foi lido.
  const resumo =
    data && visao !== "lista"
      ? {
          quantos: doQuadro?.quantos ?? filteredLeads.length,
          soma: [...totaisDaTela.values()].some((cents) => cents > 0)
            ? // Soma redonda sem ",00", como o total de cada coluna.
              formatSomaPorMoeda(totaisDaTela, (cents, moeda) =>
                formatValorDoNegocio(cents, moeda, { semCentavos: cents % 100 === 0 }),
              )
            : null,
        }
      : null;
  // Se há negócio parado, o resumo da faixa vem com o triângulo de atenção: é
  // o que a faixa bege de largura inteira dizia antes de virar este botão.
  const temParado = useMemo(
    () =>
      data
        ? data.resumo
          ? data.resumo.parados > 0
          : resumoDoFunil(data.leads, data.stages, new Date()).parados > 0
        : false,
    [data],
  );

  return (
    <div
      // O QUADRO CABE NA TELA. A página rolava com a janela: o quadro media o
      // que media a coluna mais comprida, e a barra de rolagem horizontal ficava
      // no pé dele — com uma etapa cheia, era preciso descer até o fim para
      // conseguir andar para o lado, e no caminho o nome da etapa sumia do alto.
      // Com a altura da área visível (100dvh menos a barra do topo, h-14, e o
      // padding do <main>), quem rola é o quadro: a barra horizontal fica sempre
      // no pé da tela e o cabeçalho de cada etapa fica preso em cima. O piso de
      // 27rem é para tela baixa demais, onde a página volta a rolar. Era 28rem
      // com as abas de 48px; o cabeçalho da área da base E mede 64px, e o piso
      // desceu os mesmos 16px para a janela de 600px de altura seguir cabendo
      // (600 - 56 - 64 - 24 - 24 = 432px = 27rem).
      //
      // ⚠️ A PARCELA DE BAIXO VEM DO CONTRATO, e era um `3rem` literal.
      //
      // Aquele literal era a segunda metade do `p-6` do `<main>` escrita à mão,
      // e ela não sabia de nenhuma peça fixa no rodapé. Com a barra de abas do
      // celular (`BarraInferiorNova` em `components/nautilus/MenuNovo.tsx`, 56px mais a área segura),
      // o quadro media 48px a mais do que tinha e o fim dele — justamente onde
      // mora a barra de rolagem horizontal, a razão desta linha existir —
      // passava a correr POR BAIXO das abas.
      //
      // `max(var(--space-6), var(--rodape-ocupado, 0px))` é a mesma fórmula do
      // `components/inbox/InboxLayout.tsx`, e é o que o gate
      // `tests/unit/altura-fixa-le-a-reserva-do-rodape.test.ts` cobra: altura
      // fixa não desconta número próprio, lê a reserva.
      className="flex h-[calc(100dvh-var(--faixas-de-cima,0px)-3.5rem-var(--abas-do-grupo,0px)-var(--space-6)-max(var(--space-6),var(--rodape-ocupado,0px)))] min-h-[27rem] flex-col gap-3"
      // OBSERVÁVEL de propósito, e é a razão de existir desta linha: "a
      // assinatura morreu" e "nada aconteceu" produzem o MESMO silêncio na
      // tela, e sem este valor nem o produto nem o teste conseguem separar as
      // duas famílias de causa. Com ele, quem investiga olha DURANTE a rodada
      // que falha: `subscribed` manda procurar a montante (entrega, filtro, ou
      // o evento nunca saiu); `channel_error`/`timed_out`/`closed` já é a
      // resposta.
      //
      // Ainda NÃO religa — religar é desenho e merece bloco próprio. Isto aqui
      // é só parar de descartar o que já era calculado.
      data-realtime-status={realtimeStatus.toLowerCase()}
      // A rede de segurança fica OBSERVÁVEL pelo mesmo motivo do status do
      // canal: "a entrega morreu" e "nada aconteceu" têm a mesma aparência, que
      // é silêncio. Aqui o número de divergências é a diferença entre os dois —
      // e é o sinal que faltava para uma verificação poder APROVAR, e não só
      // reprovar.
      data-refetch-divergencias={seguranca.divergencias}
      data-refetch-em={seguranca.ultimaVerificacao ?? ""}
    >
      {/*
        O TÍTULO DA TELA É DA CASCA ("Clientes", com as abas). O nome do funil
        continua sendo um título para leitor de tela, e o que se vê dele é o
        seletor logo abaixo.
      */}
      <h2 className="sr-only">{nomeAtual}</h2>
      {/* O botão principal da tela mora no cabeçalho da casca. O portão do
          diálogo é a EXISTÊNCIA DE ETAPA, não a de quadro: numa tela aberta
          direto na Lista (#3172, item 4 do CR) não há quadro, e um botão
          apagado ao lado de uma lista que abriu seria dizer que a aba não
          funciona. As etapas vêm da leitura leve. No celular fica só o ícone;
          o nome continua valendo para leitor de tela.
          O seletor de funil entra antes dele em tela larga (`SO_NO_CABECALHO`). */}
      <NoCabecalho>
        <div className={SO_NO_CABECALHO} data-testid="seletor-no-cabecalho">
          <SeletorDeFunil
            onde="cabecalho"
            pipelineId={pipelineId}
            nomeAtual={nomeAtual}
            funis={funis}
          />
        </div>
        <Button
          onClick={() => abrirNovo(null)}
          disabled={etapasIniciais.length === 0}
          className="shrink-0 max-md:w-11 max-md:px-0"
          data-testid="novo-negocio"
        >
          <Plus aria-hidden /> <span className="max-md:sr-only">{t("Novo negócio")}</span>
        </Button>
      </NoCabecalho>
      {/*
        A FAIXA DE CIMA DO QUADRO (base E), numa linha só no computador, como o
        desenho aprovado: o seletor de funil, as três visões, os filtros que
        cabem, o botão "Filtros" com o que não coube e "Visões". Quem decide o
        que cabe é o `FilterBar`, medindo.

        No celular são duas linhas: o seletor "Funil: Pacientes" com o botão
        "Filtros" ao lado, e embaixo as três visões com o botão das visões
        salvas. A base do seletor desconta o botão (44px) e o vão, para a linha
        de cima nunca receber as visões nem perder o botão.
      */}
      <div className="flex shrink-0 flex-wrap items-center gap-2" data-testid="faixa-do-funil">
        {/*
          O SELETOR DE FUNIL, abaixo de 1400px. Em tela larga ele mora no
          cabeçalho (`SO_NO_CABECALHO`, acima), como no desenho.
        */}
        <div className={SO_NA_FAIXA} data-testid="seletor-na-faixa">
          <SeletorDeFunil
            onde="faixa"
            pipelineId={pipelineId}
            nomeAtual={nomeAtual}
            funis={funis}
          />
        </div>
        {/*
          AS VISÕES DO FUNIL (#2770, #3172). As três olham o MESMO funil e não
          discordam sobre quem está nele. A troca passa por `mudarVisao` e não
          por `setVisao`: a visão é da URL (#3172, item 4 do CR), e é o endereço
          que faz a aba ser alcançável sem passar pelo quadro. No celular vão
          para a segunda linha (`order-last`).
        */}
        <div
          role="group"
          aria-label={t("Visão do funil")}
          className={cn(trilhoSegmentado, "shrink-0 max-sm:order-last")}
        >
          {VISOES.map((v) => {
            const Icone = v.icone;
            return (
              <button
                key={v.id}
                type="button"
                data-testid={`visao-${v.id}`}
                aria-pressed={visao === v.id}
                onClick={() => mudarVisao(v.id)}
                className={opcaoSegmentada(visao === v.id)}
              >
                <Icone size={16} aria-hidden className="max-sm:hidden" />
                {v.id === "quadro" ? t("Quadro") : v.id === "lista" ? t("Lista") : t("Calendário")}
              </button>
            );
          })}
        </div>
        {/*
          OS FILTROS NA MESMA LINHA (revisão de 18/11/2026, lotes 2 e 3). O
          resumo da tela ("133 negócios · R$ 148.300") entra como o último da
          fila: na linha quando sobra lugar, no painel "Filtros" quando não. Ele
          abre o resumo do funil (acúmulo na primeira etapa, sem valor, parados),
          que já foi faixa bege de largura inteira em cima do quadro.
        */}
        <FilterBar
          filters={filters}
          onChange={setFilters}
          leads={data?.leads ?? []}
          opcoes={data?.opcoes ?? null}
          settings={data?.pipeline.settings}
          resumo={
            resumo && data
              ? {
                  rotulo: `${resumo.quantos} ${resumo.quantos === 1 ? t("negócio") : t("negócios")}${resumo.soma ? ` · ${resumo.soma}` : ""}`,
                  atencao: temParado,
                  detalhe: (
                    <ResumoDoFunil stages={data.stages} leads={data.leads} resumo={data.resumo} />
                  ),
                }
              : null
          }
        />
        {/* Base E, lote 5: o painel "Campos do cartão" do desenho. Só no
            quadro: a Lista e o Calendário não desenham cartão. */}
        {visao === "quadro" ? (
          <CamposDoCartao pipelineId={pipelineId} className="max-sm:order-last" />
        ) : null}
      </div>
      {etapasIniciais.length > 0 && (
        <NewLeadDialog
          // A `key` remonta o formulário quando a etapa de partida muda: o
          // valor inicial dele é lido uma vez só.
          key={etapaDoNovo ?? "padrao"}
          etapaInicial={etapaDoNovo}
          open={newOpen}
          onOpenChange={setNewOpen}
          pipelineId={pipelineId}
          stages={data?.stages ?? etapasIniciais}
          // #1751: o quadro é a lista que o diálogo confere ANTES de criar —
          // é ela que faz o aviso de negócio duplicado existir sem rede. Quem
          // abre a tela DIRETO na Lista (#3172, item 4 do CR) não tem essa
          // lista, e quem avisa é o servidor (`meta.avisos`) — o mesmo caminho
          // de quem abre pelo Inbox, que também abre sem o quadro em mãos.
          leads={data?.leads ?? []}
          // #3038: os campos que a etapa exige são preenchidos no PRÓPRIO
          // formulário — a lista sai do `settings` que o quadro já tem em mãos.
          // Na Lista o quadro não carrega (#3172): o funil da leitura leve já
          // traz os `settings`, então o bloco de campos exigidos continua vivo.
          settings={data?.pipeline.settings ?? funilInicial.settings}
        />
      )}
      {visao === "lista" ? (
        /**
         * ⭐ A LISTA NÃO ESPERA O QUADRO (#3172, item 4 do CR) — e é por isso
         * que este ramo vem ANTES dos do quadro.
         *
         * Antes, os ramos de erro e de carregamento do quadro vinham primeiro: a
         * lista só aparecia depois que a leitura do funil INTEIRO terminasse —
         * e num funil com milhares de negócios ela é justamente a que estoura o
         * `statement_timeout`. A aba que existe para não pagar essa leitura
         * estava atrás dela.
         *
         * O que ela recebe vem da leitura LEVE (funil e etapas sem negócio
         * nenhum, do server component): nenhum `data` do quadro é consultado
         * aqui, e por isso o quadro pode estar carregando, ter falhado ou nem
         * ter sido pedido — a lista é a mesma. Também NÃO recebe
         * `filteredLeads`: ela pagina no banco, e filtrar em memória uma página
         * esconderia os negócios das seguintes. Recebe a ESCOLHA da barra
         * (`filters`), e a leva para a consulta (#3172, fatia 2 — ver o
         * cabeçalho de `ListaDoFunil`).
         */
        <ListaDoFunil
          pipelineId={pipelineId}
          pipeline={funilInicial}
          stages={etapasIniciais}
          filtros={filters}
        />
      ) : error ? (
        <Card role="alert" className="bg-error-bg p-4 text-sm text-error-fg shadow-none">
          {t("Não consegui carregar este funil:")} {formatError(error, t)}
        </Card>
      ) : isLoading || !data ? (
        // O esqueleto tem a forma do quadro e ocupa a altura que ele vai
        // ocupar: quando os negócios chegam, nada muda de lugar.
        <>
          <span className="sr-only" role="status">
            {t("Carregando…")}
          </span>
          <EsqueletoDoQuadro />
        </>
      ) : visao === "calendario" ? (
        // A MESMA barra do quadro, filtrada no banco: as duas abas olham o mesmo
        // funil. O Calendário não pagina por coluna; ele recebe um teto único
        // (`TETO_DO_CALENDARIO`) e diz quando o filtro alcança mais que isso.
        <CalendarioDoFunil
          pipelineId={pipelineId}
          pipeline={data.pipeline}
          stages={data.stages}
          leads={filteredLeads}
          totalNoFiltro={doQuadro?.quantos}
        />
      ) : (
        <KanbanBoard
          pipelineId={pipelineId}
          stages={data.stages}
          leads={filteredLeads}
          pulses={pulses}
          pipeline={data.pipeline}
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          leadInicial={searchParams.get("lead")}
          podeRenomearEtapa={ROLE_RANK[role] >= ROLE_RANK.manager}
          onAdicionarNaEtapa={abrirNovo}
          colunas={data.colunas}
          leadForaDoQuadro={data.lead_pedido ?? null}
          onCarregarMais={carregarMais}
          carregandoEtapas={carregandoEtapas}
        />
      )}
      <BulkActionBar
        selectedIds={selectedIds}
        stages={data?.stages ?? []}
        pipelineId={pipelineId}
        vocabulary={data?.pipeline.vocabulary ?? null}
        tagsExistentes={tagsDoQuadro}
        onClear={() => setSelectedIds([])}
      />
    </div>
  );
}
