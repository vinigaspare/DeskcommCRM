"use client";

/**
 * NAUTILUS: o Radar (Início 2), na base E (Etapa 2 do plano de 16/11/2026).
 *
 * Quem esfriou e precisa de alguém. De cima para baixo, como no desenho
 * aprovado: quatro números (crítico, em risco, em voo e o valor parado), o
 * resumo, a lista de quem está sem próximo passo com "Assumir" em cada linha, e
 * à direita quem está em voo e os parados por etapa. Embaixo ficam as três
 * listas paralelas que o Radar já tinha: demandas sem próximo passo, propostas
 * vencidas e propostas esperando revisão.
 *
 * Os dados são os de `GET /api/v1/leads/at-risk` (`lib/leads/radar-de-risco.ts`),
 * consultados de novo a cada minuto.
 */
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { ResumoDoDia } from "@/components/nautilus/ResumoDoDia";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useClaimConversation } from "@/hooks/inbox/useClaimConversation";
import { useAtRiskLeads, type AtRiskData, type AtRiskLead } from "@/hooks/leads/useAtRiskLeads";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { tagDeIdioma } from "@/lib/i18n/datas";
import type { RiskBucket } from "@/lib/leads/risk-radar";
import {
  CalendarBlank,
  CaretRight,
  CheckCircle,
  ClockCountdown,
  Coins,
  Kanban,
  PaperPlaneTilt,
  Warning,
} from "@/lib/ui/icons";

const RISK_META: Record<
  Exclude<RiskBucket, "em_dia">,
  { label: string; variant: "error" | "warning" | "info" }
> = {
  critico: { label: "Crítico", variant: "error" },
  em_risco: { label: "Em risco", variant: "warning" },
  em_voo: { label: "Em voo", variant: "info" },
};

/** "parado há 5 h" até dois dias; depois, em dias: é a conta que a pessoa faz de cabeça. */
function coldFor(hours: number, t: (texto: string) => string): string {
  if (hours < 48) return `${t("parado há")} ${hours} h`;
  return `${t("parado há")} ${Math.round(hours / 24)} ${t("dias")}`;
}

function followupWhen(iso: string, t: (texto: string) => string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return t("agora");
  const hours = Math.round(diffMs / 3_600_000);
  if (hours < 48) return `${t("em")} ${Math.max(1, hours)} h`;
  return `${t("em")} ${Math.round(hours / 24)} ${t("dias")}`;
}

/**
 * #2035 parte 1 — para onde o item "sem próximo passo" leva. O texto do radar
 * diz que cada demanda é "alguém esperando sem que nada esteja combinado": a
 * resposta para "e daí?" é a CONVERSA, onde o operador vê o que foi dito e
 * registra o passo. Sem conversa (demanda nascida fora de canal), a ficha do
 * contato é o lugar de agir.
 */
export function destinoDaDemandaSemPasso(demanda: {
  conversation_id: string | null;
  contact_id: string;
}): string {
  if (demanda.conversation_id) return `/app/inbox?id=${demanda.conversation_id}`;
  return `/app/contacts/${demanda.contact_id}`;
}

type Filtro = "todos" | "critico" | "em_risco";

/** Quantas linhas a lista principal mostra de início, e de quantas em quantas ela cresce. */
const LINHAS_DE_INICIO = 8;
const LINHAS_POR_VEZ = 20;
/** O teto da rota: com menos, os "em voo" (últimos da ordem) ficam fora da lista. */
const LIMITE_DO_RADAR = 200;

