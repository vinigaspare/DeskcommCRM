"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@/components/empty/EmptyState";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { ApiSuccess } from "@/lib/api/wrappers";
import { formatCents } from "@/lib/money";
import type { ProposalStatus } from "@/lib/propostas/tipos";
import { CaretRight, FileText, Plus } from "@/lib/ui/icons";

interface PropostaResumo {
  id: string;
  titulo: string;
  status: ProposalStatus;
  total_cents: number;
  moeda: string;
  numero: number | null;
  ano: number | null;
  versao: number;
  /** Data (`aaaa-mm-dd`) até quando a proposta vale. A rota já devolvia. */
  valid_until?: string | null;
  created_at: string;
  drafted_by_agent_id: string | null;
}

/** A ordem das situações no filtro: a do caminho de uma proposta. */
const ORDEM_DO_FILTRO: readonly ProposalStatus[] = [
  "rascunho",
  "enviando",
  "enviada",
  "aceita",
  "recusada",
  "vencida",
  "cancelada",
  "substituida",
];

/** A cor do selo de cada situação (DESIGN.md 4.4). */
const SELO_DA_SITUACAO: Record<ProposalStatus, NonNullable<BadgeProps["variant"]>> = {
  rascunho: "neutral",
  enviando: "info",
  enviada: "default",
  aceita: "success",
  recusada: "error",
  vencida: "warning",
  cancelada: "neutral",
  substituida: "neutral",
};

type Filtro = "todas" | ProposalStatus;

function aguardaRevisao(p: PropostaResumo): boolean {
  return p.status === "rascunho" && p.drafted_by_agent_id !== null;
}

/** Rascunho da IA primeiro — é o que espera uma decisão; o resto na ordem da rota (mais novo primeiro). */
function ordenarParaRevisao(lista: PropostaResumo[]): PropostaResumo[] {
  return [...lista.filter(aguardaRevisao), ...lista.filter((p) => !aguardaRevisao(p))];
}

/**
 * `aaaa-mm-dd` vira `dd/mm/aaaa` pelo texto, sem passar por `Date`: a validade
 * é um dia de calendário, e convertê-la para instante faria o dia mudar com o
 * fuso de quem olha.
 */
function diaDaValidade(valor: string | null | undefined): string | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ?? "");
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : null;
}

