"use client";

/**
 * CASOS (base E, Etapa 6): o quadro por coluna e o caso aberto ao lado.
 *
 * Três colunas, pela situação que o banco já guarda: quem espera a equipe, quem
 * espera o cliente e o que já fechou. São as duas consultas que a tela sempre
 * fez (`abertos` e `fechados`), agora lado a lado em vez de uma por aba.
 *
 * No celular cabe uma coluna por vez: as abas do alto escolhem qual. No
 * computador as três aparecem juntas; ao abrir um caso, o quadro vira a lista
 * estreita da esquerda e o caso ocupa o resto.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCases, type CaseListItem } from "@/hooks/ai/useCases";
import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { STATUS_BADGE_VARIANT, STATUS_LABEL, tipoDeCasoLabel } from "@/lib/ai/case-copy";
import { CaretLeft, CheckCircle, Clock, Robot, WhatsappLogo } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { CaseDetail } from "./CaseDetail";

type Coluna = "voce" | "cliente" | "concluidos";

const COLUNAS: readonly Coluna[] = ["voce", "cliente", "concluidos"];

const TITULO_DA_COLUNA = {
  voce: "Aguardando você",
  cliente: "Aguardando o cliente",
  concluidos: "Concluídos",
} as const;

/**
 * O nome curto da aba no celular: com os nomes inteiros a terceira aba
 * ("Concluídos") ficava fora da tela e nada dizia que ela existia. O nome
 * inteiro segue sendo o nome acessível da aba (ver `TabsTrigger` abaixo).
 */
const ROTULO_CURTO_DA_COLUNA = {
  voce: "Com você",
  cliente: "Com o cliente",
  concluidos: "Concluídos",
} as const;

const VAZIO_DA_COLUNA = {
  voce: "Nenhum caso esperando você.",
  cliente: "Nenhum caso esperando o cliente.",
  concluidos: "Nenhum caso concluído.",
} as const;

/** O ícone do vazio de cada coluna: as três desenhadas do mesmo jeito. */
const ICONE_DO_VAZIO = {
  voce: Robot,
  cliente: Clock,
  concluidos: CheckCircle,
} as const;

function IconeDoVazio({ coluna }: { coluna: Coluna }) {
  const Icone = ICONE_DO_VAZIO[coluna];
  return <Icone size={20} aria-hidden className="text-muted-foreground" />;
}

/** A faixa de cor no alto de cada coluna: atenção, andamento e feito. */
const FAIXA_DA_COLUNA: Record<Coluna, string> = {
  voce: "bg-warning",
  cliente: "bg-accent-500",
  concluidos: "bg-success",
};

