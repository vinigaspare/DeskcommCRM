"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

/**
 * A tela de execuções de IA.
 *
 * Abre pelo RESUMO, não pela lista. A pergunta que traz alguém aqui é "está
 * tudo bem?", e obrigar a ler cem linhas para descobrir isso é como um painel
 * de log para de ser aberto. A lista completa fica logo abaixo, para quem já
 * sabe o que procura.
 *
 * Cada falha mostra três coisas, nesta ordem: o que o CLIENTE viu acontecer, o
 * que fazer a respeito, e só então a mensagem crua do provedor. A ordem é a
 * decisão de desenho mais importante aqui — invertê-la faz a tela abrir com
 * jargão e devolve ao operador o trabalho de adivinhação que ela veio acabar.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";
import { PROVEDOR_DO_JEV } from "@/lib/ai/decisao/credencial";
import { CaretDown, CaretRight, Check, CheckCircle, ListChecks, Warning } from "@/lib/ui/icons";

import { FileiraDoAcompanhar } from "@/app/app/ai/acompanhar/_fileira";
import { agruparPorTipo, type Execucao } from "./agrupar-por-tipo";
import { RoteamentoResultados } from "./RoteamentoResultados";

/**
 * O MESMO formato da tela de Uso — as duas leem `llm_calls.cost_cents`, que é
 * centavo de DÓLAR (`pricing.ts` cota o provedor em USD).
 */
const usd = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "USD",
  // 6 casas porque uma execução isolada custa fração de centavo, e arredondar
  // mostraria "US$ 0,00" — o zero que não é zero. Com 4, era o caso de TODA
  // medição do Jev (~US$ 0,000016); o cartão dele já usava 6.
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

interface Resumo {
  total: number;
  erros: number;
  porCodigo: Array<{ codigo: string; quantas: number; oQueFazer: string | null }>;
}