export function ProposalsClient({ podeCriar }: { podeCriar: boolean }) {
  const t = useT();
  const statusLabels: Record<ProposalStatus, string> = {
    rascunho: t("Rascunho"),
    enviando: t("Enviando"),
    enviada: t("Enviada"),
    aceita: t("Aceita"),
    recusada: t("Recusada"),
    vencida: t("Vencida"),
    cancelada: t("Cancelada"),
    substituida: t("Substituída"),
  };
  const [propostas, setPropostas] = useState<PropostaResumo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [filtro, setFiltro] = useState<Filtro>("todas");

  useEffect(() => {
    const controller = new AbortController();

    apiClient
      .get<ApiSuccess<PropostaResumo[]>>("/api/v1/proposals", {
        signal: controller.signal,
      })
      .then((res) => {
        if (!controller.signal.aborted) setPropostas(ordenarParaRevisao(res.data));
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setErro(true);
        showApiError(error);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCarregando(false);
      });

    return () => controller.abort();
  }, [tentativa]);

  // O filtro por situação é um recorte do que a rota já trouxe, e os números ao
  // lado são a contagem dessa mesma lista. Situação sem proposta não vira opção.
  const quantas = (status: ProposalStatus) => propostas.filter((p) => p.status === status).length;
  const situacoes = ORDEM_DO_FILTRO.filter((status) => quantas(status) > 0);
  const filtroValido: Filtro = filtro !== "todas" && situacoes.includes(filtro) ? filtro : "todas";
  const visiveis =
    filtroValido === "todas" ? propostas : propostas.filter((p) => p.status === filtroValido);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
      {/* O título da tela ("Clientes") e as abas são do cabeçalho da casca; este
          nomeia a região. */}
      <h2 className="sr-only">{t("Propostas")}</h2>

      {podeCriar ? (
        <NoCabecalho>
          <Button asChild className="max-md:w-11 max-md:px-0">
            <Link href="/app/proposals/novo">
              <Plus weight="bold" aria-hidden />{" "}
              <span className="max-md:sr-only">{t("Nova proposta")}</span>
            </Link>
          </Button>
        </NoCabecalho>
      ) : null}

      {carregando ? (
        // O esqueleto tem a altura do que chega: o filtro e cinco linhas.
        <div role="status" aria-busy className="flex flex-col gap-4">
          <span className="sr-only">{t("Carregando…")}</span>
          <div aria-hidden className="ds-esqueleto h-[52px] w-72 max-w-full rounded-full lg:h-11" />
          <ul
            aria-hidden
            className="flex flex-col gap-2 md:gap-0 md:overflow-hidden md:rounded-xl md:bg-surface md:shadow-sm"
          >
            {Array.from({ length: 5 }, (_, i) => (
              <li
                key={i}
                className="flex h-[124px] items-center gap-4 rounded-xl bg-surface px-4 shadow-sm md:h-[76px] md:rounded-none md:border-b md:border-border md:px-5 md:shadow-none md:last:border-b-0"
              >
                <span className="ds-esqueleto hidden h-3 w-24 rounded-full md:block" />
                <span className="flex-1 space-y-2">
                  <span className="ds-esqueleto block h-3 w-2/5 rounded-full" />
                  <span className="ds-esqueleto block h-3 w-1/4 rounded-full" />
                </span>
                <span className="ds-esqueleto h-3 w-20 rounded-full" />
              </li>
            ))}
          </ul>
        </div>
      ) : erro ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-xl bg-surface px-4 py-12 text-center shadow-sm"
        >
          <p className="text-[15px] leading-snug text-foreground lg:text-sm">
            {t("Falha ao listar propostas.")}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setErro(false);
              setCarregando(true);
              setTentativa((atual) => atual + 1);
            }}
          >
            {t("Tentar novamente")}
          </Button>
        </div>
      ) : propostas.length === 0 ? (
        <div className="rounded-xl bg-surface shadow-sm">
          <EmptyState
            icon={FileText}
            headline={t("Nenhuma proposta cadastrada ainda.")}
            primary={
              podeCriar ? { label: t("Nova proposta"), href: "/app/proposals/novo" } : undefined
            }
          />
        </div>
      ) : (
        <>
          <ControleSegmentado
            rotulo={t("Filtrar por situação")}
            valor={filtroValido}
            onMudar={setFiltro}
            opcoes={[
              { id: "todas" as Filtro, rotulo: t("Todas"), contador: propostas.length },
              ...situacoes.map((status) => ({
                id: status as Filtro,
                rotulo: statusLabels[status],
                contador: quantas(status),
              })),
            ]}
            className="self-start"
          />

          {/* No celular cada proposta é um cartão; a partir de `md` as linhas
              moram num cartão só, com um separador fino entre elas. */}
          <ul
            className="flex flex-col gap-2 md:gap-0 md:overflow-hidden md:rounded-xl md:bg-surface md:shadow-sm"
            data-testid="lista-de-propostas"
          >
            {visiveis.map((p) => {
              const validade = diaDaValidade(p.valid_until);
              const temNumero = p.numero !== null && p.ano !== null;
              return (
                <li
                  key={p.id}
                  className="relative flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-surface px-4 py-3 shadow-sm transition-colors duration-fast hover:bg-surface-elevated/60 md:flex-nowrap md:gap-x-4 md:rounded-none md:border-b md:border-border md:px-5 md:py-4 md:shadow-none md:last:border-b-0"
                >
                  {/* Proposta sem número (rascunho) fica sem nada nesta coluna:
                      o selo à direita já diz que é rascunho. */}
                  <span
                    className={
                      temNumero
                        ? "basis-full text-[13px] whitespace-nowrap text-muted-foreground tabular-nums md:w-36 md:shrink-0 md:basis-auto"
                        : "hidden md:block md:w-36 md:shrink-0"
                    }
                  >
                    {temNumero
                      ? `${String(p.numero).padStart(4, "0")}/${p.ano} v${p.versao}`
                      : null}
                  </span>
                  <div className="min-w-0 flex-1">
                    {/* O `::after` estica o link pela linha inteira. */}
                    <Link
                      href={`/app/proposals/${p.id}`}
                      className="text-[15px] leading-snug font-semibold text-foreground after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset max-md:flex max-md:min-h-11 max-md:items-center md:after:rounded-none lg:text-sm"
                    >
                      {p.titulo}
                    </Link>
                    {validade ? (
                      <p className="text-[13px] leading-snug text-muted-foreground">
                        {t("Válida até")} {validade}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-[15px] whitespace-nowrap text-foreground tabular-nums md:w-32 md:text-[15px]">
                    {formatCents(p.total_cents, p.moeda)}
                  </span>
                  <span className="flex shrink-0 max-md:order-last max-md:basis-full max-md:justify-end md:w-40">
                    {aguardaRevisao(p) ? (
                      <Badge variant="warning">{t("Aguardando revisão")}</Badge>
                    ) : (
                      <Badge variant={SELO_DA_SITUACAO[p.status]}>{statusLabels[p.status]}</Badge>
                    )}
                  </span>
                  <CaretRight aria-hidden className="size-4 shrink-0 text-neutral-400" />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