export function RiskRadarList() {
  const t = useT();
  const { data, isLoading } = useAtRiskLeads(LIMITE_DO_RADAR);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <CartaoDeNumero key={i} rotulo=" " valor="" carregando />
          ))}
        </div>
        <div className="ds-esqueleto h-40 rounded-xl" />
      </div>
    );
  }

  const semPasso = data?.sem_proximo_passo ?? [];
  const vencidas = data?.propostas_vencidas_sem_retomada ?? [];
  const esperandoRevisao = data?.propostas_esperando_revisao ?? [];

  if (
    !data ||
    (data.total === 0 &&
      semPasso.length === 0 &&
      vencidas.length === 0 &&
      esperandoRevisao.length === 0)
  ) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-surface py-16 text-center shadow-sm"
        data-testid="radar-empty"
      >
        <span
          aria-hidden
          className="mb-2 grid size-12 place-items-center rounded-lg bg-success-bg text-success-fg"
        >
          <CheckCircle size={24} />
        </span>
        <p className="text-[15px] font-semibold tracking-tight lg:text-sm">
          {t("Nenhuma demanda em risco")}
        </p>
        <p className="max-w-sm text-[15px] text-muted-foreground lg:text-sm">
          {t("Toda demanda aberta teve atividade recente ou já tem um retorno agendado.")}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {data.total > 0 ? <PainelDoRadar data={data} /> : null}

      {/* INVARIANTE 4 em forma acionável: o índice de atrito publica a CONTAGEM
          ("N demandas abertas sem próximo passo"); contagem sem lugar para agir
          viola o invariante 5. Esta é a lista que responde "e daí?". */}
      {semPasso.length > 0 ? (
        <ListaParalela
          testid="radar-sem-proximo-passo"
          titulo={`${semPasso.length} ${semPasso.length === 1 ? t("demanda aberta sem próximo passo") : t("demandas abertas sem próximo passo")}`}
          descricao={t(
            "Ninguém marcou o que acontece a seguir. Cada uma é alguém esperando sem que nada esteja combinado.",
          )}
        >
          {semPasso.slice(0, 8).map((d) => (
            <LinhaParalela
              key={d.id}
              href={destinoDaDemandaSemPasso(d)}
              testid="radar-sem-passo-link"
              rotulo={d.contact_name ?? t("Contato sem nome")}
              fim={`${t("aberta há")} ${d.horas_aberta} h`}
            />
          ))}
        </ListaParalela>
      ) : null}

      {/* N3 — proposta VENCIDA sem proposta mais nova: o cliente recebeu, não
          decidiu, e ninguém retomou. Lista paralela, não misturada nos itens do radar. */}
      {vencidas.length > 0 ? (
        <ListaParalela
          testid="radar-propostas-vencidas"
          titulo={`${vencidas.length} ${vencidas.length === 1 ? t("proposta vencida sem retomada") : t("propostas vencidas sem retomada")}`}
          descricao={t("O cliente recebeu e não decidiu. Retome antes que esfrie de vez.")}
        >
          {vencidas.slice(0, 8).map((p) => (
            <LinhaParalela
              key={p.proposal_id}
              href={`/app/proposals/${p.proposal_id}`}
              rotulo={
                p.numero != null && p.ano != null
                  ? `${String(p.numero).padStart(4, "0")}/${p.ano}`
                  : t("Proposta sem número")
              }
              fim={`${t("venceu em")} ${p.valid_until ?? "—"}`}
            />
          ))}
        </ListaParalela>
      ) : null}

      {/* C6 — rascunho que a IA terminou e ninguém conferiu. */}
      {esperandoRevisao.length > 0 ? (
        <ListaParalela
          testid="radar-propostas-esperando-revisao"
          titulo={`${esperandoRevisao.length} ${esperandoRevisao.length === 1 ? t("proposta esperando revisão") : t("propostas esperando revisão")}`}
          descricao={t("Rascunhos que a IA terminou e ninguém revisou. Confira antes de enviar.")}
        >
          {esperandoRevisao.slice(0, 8).map((p) => (
            <LinhaParalela
              key={p.proposal_id}
              href={`/app/proposals/${p.proposal_id}`}
              rotulo={p.titulo ?? t("Proposta sem título")}
              fim={p.contact_name ?? "—"}
            />
          ))}
        </ListaParalela>
      ) : null}
    </div>
  );
}

/** As três listas paralelas do Radar têm o mesmo desenho: um cartão com título, uma frase e as linhas. */
function ListaParalela({
  testid,
  titulo,
  descricao,
  children,
}: {
  testid: string;
  titulo: string;
  descricao: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl bg-surface shadow-sm" data-testid={testid}>
      <div className="px-4 pt-4 sm:px-5 sm:pt-5">
        <p className="ds-titulo-de-cartao">{titulo}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{descricao}</p>
      </div>
      <ul className="pt-1 pb-1">{children}</ul>
    </section>
  );
}