export function CaseList({
  heading,
  podeConfigurarAviso = false,
}: {
  /** O que fica acima do quadro: a fileira de links entre Casos e Alertas. */
  heading?: ReactNode;
  /** Quem administra vê, no cabeçalho, o caminho para o Aviso no WhatsApp. */
  podeConfigurarAviso?: boolean;
} = {}) {
  const t = useT();
  // No celular só uma coluna cabe: esta é a escolhida.
  const [coluna, setColuna] = useState<Coluna>("voce");
  // Deep link: o aviso "um atendimento espera decisão" na Central manda para cá
  // com o id do caso. Sem isto ele abriria o QUADRO, e quem clicou teria que
  // caçar de qual caso o aviso falava. Só o valor INICIAL: clicar num cartão
  // continua mandando, e a URL não vira estado a sincronizar.
  // `?.` porque o hook devolve null fora de um contexto de navegação (o que
  // acontece em teste e em render estático).
  const idDaUrl = useSearchParams()?.get("caso") ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(idDaUrl);
  const abertos = useCases("open");
  const fechados = useCases("resolved");
  const listRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const selectedTrigger = useRef<HTMLButtonElement | null>(null);
  const hasOpenedDetail = useRef(false);

  useEffect(() => {
    if (selectedId !== null) {
      hasOpenedDetail.current = true;
      if (window.matchMedia?.("(max-width: 767px)").matches)
        backRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!hasOpenedDetail.current) return;
    hasOpenedDetail.current = false;
    const target = selectedTrigger.current?.isConnected
      ? selectedTrigger.current
      : listRef.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
    target?.focus({ preventScroll: true });
  }, [selectedId]);

  const carregando = abertos.isLoading || fechados.isLoading;
  const casosAbertos = abertos.data?.cases ?? [];
  const casosFechados = fechados.data?.cases ?? [];
  // A situação decide a coluna, e não a consulta de onde o caso veio: um caso
  // que mudou entre uma leitura e outra não aparece em duas colunas.
  const porColuna: Record<Coluna, CaseListItem[]> = {
    voce: casosAbertos.filter((c) => c.status === "awaiting_human"),
    cliente: casosAbertos.filter((c) => c.status === "awaiting_lead"),
    concluidos: casosFechados.filter(
      (c) => c.status !== "awaiting_human" && c.status !== "awaiting_lead",
    ),
  };
  const semCasoNenhum = !carregando && COLUNAS.every((c) => porColuna[c].length === 0);
  const comCasoAberto = selectedId !== null;
  /** Liga cada aba do celular à coluna que ela mostra (`aria-controls`). */
  const idDasColunas = useId();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {podeConfigurarAviso ? (
        <NoCabecalho>
          <Button asChild variant="outline" className="max-md:size-11 max-md:px-0">
            <Link href="/app/ai/cases/avisos" aria-label={t("Aviso no WhatsApp")}>
              <WhatsappLogo size={18} aria-hidden />
              <span className="max-md:hidden">{t("Aviso no WhatsApp")}</span>
            </Link>
          </Button>
        </NoCabecalho>
      ) : null}

      {heading ? (
        <div className={cn("shrink-0", comCasoAberto && "hidden md:block")}>{heading}</div>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-4">
        <div
          ref={listRef}
          data-testid="case-list"
          data-carregado={carregando ? "nao" : "sim"}
          className={cn(
            "min-h-0 min-w-0 flex-col gap-3",
            comCasoAberto ? "hidden md:flex md:w-80 md:shrink-0 md:overflow-y-auto" : "flex flex-1",
          )}
        >
          {/* O quadro aparece mesmo sem caso nenhum, com as três colunas e o
              contador zero (desenho): o cartão único de "Nenhum caso aberto"
              sumia com o quadro e a pessoa não via onde o caso ia cair. A frase
              que ensina o que é um caso mora na primeira coluna. */}
          <>
            <Tabs
              value={coluna}
              onValueChange={(v) => setColuna(v as Coluna)}
              className="shrink-0 md:hidden"
            >
              <TabsList className="justify-start">
                {COLUNAS.map((c) => (
                  // `aria-controls` aponta para a coluna de verdade: sem painel do
                  // Radix na tela, o valor dele apontava para um id que não existe
                  // (o `aria-valid-attr-value` do axe). As props de quem chama
                  // vêm depois das do Radix e vencem.
                  <TabsTrigger
                    key={c}
                    value={c}
                    id={`${idDasColunas}-aba-${c}`}
                    aria-controls={`${idDasColunas}-coluna-${c}`}
                  >
                    {ROTULO_CURTO_DA_COLUNA[c] === TITULO_DA_COLUNA[c] ? (
                      t(TITULO_DA_COLUNA[c])
                    ) : (
                      <>
                        <span aria-hidden>{t(ROTULO_CURTO_DA_COLUNA[c])}</span>
                        <span className="sr-only">{t(TITULO_DA_COLUNA[c])}</span>
                      </>
                    )}
                    {carregando ? null : (
                      <span className="ml-1.5 tabular-nums">{porColuna[c].length}</span>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>

            <div
              className={cn(
                "flex min-h-0 flex-col gap-4",
                comCasoAberto
                  ? "md:shrink-0"
                  : "flex-1 md:grid md:grid-cols-3 md:grid-rows-[minmax(0,1fr)]",
                // Sem caso nenhum, as colunas têm a altura do que dizem: na
                // altura da tela eram 670px de cinza vazio.
                !comCasoAberto && semCasoNenhum && "md:items-start",
              )}
            >
              {COLUNAS.map((c) => (
                <section
                  key={c}
                  data-coluna={c}
                  id={`${idDasColunas}-coluna-${c}`}
                  // O painel da aba do celular. No computador as abas somem e as
                  // três colunas ficam à vista, cada uma com o próprio nome.
                  role="tabpanel"
                  aria-label={t(TITULO_DA_COLUNA[c])}
                  className={cn(
                    "min-h-0 flex-col md:flex md:overflow-hidden md:rounded-xl md:bg-neutro-bg",
                    c === coluna ? "flex max-md:flex-1" : "hidden",
                    comCasoAberto && "md:shrink-0",
                    semCasoNenhum && "md:min-h-48",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn("hidden h-1.5 shrink-0 md:block", FAIXA_DA_COLUNA[c])}
                  />
                  <header className="hidden shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-1 md:flex">
                    <h3 className="ds-titulo-de-cartao truncate">{t(TITULO_DA_COLUNA[c])}</h3>
                    {carregando ? null : (
                      <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-surface px-2 text-xs font-semibold tabular-nums shadow-xs">
                        {porColuna[c].length}
                      </span>
                    )}
                  </header>
                  {carregando ? (
                    <ul aria-busy className="flex flex-col gap-2 md:p-2">
                      <li className="ds-esqueleto h-[132px] rounded-xl" />
                      <li className="ds-esqueleto h-[132px] rounded-xl" />
                    </ul>
                  ) : porColuna[c].length === 0 ? (
                    // O mesmo bloco curto nas três colunas: ícone e uma linha.
                    // A primeira, com tudo vazio, ainda diz o que é um caso.
                    <div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
                      <IconeDoVazio coluna={c} />
                      {semCasoNenhum && c === "voce" ? (
                        <>
                          <p className="text-sm font-semibold text-foreground lg:text-[13px]">
                            {t("Nenhum caso aberto")}
                          </p>
                          <p className="text-sm text-muted-foreground lg:text-[13px]">
                            {t("Quando a IA precisar de você, aparece aqui.")}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-muted-foreground lg:text-[13px]">
                          {t(VAZIO_DA_COLUNA[c])}
                        </p>
                      )}
                    </div>
                  ) : (
                    <ul
                      className={cn(
                        "flex min-h-0 flex-col gap-2 max-md:-mx-1 max-md:px-1 max-md:pb-1 md:p-2",
                        !comCasoAberto && "overflow-y-auto",
                      )}
                    >
                      {porColuna[c].map((item) => (
                        <CaseRow
                          key={item.id}
                          item={item}
                          selected={item.id === selectedId}
                          onSelect={(trigger) => {
                            selectedTrigger.current = trigger;
                            setSelectedId(item.id);
                          }}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          </>
        </div>

        <div
          data-testid="case-detail"
          role="region"
          aria-label={t("Detalhes do caso")}
          className={cn("min-h-0 min-w-0 flex-1 flex-col gap-3", comCasoAberto ? "flex" : "hidden")}
        >
          {comCasoAberto ? (
            <Button
              ref={backRef}
              variant="ghost"
              className="h-11 shrink-0 self-start lg:h-9"
              onClick={() => setSelectedId(null)}
            >
              <CaretLeft size={18} aria-hidden />
              {t("Voltar aos casos")}
            </Button>
          ) : null}
          <CaseDetail caseId={selectedId} />
        </div>
      </div>
    </div>
  );
}

function CaseRow({
  item,
  selected,
  onSelect,
}: {
  item: CaseListItem;
  selected: boolean;
  onSelect: (trigger: HTMLButtonElement) => void;
}) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const when = formatDistanceToNowStrict(new Date(item.opened_at), {
    addSuffix: true,
    locale: localeDaData,
  });
  const nome = item.contact_name ?? t("Contato sem nome");
  const fechado = item.status !== "awaiting_human" && item.status !== "awaiting_lead";
  return (
    <li>
      <button
        type="button"
        onClick={(event) => onSelect(event.currentTarget)}
        aria-current={selected ? "true" : undefined}
        data-testid="case-item"
        className={cn(
          "flex w-full flex-col gap-2.5 rounded-xl bg-surface p-4 text-left shadow-sm",
          "transition-[background-color,box-shadow,scale] duration-fast ease-out hover:shadow-md active:scale-[0.99]",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
          selected && "bg-accent-soft",
        )}
      >
        <p className="line-clamp-2 text-[15px] leading-snug font-semibold lg:text-sm">
          {item.title}
        </p>
        <div className="flex min-w-0 items-center gap-3">
          <AvatarDoContato nome={nome} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{nome}</p>
            {/* O assunto é por onde a fila se tria: fica junto do nome. */}
            <p className="truncate text-xs text-muted-foreground">
              {t(tipoDeCasoLabel(item.kind))}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock size={14} aria-hidden />
            {when}
          </span>
          {fechado ? (
            <Badge variant={STATUS_BADGE_VARIANT[item.status]} className="whitespace-nowrap">
              {t(STATUS_LABEL[item.status])}
            </Badge>
          ) : null}
        </div>
      </button>
    </li>
  );
}
