"use client";

import Link from "next/link";
import { useState } from "react";

import { EmptyState } from "@/components/empty";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { Skeleton } from "@/components/ui/skeleton";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useActivityReport } from "@/hooks/reports/useActivityReport";
import type {
  LinhaDeAtividade,
  LinhaDeAtor,
  LinhaDeTipo,
  LinhaDoDia,
} from "@/lib/reports/atividades";
import { ClockCounterClockwise, Gear, Sparkle, Users } from "@/lib/ui/icons";

import { AvatarDoAtor, ErroDoRelatorio, SeletorDePeriodo } from "./pecas";

/**
 * A aba Atividades (base E): três cartões de número (equipe, agentes,
 * automático), a série por dia, quem fez, o que foi feito e a linha do tempo
 * agrupada por dia. Nada aqui recalcula: total, fatias e série vêm da rota.
 *
 * Os cartões têm a altura do conteúdo. O esqueleto, no computador, desenha as
 * mesmas peças do `CartaoDeNumero` (rótulo e número), para a tela não pular
 * quando o número chega.
 */

/** Quantos acontecimentos a linha do tempo mostra de cada vez. */
const PASSO_DA_LINHA_DO_TEMPO = 20;

/** A chave do dia no fuso de quem olha: é ela que separa os grupos da lista. */
function chaveDoDia(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function diaLegivel(iso: string, idioma: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(idioma, { weekday: "long", day: "2-digit", month: "2-digit" });
}

function horaLegivel(iso: string, idioma: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(idioma, { hour: "2-digit", minute: "2-digit" });
}

/** A lista já vem do mais recente para o mais antigo: agrupa na ordem em que chega. */
export function agruparPorDia(
  atividades: LinhaDeAtividade[],
): Array<{ chave: string; itens: LinhaDeAtividade[] }> {
  const grupos: Array<{ chave: string; itens: LinhaDeAtividade[] }> = [];
  for (const a of atividades) {
    const chave = chaveDoDia(a.quando);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.chave === chave) ultimo.itens.push(a);
    else grupos.push({ chave, itens: [a] });
  }
  return grupos;
}

function SerieDiaria({ dias }: { dias: LinhaDoDia[] }) {
  const teto = Math.max(1, ...dias.map((d) => d.quantidade));
  return (
    <div className="flex items-end gap-1.5 overflow-x-auto pb-1" data-testid="serie-diaria">
      {dias.map((d) => (
        <div key={d.data} className="flex min-w-[18px] flex-1 flex-col items-center gap-1">
          <div
            // Dia sem nada não desenha barra: o traço de 2px na base parecia uma
            // barra pequena. O número escrito embaixo continua dizendo zero.
            // Barra fina e clara (40px no máximo): com 96px de azul cheio cada dia
            // virava um bloco, e a série pesava mais que os números de cima.
            className="w-full max-w-10 rounded-md bg-accent-300"
            style={{
              height: `${d.quantidade > 0 ? Math.max(4, (d.quantidade / teto) * 96) : 0}px`,
            }}
            title={`${d.rotulo}: ${d.quantidade}`}
            data-dia={d.data}
            data-quantidade={d.quantidade}
          />
          <span className="text-xs text-muted-foreground tabular-nums">{d.rotulo}</span>
          {/* O número do dia, escrito. No dedo não há hover, e a altura da
              barra sozinha não diz quanto foi: ele aparece embaixo do dia. Com
              mouse, este fica só para o leitor de tela e o número visível é o
              de cima da barra (logo abaixo, `order-first`). */}
          <span className="text-xs tabular-nums [@media(hover:hover)]:sr-only">{d.quantidade}</span>
          {/* Com mouse, o número fica em cima da barra, à vista: antes ele só
              existia no `title`, e o gráfico não tinha número nenhum. Escondido
              do leitor de tela, que já lê o de baixo. */}
          <span
            aria-hidden
            className="order-first hidden text-xs text-muted-foreground tabular-nums [@media(hover:hover)]:block"
          >
            {d.quantidade}
          </span>
        </div>
      ))}
    </div>
  );
}

/** O esqueleto ocupa o lugar do que vai chegar: três cartões, a série e as listas. */
function Carregando() {
  return (
    <div className="flex flex-col gap-4" aria-busy data-testid="atividades-carregando">
      <div className="grid grid-cols-3 gap-2.5 md:gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          // No celular, a altura do cartão compacto (três numa linha); do `md`
          // para cima, as peças do `CartaoDeNumero`: rótulo e número.
          <div
            key={i}
            className="min-h-[99px] rounded-xl bg-surface p-3 shadow-sm md:min-h-0 md:p-5"
          >
            <Skeleton className="h-4 w-24 md:h-5" />
            <Skeleton className="mt-3 h-10 w-20 md:mt-2" />
            <Skeleton className="mt-3 h-5 w-12 rounded-full md:hidden" />
          </div>
        ))}
      </div>
      <Skeleton className="h-[214px] w-full rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}