export function ExecucoesDeIa() {
  const tagDoIdioma = useTagDeIdioma();
  const t = useT();
  const [execucoes, setExecucoes] = useState<Execucao[] | null>(null);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [soErros, setSoErros] = useState(false);
  // O agrupamento é só arrumação do que já veio: não muda o pedido à rota.
  // Abre agrupada por tipo, como no desenho: a faixa de cada tipo já diz
  // quantas rodaram e quantas falharam antes de a pessoa abrir as linhas.
  const [agrupar, setAgrupar] = useState<"sem" | "tipo">("tipo");
  const [fechados, setFechados] = useState<ReadonlySet<string>>(new Set());
  const alternarGrupo = (purpose: string) =>
    setFechados((antes) => {
      const depois = new Set(antes);
      if (depois.has(purpose)) depois.delete(purpose);
      else depois.add(purpose);
      return depois;
    });
  // O provedor mora na URL, e não em estado: é por ela que o cartão do Jev
  // traz a pessoa já filtrada ("Ver as decisões do Jev").
  const router = useRouter();
  const pathname = usePathname();
  const parametros = useSearchParams();
  const provider = parametros.get("provider");
  const abaRoteamento = parametros.get("tab") === "roteamento";
  const soOJev = provider === PROVEDOR_DO_JEV;

  const carregar = useCallback(async () => {
    // Mesmo tratamento do painel de provedores, e pela mesma razão medida lá:
    // sem ele, uma resposta não-JSON prende a tela em "Carregando…" sem nada
    // explicando — a falha muda que estas telas existem para acabar.
    try {
      const busca = new URLSearchParams();
      if (soErros) busca.set("status", "erro");
      if (provider) busca.set("provider", provider);
      const res = await fetch(`/api/v1/ai/runs${busca.toString() ? `?${busca}` : ""}`);
      const texto = await res.text();
      let json: { data?: { execucoes: Execucao[]; resumo: Resumo }; error?: { message?: string } };
      try {
        json = JSON.parse(texto);
      } catch {
        setErro(`${t("resposta inesperada do servidor")} (${res.status}): ${texto.slice(0, 200)}`);
        return;
      }
      if (!res.ok) {
        setErro(
          json?.error?.message
            ? t(json.error.message)
            : `${t("não consegui carregar")} (${res.status})`,
        );
        return;
      }
      setErro(null);
      setExecucoes(json.data!.execucoes);
      setResumo(json.data!.resumo);
    } catch (e) {
      setErro(e instanceof Error ? e.message : t("não consegui falar com o servidor"));
    }
  }, [soErros, provider, t]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (abaRoteamento) return <RoteamentoResultados />;

  const pronto = !erro && !!execucoes && !!resumo;
  const grupos = execucoes && agrupar === "tipo" ? agruparPorTipo(execucoes) : null;
  const quando = (iso: string) =>
    new Date(iso).toLocaleString(tagDoIdioma, { dateStyle: "short", timeStyle: "short" });
  const tempo = (ms: number) =>
    ms >= 1000
      ? `${(ms / 1000).toLocaleString(tagDoIdioma, { maximumFractionDigits: 1 })} s`
      : `${ms} ms`;

  const linha = (e: Execucao, semTitulo: boolean) => {
    const falhou = e.status === "erro";
    const modelo = `${e.provedorRotulo} · ${e.model}`;
    return (
      <li
        key={e.id}
        className="border-b border-border px-4 py-3 last:border-b-0 sm:px-5"
        data-testid={`execucao-${e.id}`}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div className="min-w-0 flex-1 basis-48">
            {semTitulo ? (
              <p className="truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                {modelo}
              </p>
            ) : (
              <>
                <p className="truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                  {t(e.pontoRotulo)}
                </p>
                <p className="truncate text-[13px] leading-snug text-muted-foreground">{modelo}</p>
              </>
            )}
          </div>
          <Badge
            variant={falhou ? "error" : "success"}
            className="shrink-0 whitespace-nowrap sm:order-last"
          >
            {falhou ? (
              <>
                <Warning size={12} aria-hidden />
                {t("falhou")}
              </>
            ) : (
              <>
                <Check size={12} aria-hidden />
                {t("Deu certo")}
              </>
            )}
          </Badge>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5 text-[13px] text-muted-foreground tabular-nums max-sm:w-full">
            {!falhou && (
              <span className="max-lg:hidden">
                {e.input_tokens + e.output_tokens} {t("tokens")}
              </span>
            )}
            {e.latency_ms !== null && (
              <span className="sm:w-16 sm:text-right">{tempo(e.latency_ms)}</span>
            )}
            {/* `cost_cents` é centavo de DÓLAR: o mesmo formato da tela de Uso. */}
            {!falhou && e.cost_cents !== null && (
              <span className="sm:w-28 sm:text-right">{usd.format(e.cost_cents / 100)}</span>
            )}
            <span className="sm:w-32 sm:text-right">{quando(e.created_at)}</span>
          </div>
        </div>

        {falhou && (
          <div className="mt-2 space-y-2 text-sm">
            {/* 1º: o que o CLIENTE viu. */}
            {e.consequencia && (
              <p data-testid="consequencia">
                <span className="font-medium">{t("O que aconteceu:")}</span> {t(e.consequencia)}
              </p>
            )}
            {/* 2º: o que fazer. */}
            {e.oQueFazer && (
              <p className="text-muted-foreground" data-testid="o-que-fazer">
                <span className="font-medium">{t("O que fazer:")}</span> {t(e.oQueFazer)}
              </p>
            )}
            {/* 3º: só então, o texto cru, para quem for investigar. */}
            {e.error_message && (
              <details className="text-xs text-muted-foreground">
                <summary className="inline-flex min-h-11 cursor-pointer items-center lg:min-h-8">
                  {t("Mensagem técnica do provedor")}
                </summary>
                <pre className="mt-1 overflow-x-auto rounded-lg bg-surface-elevated p-3 break-words whitespace-pre-wrap">
                  {e.error_message}
                  {e.http_status ? `\n(${t("código")} ${e.http_status})` : ""}
                </pre>
              </details>
            )}
          </div>
        )}

        {e.porQueEsteModelo ? (
          <p className="mt-1 text-xs leading-snug text-muted-foreground">{t(e.porQueEsteModelo)}</p>
        ) : null}
      </li>
    );
  };

  return (
    <div
      className="mx-auto flex w-full max-w-7xl flex-col gap-4"
      data-testid={pronto ? "execucoes-de-ia" : undefined}
      aria-busy={!pronto && !erro ? true : undefined}
    >
      <h2 className="sr-only">{t("Execuções de IA")}</h2>
      {/* Uma fileira só no computador: as telas de Acompanhar à esquerda e os
          filtros à direita. A frase vai embaixo, alinhada com o que descreve
          (à direita ela ficava a 600px dele). No celular a ordem segue a
          antiga: telas, frase e filtros. */}
      <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:gap-x-3">
        <FileiraDoAcompanhar atual="execucoes" t={t} />
        <p className="order-last max-w-2xl text-[13px] leading-snug text-muted-foreground md:basis-full">
          {t(
            "Tudo que a IA fez por aqui. Quando algo falha, a tela diz o que aconteceu e o que fazer.",
          )}
        </p>
        {erro ? null : !execucoes || !resumo ? (
          // O lugar dos filtros guardado enquanto carrega: a fileira não cresce depois.
          <span
            aria-hidden
            className="ds-esqueleto block h-11 w-48 rounded-full md:ml-auto md:w-96 lg:h-9"
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2 md:ml-auto">
            <div className="flex flex-wrap items-center gap-2">
              {/* No celular os dois trilhos viram duas pílulas de escolha numa
                  linha ("Mostrar: Todas", "Agrupar: Por tipo"), como os filtros
                  de Uso: empilhados, empurravam a lista para o meio da tela. */}
              <div
                role="group"
                aria-label={t("Filtrar execuções")}
                className={cn(trilhoSegmentado, "max-md:hidden")}
              >
                <button
                  type="button"
                  aria-pressed={!soErros}
                  onClick={() => setSoErros(false)}
                  className={opcaoSegmentada(!soErros)}
                >
                  {t("Todas")}
                </button>
                <button
                  type="button"
                  aria-pressed={soErros}
                  onClick={() => setSoErros((v) => !v)}
                  className={opcaoSegmentada(soErros)}
                  data-testid="filtro-erros"
                >
                  {t("Só as falhas")}
                </button>
              </div>
              <Select
                value={soErros ? "falhas" : "todas"}
                onValueChange={(v) => setSoErros(v === "falhas")}
              >
                <SelectTrigger
                  aria-label={t("Filtrar execuções")}
                  className={cn(PILULA, "md:hidden")}
                >
                  <SelectValue>
                    {t("Mostrar")}: {soErros ? t("Só as falhas") : t("Todas")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">{t("Todas")}</SelectItem>
                  <SelectItem value="falhas">{t("Só as falhas")}</SelectItem>
                </SelectContent>
              </Select>
              {/* Só onde o Jev existe: numa instalação sem ele, o filtro seria ruído. */}
              {(soOJev || execucoes.some((e) => e.provider === PROVEDOR_DO_JEV)) && (
                <Button
                  size="sm"
                  variant={soOJev ? "default" : "outline"}
                  aria-pressed={soOJev}
                  onClick={() =>
                    router.replace(soOJev ? pathname : `${pathname}?provider=${PROVEDOR_DO_JEV}`)
                  }
                  data-testid="filtro-jev"
                >
                  {soOJev ? t("Mostrando só o Jev") : t("Só o Jev")}
                </Button>
              )}
            </div>
            <Select value={agrupar} onValueChange={(v) => setAgrupar(v as "sem" | "tipo")}>
              <SelectTrigger aria-label={t("Agrupar")} className={cn(PILULA, "md:hidden")}>
                <SelectValue>
                  {t("Agrupar")}: {agrupar === "tipo" ? t("Por tipo") : t("Sem grupo")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sem">{t("Sem grupo")}</SelectItem>
                <SelectItem value="tipo">{t("Por tipo")}</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center gap-2 max-md:hidden">
              <span className="text-[13px] text-muted-foreground">{t("Agrupar")}</span>
              <ControleSegmentado
                rotulo={t("Agrupar")}
                valor={agrupar}
                onMudar={setAgrupar}
                opcoes={[
                  { id: "sem", rotulo: t("Sem grupo") },
                  { id: "tipo", rotulo: t("Por tipo") },
                ]}
              />
            </div>
          </div>
        )}
      </div>

      {erro ? (
        <Card className="p-4 sm:p-5">
          <h3 className="ds-titulo-de-cartao text-foreground">
            {t("Não consegui carregar as execuções")}
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">{erro}</p>
          <Button className="mt-4" variant="outline" onClick={() => void carregar()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : !execucoes || !resumo ? (
        <EsqueletoDeExecucoes />
      ) : (
        <>
          {/* O resumo responde "está tudo bem?" antes da lista. Sem execução
              nenhuma não há o que resumir: "nas últimas 0 execuções" era ruído. */}
          {resumo.total === 0 ? null : resumo.erros === 0 ? (
            <div
              className="flex items-center gap-2 rounded-xl bg-success-bg px-4 py-3 text-[15px] text-success-fg lg:text-sm"
              data-testid="resumo"
            >
              <CheckCircle size={20} aria-hidden className="shrink-0" />
              <p>
                <span className="font-medium">{t("Nenhuma falha")}</span> {t("nas últimas")}{" "}
                {resumo.total} {t("execuções.")}
              </p>
            </div>
          ) : (
            <Card className="p-4 sm:p-5" data-testid="resumo">
              <p
                className="flex items-center gap-2 text-[15px] font-medium text-destructive lg:text-sm"
                data-testid="tem-falhas"
              >
                <Warning size={20} aria-hidden className="shrink-0" />
                <span>
                  {resumo.erros} {t("de")} {resumo.total} {t("execuções falharam.")}
                </span>
              </p>
              <ul className="mt-3 space-y-2">
                {resumo.porCodigo.map((c) => (
                  <li key={c.codigo} className="flex items-start gap-2 text-sm">
                    <Badge variant="error" className="shrink-0 whitespace-nowrap">
                      {c.quantas}×
                    </Badge>
                    <span className="min-w-0">{c.oQueFazer ? t(c.oQueFazer) : c.codigo}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {execucoes.length === 0 ? (
            <Card data-testid="lista-vazia">
              <EmptyState
                icon={ListChecks}
                headline={
                  soErros
                    ? t("Nenhuma falha registrada.")
                    : soOJev
                      ? t("O Jev ainda não mediu nenhuma mensagem.")
                      : t(
                          "Nenhuma execução ainda. Assim que o agente atender alguém, aparece aqui.",
                        )
                }
                secondary={
                  soErros || soOJev
                    ? undefined
                    : { label: t("Ver os agentes"), href: "/app/ai/agents" }
                }
              />
            </Card>
          ) : grupos ? (
            <ul
              className="overflow-hidden rounded-xl bg-surface shadow-sm"
              data-testid="execucoes-por-tipo"
            >
              {grupos.map((g) => {
                const aberto = !fechados.has(g.purpose);
                return (
                  <li
                    key={g.purpose}
                    className="border-b border-border last:border-b-0"
                    data-testid={`grupo-${g.purpose}`}
                  >
                    <button
                      type="button"
                      aria-expanded={aberto}
                      onClick={() => alternarGrupo(g.purpose)}
                      className="flex min-h-14 w-full flex-wrap items-center gap-x-4 gap-y-1 bg-surface-elevated/60 px-4 py-2 text-left transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:px-5"
                    >
                      {aberto ? (
                        <CaretDown
                          size={16}
                          aria-hidden
                          className="shrink-0 text-muted-foreground"
                        />
                      ) : (
                        <CaretRight
                          size={16}
                          aria-hidden
                          className="shrink-0 text-muted-foreground"
                        />
                      )}
                      <span className="min-w-0 flex-1 basis-40 truncate text-[15px] font-semibold text-foreground lg:text-sm">
                        {t(g.rotulo)}
                      </span>
                      <span className="flex shrink-0 items-center gap-4 text-[13px] tabular-nums">
                        <span className="text-muted-foreground">
                          {g.itens.length === 1
                            ? t("1 execução")
                            : t("{n} execuções").replace("{n}", String(g.itens.length))}
                        </span>
                        <span
                          className={
                            g.falhas > 0
                              ? "font-medium text-destructive"
                              : "font-medium text-success"
                          }
                        >
                          {g.falhas === 1
                            ? t("1 falha")
                            : t("{n} falhas").replace("{n}", String(g.falhas))}
                        </span>
                        <span className="font-semibold text-foreground sm:w-28 sm:text-right">
                          {usd.format(g.custoCents / 100)}
                        </span>
                      </span>
                    </button>
                    {aberto ? <ul>{g.itens.map((e) => linha(e, true))}</ul> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="overflow-hidden rounded-xl bg-surface shadow-sm">
              {execucoes.map((e) => linha(e, false))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** O esqueleto ocupa o lugar dos filtros, do resumo e das primeiras linhas. */
/** A pílula de escolha do celular, a mesma dos filtros de Uso ("Agente: todos"). */
const PILULA =
  "h-11 w-auto max-w-full gap-2 rounded-full border-0 bg-surface px-4 text-sm shadow-xs";

function EsqueletoDeExecucoes() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <span className="ds-esqueleto block h-12 w-full rounded-xl" />
      <ul className="overflow-hidden rounded-xl bg-surface shadow-sm">
        {Array.from({ length: 8 }, (_, i) => (
          <li
            key={i}
            className="flex min-h-[61px] items-center gap-4 border-b border-border px-4 py-3 last:border-b-0 sm:px-5"
          >
            <span className="flex-1 space-y-2">
              <span className="ds-esqueleto block h-3.5 w-2/5 rounded-full" />
              <span className="ds-esqueleto block h-3 w-3/5 rounded-full" />
            </span>
            <span className="ds-esqueleto block h-6 w-20 rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