function LinhaParalela({
  href,
  rotulo,
  fim,
  testid,
}: {
  href: string;
  rotulo: string;
  fim: string;
  testid?: string;
}) {
  return (
    <li className="group/linha">
      <Link
        href={href}
        data-testid={testid}
        className="flex min-h-11 items-center gap-3 pl-4 text-[15px] transition-colors duration-fast hover:bg-surface-elevated/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:pl-5 lg:text-sm"
      >
        <span className="flex min-w-0 flex-1 items-center gap-3 border-b border-border py-2.5 pr-4 group-last/linha:border-b-0 sm:pr-5">
          <span className="min-w-0 flex-1 truncate font-medium">{rotulo}</span>
          <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{fim}</span>
        </span>
      </Link>
    </li>
  );
}

/** Os números, o resumo, a lista principal, "em voo" e os parados por etapa. */
function PainelDoRadar({ data }: { data: AtRiskData }) {
  const t = useT();
  const tag = tagDeIdioma(useIdioma());
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [aVista, setAVista] = useState(LINHAS_DE_INICIO);
  // Os nomes de quem é dono: a lista de atribuíveis, a mesma do "transferir".
  const { data: membros } = useAssignableMembers(true);
  const nomeDe = (userId: string | null): string | null => {
    const nome = userId ? (membros?.find((m) => m.user_id === userId)?.full_name ?? null) : null;
    return nome ? (nome.trim().split(/\s+/)[0] ?? null) : null;
  };

  const emVoo = data.items.filter((l) => l.risk === "em_voo");
  const parados = data.items.filter((l) => l.risk !== "em_voo");
  const visiveis = filtro === "todos" ? parados : parados.filter((l) => l.risk === filtro);
  const semDono = parados.filter(
    (l) => !l.owner_user_id && l.owner_kind !== "ai" && l.assignee_kind === null,
  ).length;

  const moedas = Object.entries(data.valor_em_risco?.por_moeda ?? {}).sort((a, b) => b[1] - a[1]);
  const dinheiro = (centavos: number, moeda: string) =>
    new Intl.NumberFormat(tag, {
      style: "currency",
      currency: moeda,
      maximumFractionDigits: 0,
    }).format(centavos / 100);
  const valorEmRisco =
    moedas.length > 0 ? moedas.map(([m, c]) => dinheiro(c, m)).join(" + ") : dinheiro(0, "BRL");
  const negociosComValor = data.valor_em_risco?.negocios ?? 0;
  const etapas = data.parados_por_etapa ?? [];
  const maiorEtapa = Math.max(1, ...etapas.map((e) => e.count));

  const frases = [
    `${data.counts.critico} ${t(data.counts.critico === 1 ? "negócio crítico" : "negócios críticos")} ${t("e")} ${data.counts.em_risco} ${t("em risco")}${
      negociosComValor > 0 ? `, ${t("com")} ${valorEmRisco} ${t("parados")}` : ""
    }.`,
    semDono > 0
      ? `${semDono} ${t(semDono === 1 ? "está sem dono." : "estão sem dono.")}`
      : t("Todos têm dono."),
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" data-testid="radar-counts">
        <CartaoDeNumero
          rotulo={t("Crítico")}
          icone={Warning}
          valor={String(data.counts.critico)}
          selo={
            <Badge variant="error" className="whitespace-nowrap">
              {t("muito além do prazo")}
            </Badge>
          }
        />
        <CartaoDeNumero
          rotulo={t("Em risco")}
          icone={ClockCountdown}
          valor={String(data.counts.em_risco)}
          selo={
            <Badge variant="warning" className="whitespace-nowrap">
              {/* No celular o selo inteiro encostava na borda do cartão (0px de
                  respiro em 390px): ali ele diz só "além do prazo", e o rótulo
                  "Em risco" acima já situa a etapa. */}
              <span className="md:hidden">{t("além do prazo")}</span>
              <span className="max-md:hidden">{t("além do prazo da etapa")}</span>
            </Badge>
          }
        />
        <CartaoDeNumero
          rotulo={t("Em voo")}
          icone={PaperPlaneTilt}
          valor={String(data.counts.em_voo)}
          selo={
            <Badge variant="info" className="whitespace-nowrap">
              {t("retorno marcado")}
            </Badge>
          }
        />
        <CartaoDeNumero
          rotulo={t("Valor em risco")}
          icone={Coins}
          valor={valorEmRisco}
          selo={
            <Badge variant="neutral" className="whitespace-nowrap">
              {t("em {n} negócios").replace("{n}", String(negociosComValor))}
            </Badge>
          }
        />
      </div>

      <ResumoDoDia
        emFaixa
        titulo={t("Resumo do radar")}
        acoes={[{ rotulo: t("Abrir o funil"), href: "/app/kanban", icone: Kanban }]}
      >
        {frases.join(" ")}
      </ResumoDoDia>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section
          className="min-w-0 rounded-xl bg-surface shadow-sm"
          aria-labelledby="radar-sem-passo"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
            <h2 id="radar-sem-passo" className="ds-titulo-de-cartao">
              {t("Sem próximo passo")}
            </h2>
            {/* No computador o filtro é discreto, como no desenho: o controle
                grande disputava a atenção com o título do cartão. */}
            <ControleSegmentado
              className="lg:[&>button]:min-h-7 lg:[&>button]:px-2.5 lg:[&>button]:text-[13px]"
              rotulo={t("Filtrar por risco")}
              valor={filtro}
              onMudar={setFiltro}
              opcoes={[
                { id: "todos", rotulo: t("Todos") },
                { id: "critico", rotulo: t("Crítico") },
                { id: "em_risco", rotulo: t("Em risco") },
              ]}
            />
          </div>
          {visiveis.length === 0 ? (
            <p className="px-4 pt-3 pb-4 text-[15px] text-muted-foreground sm:px-5 lg:text-sm">
              {t("Nenhum negócio neste filtro.")}
            </p>
          ) : (
            <>
              <ul className="pt-1 pb-1">
                {visiveis.slice(0, aVista).map((lead) => (
                  <RadarRow key={lead.id} lead={lead} nomeDoDono={nomeDe(lead.owner_user_id)} />
                ))}
              </ul>
              {visiveis.length > aVista ? (
                <div className="px-4 pt-1 pb-4 sm:px-5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setAVista((n) => n + LINHAS_POR_VEZ)}
                  >
                    {t("Mostrar mais")} ({visiveis.length - aVista})
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-4">
          <section
            className="min-w-0 rounded-xl bg-surface shadow-sm"
            aria-labelledby="radar-em-voo"
          >
            <div className="px-4 pt-4 sm:px-5 sm:pt-5">
              <h2 id="radar-em-voo" className="ds-titulo-de-cartao">
                {t("Em voo")}
              </h2>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                {t("Já têm retorno ou compromisso marcado.")}
              </p>
            </div>
            {emVoo.length === 0 ? (
              <p className="px-4 pt-3 pb-4 text-[15px] text-muted-foreground sm:px-5 lg:text-sm">
                {data.counts.em_voo > 0
                  ? t("Os que estão em voo ficaram fora desta lista.")
                  : t("Ninguém com retorno marcado agora.")}
              </p>
            ) : (
              <ul className="pt-1 pb-1">
                {emVoo.slice(0, LINHAS_DE_INICIO).map((lead) => (
                  <RadarRow
                    key={lead.id}
                    lead={lead}
                    nomeDoDono={nomeDe(lead.owner_user_id)}
                    compacta
                  />
                ))}
              </ul>
            )}
            {/* O número do cartão é contado antes do corte da lista: quando a lista
                traz menos, a tela diz quantos ficaram de fora em vez de discordar dele. */}
            {data.counts.em_voo > Math.min(emVoo.length, LINHAS_DE_INICIO) ? (
              <p className="px-4 pb-4 text-[13px] text-muted-foreground sm:px-5">
                {t("e mais {n} em voo").replace(
                  "{n}",
                  String(data.counts.em_voo - Math.min(emVoo.length, LINHAS_DE_INICIO)),
                )}
              </p>
            ) : null}
          </section>

          {etapas.length > 0 ? (
            <section
              className="min-w-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5"
              aria-labelledby="radar-por-etapa"
            >
              <h2 id="radar-por-etapa" className="ds-titulo-de-cartao">
                {t("Parados por etapa")}
              </h2>
              <ul className="mt-3 flex flex-col gap-2.5">
                {etapas.map((e) => (
                  <li
                    key={e.stage_id}
                    className="grid grid-cols-[minmax(0,7.5rem)_1fr_2.5rem] items-center gap-3 text-[15px] lg:text-sm"
                  >
                    <span className="truncate">{e.stage_name || t("Etapa sem nome")}</span>
                    <BarraDeProgresso
                      valor={e.count}
                      maximo={maiorEtapa}
                      rotulo={e.stage_name || t("Etapa sem nome")}
                      className="h-3.5"
                    />
                    <span className="text-right tabular-nums">{e.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

function RadarRow({
  lead,
  nomeDoDono,
  compacta = false,
}: {
  lead: AtRiskLead;
  nomeDoDono: string | null;
  compacta?: boolean;
}) {
  const t = useT();
  const meta = RISK_META[lead.risk as Exclude<RiskBucket, "em_dia">] ?? RISK_META.em_risco;
  // #2035 parte 1 + #3062: o item abre A CONVERSA daquele contato (o caso
  // concreto), e sem conversa abre O QUADRO do funil dele já com o negócio
  // (`?lead=`), que é a peça em risco.
  const href = lead.conversation_id
    ? `/app/inbox?id=${lead.conversation_id}`
    : `/app/pipelines/${lead.pipeline_id}?lead=${lead.id}`;

  const claim = useClaimConversation();
  const qc = useQueryClient();

  const dono =
    lead.owner_kind === "ai"
      ? `${t("Agente:")} ${lead.owner_agent_name ?? t("sem nome")}`
      : lead.owner_user_id && nomeDoDono
        ? nomeDoDono
        : lead.owner_user_id || lead.assignee_kind === "user"
          ? t("Com atendente")
          : lead.assignee_kind === "ai"
            ? t("Assistente na conversa")
            : t("Sem dono");

  // "Assumir" só faz sentido quando existe conversa para tomar para si E a
  // demanda ainda não tem humano na cadeia.
  const ownedByHuman = Boolean(lead.owner_user_id) || lead.assignee_kind === "user";
  const canClaim = Boolean(lead.conversation_id) && !ownedByHuman;

  function handleClaim() {
    if (!lead.conversation_id) return;
    claim.mutate(
      { conversation_id: lead.conversation_id },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["leads-at-risk"] });
          toast.success(t("Você assumiu a demanda"));
        },
      },
    );
  }

  const nome = lead.contact_name ?? lead.title;
  const subtitulo = [lead.contact_name ? lead.title : null, lead.stage_name]
    .filter(Boolean)
    .join(" · ");
  // A situação do compromisso, quando há um: é o que diz por que está em voo.
  const situacaoDaAgenda = lead.agenda?.appointment_id
    ? t(
        lead.agenda.motivo === "presenca_vencida"
          ? "Presença não confirmada · revise o compromisso"
          : lead.agenda.motivo === "presenca_pendente"
            ? "Confirme a presença · cobrança aguardando"
            : "Compromisso agendado · cobrança aguardando",
      )
    : null;
  const retorno =
    lead.in_flight && lead.next_followup_at
      ? `${t("Assistente retorna")} ${followupWhen(lead.next_followup_at, t)}`
      : null;

  // EM VOO, numa linha só (base E): avião, nome em negrito e o que está marcado.
  // Quanto tempo parado e quem é o dono ficam na lista de quem não tem passo,
  // onde decidem alguma coisa.
  if (compacta) {
    return (
      <li
        data-testid="radar-item"
        data-risk={lead.risk}
        className="group/linha relative flex items-center gap-2 pr-3 transition-colors duration-fast after:absolute after:right-4 after:bottom-0 after:left-[2.875rem] after:h-px after:bg-border last:after:hidden hover:bg-surface-elevated/60 sm:pr-4 sm:after:left-[3.125rem] lg:pr-2.5"
      >
        <Link
          href={href}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-1.5 pl-4 text-[15px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:pl-5 lg:min-h-9 lg:text-sm"
        >
          <PaperPlaneTilt size={18} aria-hidden className="shrink-0 text-accent-500" />
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold">{nome}</span>
            {situacaoDaAgenda || retorno ? (
              <span className="text-muted-foreground">{` · ${situacaoDaAgenda ?? retorno}`}</span>
            ) : null}
          </span>
          <span className="sr-only" data-testid="radar-assignee">
            {dono}
          </span>
        </Link>
        {/* No computador o atalho para a agenda vira só o ícone, com o nome para
            o leitor de tela e a dica no hover: quatro "Ver compromisso" iguais,
            empilhados, espremiam o motivo de cada linha. No celular segue o texto. */}
        {lead.agenda?.appointment_id ? (
          <Link
            className="inline-flex min-h-11 shrink-0 items-center text-[13px] font-medium text-accent-700 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:size-9 lg:min-h-9 lg:justify-center lg:rounded-full lg:text-muted-foreground lg:hover:bg-neutral-200 lg:hover:text-accent-700 lg:hover:no-underline"
            href={`/app/agenda?compromisso=${lead.agenda.appointment_id}`}
            title={t("Ver compromisso")}
          >
            <CalendarBlank size={16} aria-hidden className="max-lg:hidden" />
            <span className="lg:sr-only">{t("Ver compromisso")}</span>
          </Link>
        ) : null}
      </li>
    );
  }

  // SEM PRÓXIMO PASSO. O título do cartão já diz que falta o passo, então a
  // linha não repete o aviso: nome, o que é, o selo, quanto tempo parado, o dono
  // e "Assumir". O separador começa depois do avatar e vai até a borda, por
  // baixo das ações também. No celular "parado há" e o dono entram na segunda
  // linha, e só "Assumir" desce para baixo do texto: ao lado, o título do
  // negócio ficava espremido numa tela de 390px.
  return (
    <li
      data-testid="radar-item"
      data-risk={lead.risk}
      className="group/linha relative flex items-center gap-2 pr-3 transition-colors duration-fast after:absolute after:right-0 after:bottom-0 after:left-[4.25rem] after:h-px after:bg-border last:after:hidden hover:bg-surface-elevated/60 max-md:flex-wrap sm:pr-4 sm:after:left-[4.5rem]"
    >
      <Link
        href={href}
        className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset sm:pl-5"
      >
        <AvatarDoContato nome={nome} canal={lead.channel} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] leading-snug font-semibold lg:text-sm">{nome}</p>
          <p className="text-[13px] leading-snug text-muted-foreground max-md:line-clamp-2 md:truncate">
            {subtitulo}
            <span className="md:hidden">
              {subtitulo ? " · " : ""}
              {coldFor(lead.hours_since_activity, t)}
              {canClaim ? "" : ` · ${dono}`}
            </span>
          </p>
          {situacaoDaAgenda ? (
            <p className="truncate text-[13px] leading-snug text-info-fg">{situacaoDaAgenda}</p>
          ) : retorno ? (
            <p className="inline-flex items-center gap-1 text-[13px] leading-snug text-info-fg">
              <PaperPlaneTilt size={13} aria-hidden />
              {retorno}
            </p>
          ) : null}
        </div>
        <Badge variant={meta.variant} className="shrink-0 whitespace-nowrap">
          {t(meta.label)}
        </Badge>
        <span className="w-28 shrink-0 text-[13px] text-muted-foreground tabular-nums max-md:hidden">
          {coldFor(lead.hours_since_activity, t)}
        </span>
        <span
          className="w-24 shrink-0 truncate text-[13px] max-md:hidden"
          data-testid="radar-assignee"
        >
          {dono}
        </span>
      </Link>
      {/* No celular, sem "Assumir" nem compromisso, a faixa não tem nada visível
          (a seta some ali) e some junto, em vez de somar espaço vazio. */}
      <div
        className={`flex shrink-0 items-center gap-2 self-center ${
          lead.agenda?.appointment_id || canClaim
            ? "max-md:w-full max-md:justify-end max-md:self-auto max-md:px-4 max-md:pb-3"
            : "max-md:hidden"
        }`}
      >
        {lead.agenda?.appointment_id ? (
          <Link
            className="inline-flex min-h-11 items-center text-[13px] font-medium text-accent-700 underline-offset-2 hover:underline lg:min-h-9"
            href={`/app/agenda?compromisso=${lead.agenda.appointment_id}`}
          >
            {t("Ver compromisso")}
          </Link>
        ) : null}
        {canClaim ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={claim.isPending}
            onClick={handleClaim}
            data-testid="radar-claim"
          >
            {t("Assumir")}
          </Button>
        ) : null}
        <CaretRight size={16} className="text-neutral-400 max-md:hidden" aria-hidden />
      </div>
    </li>
  );
}