export function ActivityReportClient() {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const [dias, setDias] = useState<number>(7);
  // A linha do tempo abre com 20 acontecimentos e cresce de 20 em 20: com os
  // 335 de uma semana movimentada a página passava de 30.000px no celular.
  // Trocar o período volta para os 20 primeiros.
  const [naLinhaDoTempo, setNaLinhaDoTempo] = useState(PASSO_DA_LINHA_DO_TEMPO);
  const mudarPeriodo = (d: number) => {
    setDias(d);
    setNaLinhaDoTempo(PASSO_DA_LINHA_DO_TEMPO);
  };
  const { data, isLoading, isError, isFetching, refetch } = useActivityReport(dias);

  const relatorio = data?.data;
  const seletor = <SeletorDePeriodo dias={dias} aoMudar={mudarPeriodo} carregando={isFetching} />;

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        {seletor}
        <Carregando />
      </div>
    );
  }

  if (isError || !relatorio) {
    return (
      <div className="flex flex-col gap-4">
        {seletor}
        <ErroDoRelatorio aoTentar={() => void refetch()} />
      </div>
    );
  }

  const { total, resumo, atores, tipos, atividades, truncado, vocabulario } = relatorio;

  return (
    <div className="flex flex-col gap-4">
      {seletor}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" data-testid="total-de-atividades">
          {total} {total === 1 ? t("acontecimento") : t("acontecimentos")}
        </p>
      </div>

      {total === 0 ? (
        // Zero é RESPOSTA, não erro: "ninguém mexeu em nada neste período" é
        // exatamente o que o gestor precisa saber, e um gráfico de zeros diria
        // a mesma coisa em silêncio.
        <Card>
          <EmptyState
            icon={ClockCounterClockwise}
            headline={t("Nada aconteceu neste período")}
            subcopy={t(
              "Nenhum acontecimento foi registrado na janela escolhida — nem por pessoas, nem pelos agentes. Aumente o período ou confira se o atendimento está de pé.",
            )}
            primary={{ label: t("Ver conversas"), href: "/app/inbox" }}
          />
        </Card>
      ) : (
        <>
          {/* A PERGUNTA, respondida em três números: quanto foi gente, quanto
              foi agente, quanto não foi nem um nem outro. */}
          <div className="grid grid-cols-3 gap-2.5 md:gap-3">
            <CartaoDeOrigem
              rotulo={t("A equipe")}
              valor={resumo.pessoas}
              total={total}
              forma="filled"
            />
            <CartaoDeOrigem
              rotulo={t("Os agentes")}
              valor={resumo.agentes}
              total={total}
              forma="ring"
            />
            <CartaoDeOrigem
              rotulo={t("Automático")}
              valor={resumo.automatico}
              total={total}
              forma="dashed"
            />
          </div>

          <Card className="p-4 sm:p-5">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("Por dia")}</h3>
            <div className="mt-4">
              <SerieDiaria dias={relatorio.dias} />
            </div>
          </Card>

          {/* `grid-cols-1` explícito: sem coluna declarada, a trilha automática
              tomava a largura mínima do nome truncado e os dois cartões passavam
              20px da borda do celular. */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-4 sm:p-5">
              <h3 className="ds-titulo-de-cartao text-foreground">{t("Quem fez")}</h3>
              <div className="mt-3 flex flex-col" data-testid="ranking-de-atores">
                {atores.map((a) => (
                  <LinhaComBarra
                    key={a.chave}
                    forma={a.forma}
                    nome={a.nome}
                    quantidade={a.quantidade}
                    fatia={a.fatia}
                  />
                ))}
              </div>
            </Card>

            <Card className="p-4 sm:p-5">
              <h3 className="ds-titulo-de-cartao text-foreground">{t("O que foi feito")}</h3>
              <div className="mt-3 flex flex-col" data-testid="ranking-de-tipos">
                {tipos.map((tp: LinhaDeTipo) => (
                  <LinhaComBarra
                    key={tp.type}
                    nome={tp.rotulo}
                    quantidade={tp.quantidade}
                    fatia={tp.fatia}
                  />
                ))}
              </div>
            </Card>
          </div>

          <Card className="p-4 sm:p-5">
            <h3 className="ds-titulo-de-cartao text-foreground">
              {t("Linha do tempo da operação")}
            </h3>
            <div className="mt-3 flex flex-col gap-4" data-testid="lista-de-atividades">
              {agruparPorDia(atividades.slice(0, naLinhaDoTempo)).map((grupo) => (
                <section key={grupo.chave} className="flex flex-col">
                  <h4 className="text-[13px] font-semibold text-muted-foreground first-letter:uppercase">
                    {diaLegivel(grupo.itens[0]!.quando, tagDoIdioma)}
                  </h4>
                  <ul className="flex flex-col">
                    {grupo.itens.map((i) => (
                      <li
                        key={i.id}
                        className="flex items-start gap-3 border-b border-border py-3 last:border-b-0"
                      >
                        <AvatarDoAtor forma={i.atorForma} nome={i.atorNome} className="mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                              {i.atorNome}
                            </span>
                            {/* O selo do tipo: o que foi feito, na palavra da rota. */}
                            <Badge variant="neutral" className="whitespace-nowrap">
                              {i.rotulo}
                            </Badge>
                          </div>
                          {(i.negocioId || i.contatoNome) && (
                            <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] leading-snug">
                              {/* O "e daí" da linha: daqui se chega ao negócio. Um
                                  relatório que só lista é decorativo. */}
                              {i.negocioId && (
                                <Link
                                  href={`/app/leads/${i.negocioId}`}
                                  className="text-accent underline underline-offset-2 max-md:inline-flex max-md:min-h-11 max-md:items-center"
                                >
                                  {i.negocioTitulo ??
                                    `${vocabulario.deal} ${i.negocioId.slice(0, 8)}`}
                                </Link>
                              )}
                              {i.contatoNome && (
                                <span className="text-muted-foreground">· {i.contatoNome}</span>
                              )}
                            </div>
                          )}
                          {i.motivo && (
                            <span className="block text-[13px] leading-snug text-muted-foreground max-md:wrap-anywhere md:truncate">
                              {i.motivo}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 pt-0.5 text-[13px] text-muted-foreground tabular-nums">
                          {horaLegivel(i.quando, tagDoIdioma)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            {atividades.length > naLinhaDoTempo ? (
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                data-testid="ver-mais-atividades"
                onClick={() => setNaLinhaDoTempo((n) => n + PASSO_DA_LINHA_DO_TEMPO)}
              >
                {t("Ver mais")}
              </Button>
            ) : null}
            {truncado && (
              // O corte é DITO. Sem esta frase, um período movimentado
              // pareceria calmo — a lista terminaria e ninguém saberia que
              // ela terminou antes do período.
              <p className="mt-3 text-xs text-muted-foreground" data-testid="aviso-de-corte">
                {t("A lista mostra só os mais recentes.")} {t("No período houve")} {total}{" "}
                {t("acontecimentos.")}
              </p>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

const ICONE_DA_ORIGEM = { filled: Users, ring: Sparkle, dashed: Gear } as const;

function CartaoDeOrigem({
  rotulo,
  valor,
  total,
  forma,
}: {
  rotulo: string;
  valor: number;
  total: number;
  forma: LinhaDeAtor["forma"];
}) {
  const fatia = total > 0 ? Math.round((valor / total) * 100) : 0;
  const Icone = ICONE_DA_ORIGEM[forma];
  return (
    <div data-testid={`origem-${forma}`} className="min-w-0">
      {/* Computador: a porcentagem num selo ao lado do número, como no desenho. */}
      <CartaoDeNumero
        rotulo={rotulo}
        icone={Icone}
        valor={String(valor)}
        aoLado={
          // Neutro para os três: em verde só o dos agentes, o mesmo 0% saía em
          // duas cores e parecia um resultado melhor que o outro.
          <Badge variant="neutral" className="whitespace-nowrap">
            {fatia}%
          </Badge>
        }
        // Sem altura mínima: com 150px forçados o conteúdo acabava 65px antes
        // do fim do cartão.
        className="max-md:hidden"
      />
      {/* Celular: os três numa linha, rótulo cinza e número médio. */}
      <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-surface p-3 shadow-sm md:hidden">
        <span className="truncate text-[13px] leading-snug text-muted-foreground">{rotulo}</span>
        <span className="ds-numero-medio truncate text-foreground">{valor}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">{fatia}%</span>
      </div>
    </div>
  );
}

function LinhaComBarra({
  forma,
  nome,
  quantidade,
  fatia,
}: {
  forma?: LinhaDeAtor["forma"];
  nome: string;
  quantidade: number;
  fatia: number;
}) {
  return (
    <div className="flex min-h-12 items-center gap-3 border-b border-border py-2 last:border-b-0">
      {forma && <AvatarDoAtor forma={forma} nome={nome} />}
      {/* Metade da linha para o nome: com 2/5 ele cortava ("Sugestão de retomada
          vence…") enquanto a barra ficava com a maior parte. */}
      <span className="w-1/2 min-w-0 truncate text-[15px] text-foreground lg:text-sm" title={nome}>
        {nome}
      </span>
      <BarraDeProgresso valor={fatia} rotulo={nome} className="h-2 min-w-0 flex-1" />
      <span className="w-10 shrink-0 text-right text-[15px] text-foreground tabular-nums lg:text-sm">
        {quantidade}
      </span>
    </div>
  );
}
