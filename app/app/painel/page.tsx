/**
 * Análise → Painel do gestor (Nautilus 6.8).
 *
 * A equipe inteira no recorte em que o gestor cobra: agenda marcada, realizada
 * e com falta, o funil por etapa, quem está esperando resposta e o resultado de
 * cada pessoa, em Hoje, Esta semana ou 30 dias. As contas moram em
 * `lib/nautilus/painel-do-gestor.ts`; esta página lê o período e o funil da URL
 * (para o link poder ser mandado a alguém) e desenha.
 *
 * `manager`, como Resultado por campanha: é o número da equipe inteira.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { isServiceRoleConfigured } from "@/lib/audit";
import { traduzir } from "@/lib/i18n/dicionario";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { formatarDuracao } from "@/lib/metrics/canais";
import {
  PERIODOS_DO_PAINEL,
  carregarPainel,
  janelaDoPeriodo,
  lerPeriodo,
  type ContagemDaAgenda,
  type MetaDeAgendas,
  type PeriodoDoPainel,
} from "@/lib/nautilus/painel-do-gestor";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { ArrowRight } from "@/lib/ui/icons";
import { carregarLigacoesDaIa } from "@/lib/voice/ligacao-ia/painel-carregar";
import type { ResumoDasLigacoesDaIa } from "@/lib/voice/ligacao-ia/painel";
import { carregarLigacoesDaEquipe, resumirLigacoesDaEquipe, type ResumoDasLigacoesDaEquipe } from "@/lib/voice/ligacoes-da-equipe-painel";

import { PlanilhaDasLigacoesDaIa } from "./_planilha-ligacoes-ia";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Painel do gestor" };

/** O nome de cada pessoa vem do cadastro de login, que a RLS não alcança. */
async function nomesDaEquipe(ids: string[]): Promise<Map<string, string>> {
  const nomes = new Map<string, string>();
  if (!isServiceRoleConfigured() || ids.length === 0) return nomes;
  const admin = createAdminClient();
  await Promise.all(
    ids.map(async (id) => {
      const { data } = await admin.auth.admin.getUserById(id);
      const u = data?.user;
      const nome = (u?.user_metadata?.full_name as string | undefined)?.trim() || u?.email || "";
      if (nome) nomes.set(id, nome);
    }),
  );
  return nomes;
}

export default async function PainelDoGestorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/403");

  const p = await searchParams;
  const periodo = lerPeriodo(p.periodo);
  const idioma = user.idioma;
  const t = (texto: string) => traduzir(texto, idioma);
  const tag = tagDeIdioma(idioma);
  const fuso = fusoUtilizavel(org.timezone);
  const moeda = org.currency || "BRL";
  const agora = new Date();

  const d = await carregarPainel(await createClient(), {
    orgId: org.orgId,
    fuso,
    agora,
    periodo,
    funilPedido: p.funil,
    moeda,
    nomeDaIa: t("IA"),
    nomesDaEquipe,
  });

  // As ligações da IA (6.6, Fase 4). As campanhas são tabela só de servidor, então
  // a leitura é pelo admin, filtrada pela organização ativa. Falhar aqui não
  // derruba o painel: a seção some.
  let ligacoesDaIa: ResumoDasLigacoesDaIa | null = null;
  if (isServiceRoleConfigured()) {
    const janela = janelaDoPeriodo(periodo, agora, fuso);
    ligacoesDaIa = await carregarLigacoesDaIa(createAdminClient(), {
      orgId: org.orgId,
      de: janela.de,
      ate: janela.ate,
      fuso,
      foraDeCampanha: t("Fora de campanha"),
    }).catch(() => null);
  }

  // As ligações da equipe por pessoa (o "por SDR" da Fase 4): o "Eu ligo" e o
  // "Ligar pelo WhatsApp". Mesmo molde da seção da IA: falhar faz a seção sumir.
  let ligacoesDaEquipe: ResumoDasLigacoesDaEquipe | null = null;
  if (isServiceRoleConfigured()) {
    const janela = janelaDoPeriodo(periodo, agora, fuso);
    ligacoesDaEquipe = await carregarLigacoesDaEquipe(createAdminClient(), { orgId: org.orgId, de: janela.de, ate: janela.ate })
      .then(async (ligacoes) => {
        const donos = [...new Set(ligacoes.map((l) => l.dono).filter((d): d is string => d !== null))];
        return resumirLigacoesDaEquipe(ligacoes, await nomesDaEquipe(donos), t("Pessoa que saiu da equipe"));
      })
      .catch(() => null);
  }

  const dinheiro = (centavos: number, m = moeda) =>
    new Intl.NumberFormat(tag, { style: "currency", currency: m, maximumFractionDigits: 0 }).format(centavos / 100);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const ha = (iso: string) => {
    const min = Math.max(1, Math.round((agora.getTime() - new Date(iso).getTime()) / 60_000));
    const haTempo = (tempo: string) => t("há {tempo}").replace("{tempo}", tempo);
    if (min < 60) return haTempo(`${min} min`);
    const h = Math.round(min / 60);
    if (h < 24) return haTempo(`${h} h`);
    return haTempo(`${Math.round(h / 24)} ${t("dias")}`);
  };
  const link = (mudar: Record<string, string>) => {
    const q = new URLSearchParams({ periodo, ...(p.funil ? { funil: p.funil } : {}), ...mudar });
    return `?${q.toString()}`;
  };
  const filtro = (ativo: boolean) =>
    ativo
      ? "rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent"
      : "rounded-md px-3 py-1.5 text-sm text-text-muted hover:bg-surface-elevated hover:text-text";
  const rotuloDoPeriodo: Record<PeriodoDoPainel, string> = {
    hoje: t("Hoje"),
    semana: t("Esta semana"),
    "30dias": t("30 dias"),
  };
  const naoCarregou = <p className="text-sm text-text-muted">{t("Não foi possível carregar agora.")}</p>;

  const agenda = d.agenda.dados;
  const vendas = d.vendas.dados;
  const valorDasVendas = vendas
    ? [...vendas.valorPorMoeda.entries()].map(([m, c]) => dinheiro(c, m)).join(" + ")
    : "";

  const cartoes: { rotulo: string; valor: string; detalhe?: string; alerta?: boolean; falhou: boolean }[] = [
    {
      rotulo: t("Agendas marcadas"),
      valor: String(agenda?.marcadas.total ?? 0),
      detalhe: agenda
        ? [
            t("{n} pela equipe").replace("{n}", String(agenda.marcadas.equipe)),
            t("{n} pela IA").replace("{n}", String(agenda.marcadas.ia)),
            ...(agenda.marcadas.cliente ? [t("{n} pelo cliente").replace("{n}", String(agenda.marcadas.cliente))] : []),
          ].join(", ")
        : undefined,
      falhou: d.agenda.falhou,
    },
    {
      rotulo: t("Agendas a acontecer"),
      valor: String(agenda?.aAcontecer ?? 0),
      detalhe: periodo === "30dias" ? t("Nos próximos 30 dias") : periodo === "semana" ? t("Até domingo") : t("Até o fim do dia"),
      falhou: d.agenda.falhou,
    },
    {
      rotulo: t("Agendas realizadas"),
      valor: String(agenda?.realizadas ?? 0),
      detalhe:
        agenda?.comparecimento != null
          ? t("{taxa} de comparecimento").replace("{taxa}", pct(agenda.comparecimento))
          : t("Sem desfecho registrado ainda"),
      falhou: d.agenda.falhou,
    },
    {
      rotulo: t("Faltas"),
      valor: String(agenda?.faltas ?? 0),
      detalhe: t("Quem não veio no horário marcado"),
      alerta: (agenda?.faltas ?? 0) > 0,
      falhou: d.agenda.falhou,
    },
    {
      rotulo: t("Sem registro"),
      valor: String(agenda?.semRegistro ?? 0),
      detalhe: t("Já passaram e ninguém marcou se a pessoa veio"),
      alerta: (agenda?.semRegistro ?? 0) > 0,
      falhou: d.agenda.falhou,
    },
    {
      rotulo: t("Negócios novos"),
      valor: String(d.negociosNovos.dados ?? 0),
      falhou: d.negociosNovos.falhou,
    },
    {
      rotulo: t("Vendas"),
      valor: String(vendas?.total ?? 0),
      detalhe: valorDasVendas || t("Sem valor registrado"),
      falhou: d.vendas.falhou,
    },
    {
      rotulo: t("Esperando resposta agora"),
      valor: String(d.esperando.dados?.total ?? 0),
      detalhe: d.esperando.dados?.desde
        ? t("A mais antiga, {tempo}").replace("{tempo}", ha(d.esperando.dados.desde))
        : t("Ninguém esperando"),
      alerta: (d.esperando.dados?.total ?? 0) > 0,
      falhou: d.esperando.falhou,
    },
  ];

  const funil = d.funil.dados;
  const maiorEtapa = Math.max(1, ...(funil?.etapas.map((e) => e.abertos) ?? [0]));
  const totalAberto = funil?.etapas.reduce((s, e) => s + e.abertos, 0) ?? 0;

  const hoje = d.agendaDeHoje.dados;
  const equipe = d.equipe.dados ?? [];
  const nomePor = new Map(equipe.filter((l) => l.userId).map((l) => [l.userId as string, l.nome]));
  const agendaDeHoje = hoje
    ? [...hoje.porResponsavel.entries()]
        .map(([id, c]) => ({ id, nome: id ? nomePor.get(id) || t("Pessoa da equipe") : t("Sem responsável"), c }))
        .sort((a, b) => total(b.c) - total(a.c) || a.nome.localeCompare(b.nome))
    : [];

  return (
    <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text">{t("Painel do gestor")}</h1>
        <p className="max-w-3xl text-sm text-text-muted">
          {t("Como a equipe está indo: agenda, funil, quem espera resposta e o resultado de cada pessoa.")}
        </p>
      </header>

      <nav aria-label={t("Período")} className="flex flex-wrap items-center gap-1" data-periodo={periodo}>
        <span className="mr-2 text-xs font-medium uppercase tracking-wide text-text-muted">{t("Período")}</span>
        {PERIODOS_DO_PAINEL.map((x) => (
          <Link key={x} href={link({ periodo: x })} aria-current={x === periodo ? "page" : undefined} className={filtro(x === periodo)}>
            {rotuloDoPeriodo[x]}
          </Link>
        ))}
      </nav>

      <MetaDasAgendas
        meta={d.metaDeAgendas.dados}
        falhou={d.metaDeAgendas.falhou || d.agenda.falhou}
        marcadas={agenda?.marcadas.total ?? 0}
        periodo={periodo}
        t={t}
      />

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={t("Números do período")}>
        {cartoes.map((c) => (
          <div key={c.rotulo} className="flex min-w-0 flex-col rounded-lg border border-border bg-surface p-4">
            <dt className="text-xs text-text-muted">{c.rotulo}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-text">{c.falhou ? "—" : c.valor}</dd>
            {c.falhou ? (
              <dd className="mt-1 text-xs text-text-muted">{t("Não foi possível carregar agora.")}</dd>
            ) : c.detalhe ? (
              <dd className={c.alerta ? "mt-1 text-xs text-warning-fg" : "mt-1 text-xs text-text-muted"}>{c.detalhe}</dd>
            ) : null}
          </div>
        ))}
      </dl>

      {agenda?.cortado || vendas?.cortado ? (
        <p className="rounded-md bg-warning-bg p-3 text-sm text-warning-fg">
          {t("O período tem muitos registros e foi cortado em 5.000. Escolha um período menor.")}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Secao titulo={t("Funil por etapa")} rodape={{ href: "/app/kanban", rotulo: t("Abrir funil") }}>
          {!funil ? (
            naoCarregou
          ) : (
            <div className="flex flex-col gap-3">
              {funil.funis.length > 1 ? (
                <nav aria-label={t("Funil")} className="flex flex-wrap gap-1">
                  {funil.funis.map((f) => (
                    <Link
                      key={f.id}
                      href={link({ funil: f.id })}
                      aria-current={f.id === funil.escolhido ? "page" : undefined}
                      className={filtro(f.id === funil.escolhido)}
                    >
                      {f.nome}
                    </Link>
                  ))}
                </nav>
              ) : null}
              <p className="text-sm text-text-muted">
                {t("{total} negócios abertos agora").replace("{total}", String(totalAberto))}
              </p>
              {funil.etapas.length === 0 ? (
                <p className="text-sm text-text-muted">{t("Nenhuma etapa configurada.")}</p>
              ) : (
                <ul className="flex flex-col gap-2" data-funil="">
                  {funil.etapas.map((e) => (
                    <li key={e.id} className="flex items-center gap-3">
                      <span className="w-28 shrink-0 truncate text-sm md:w-40">{e.nome}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div
                          className={e.perdido ? "h-full rounded-full bg-error" : e.ganho ? "h-full rounded-full bg-success" : "h-full rounded-full bg-primary"}
                          style={{ width: `${(e.abertos / maiorEtapa) * 100}%` }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-right text-sm tabular-nums">{e.abertos}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Secao>

        <Secao titulo={t("Agenda de hoje da equipe")} rodape={{ href: "/app/agenda", rotulo: t("Abrir agenda") }}>
          {!hoje ? (
            naoCarregou
          ) : agendaDeHoje.length === 0 ? (
            <p className="text-sm text-text-muted">{t("Nenhum compromisso marcado para hoje.")}</p>
          ) : (
            <table className="w-full text-sm max-md:block" data-agenda-de-hoje="">
              <thead className="text-left text-xs text-text-muted max-md:hidden">
                <tr>
                  <th className="py-2 pr-2 font-medium">{t("Responsável")}</th>
                  <th className="px-2 py-2 text-right font-medium">{t("A acontecer")}</th>
                  <th className="px-2 py-2 text-right font-medium">{t("Realizadas")}</th>
                  <th className="px-2 py-2 text-right font-medium">{t("Faltas")}</th>
                  <th className="py-2 pl-2 text-right font-medium">{t("Sem registro")}</th>
                </tr>
              </thead>
              <tbody className="max-md:block">
                {agendaDeHoje.map((l) => (
                  <tr
                    key={l.id ?? "sem"}
                    className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-1 max-md:py-3"
                  >
                    <td className="max-w-0 truncate py-2 pr-2 font-medium max-md:col-span-2 max-md:max-w-none max-md:p-0">{l.nome}</td>
                    <Num rotulo={t("A acontecer")}>{l.c.aAcontecer}</Num>
                    <Num rotulo={t("Realizadas")}>{l.c.realizadas}</Num>
                    <Num rotulo={t("Faltas")}>{l.c.faltas}</Num>
                    <Num rotulo={t("Sem registro")} alerta={l.c.semRegistro > 0}>
                      {l.c.semRegistro}
                    </Num>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Secao>
      </div>

      {ligacoesDaEquipe && ligacoesDaEquipe.total > 0 ? (
        <LigacoesDaEquipe resumo={ligacoesDaEquipe} titulo={`${t("Ligações da equipe")} · ${rotuloDoPeriodo[periodo]}`} t={t} pct={pct} />
      ) : null}

      {ligacoesDaIa && ligacoesDaIa.total > 0 ? (
        <LigacoesDaIa resumo={ligacoesDaIa} titulo={`${t("Ligações da IA")} · ${rotuloDoPeriodo[periodo]}`} periodo={periodo} t={t} pct={pct} />
      ) : null}

      <Secao
        titulo={`${t("Resultado por pessoa")} · ${rotuloDoPeriodo[periodo]}`}
        rodape={{ href: "/app/metrics", rotulo: t("Ver o desempenho de 30 dias") }}
      >
        {d.equipe.falhou ? (
          naoCarregou
        ) : equipe.length === 0 ? (
          <p className="text-sm text-text-muted">{t("Ninguém da equipe teve atividade no período.")}</p>
        ) : (
          <table className="w-full text-sm max-md:block" data-equipe="">
            <thead className="text-left text-xs text-text-muted max-md:hidden">
              <tr>
                <th className="py-2 pr-2 font-medium">{t("Pessoa")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Marcou")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Realizadas")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Faltas")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Conversas")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("1ª resposta")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Ganhos")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Perdidos")}</th>
                <th className="py-2 pl-2 text-right font-medium">{t("Valor ganho")}</th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {equipe.map((l) => (
                <tr
                  key={l.userId ?? "ia"}
                  className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-1 max-md:py-3"
                  data-pessoa={l.userId ?? "ia"}
                >
                  <td className="py-2 pr-2 font-medium max-md:col-span-2 max-md:p-0">{l.nome || t("Pessoa da equipe")}</td>
                  <Num rotulo={t("Marcou")}>{l.marcou}</Num>
                  <Num rotulo={t("Realizadas")}>{l.userId ? l.agenda.realizadas : "—"}</Num>
                  <Num rotulo={t("Faltas")}>{l.userId ? l.agenda.faltas : "—"}</Num>
                  <Num rotulo={t("Conversas")}>{l.conversas ?? "—"}</Num>
                  <Num rotulo={t("1ª resposta")}>{formatarDuracao(l.primeiraRespostaMediana)}</Num>
                  <Num rotulo={t("Ganhos")}>{l.ganhos}</Num>
                  <Num rotulo={t("Perdidos")}>{l.perdidos ?? "—"}</Num>
                  <Num rotulo={t("Valor ganho")}>{dinheiro(l.valorGanhoCentavos)}</Num>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-text-muted">
          {t(
            "Marcou conta as agendas que a pessoa criou no período. Realizadas e faltas contam as agendas em que ela é a responsável. A 1ª resposta é a mediana do tempo até a primeira mensagem dela em cada conversa.",
          )}
        </p>
      </Secao>
    </div>
  );
}

/**
 * A meta de agendas contra o que foi marcado no período. Sem meta, a faixa
 * ensina onde definir; no fim de semana, diz que a meta conta de segunda a sexta.
 */
function MetaDasAgendas({
  meta,
  falhou,
  marcadas,
  periodo,
  t,
}: {
  meta: MetaDeAgendas | null;
  falhou: boolean;
  marcadas: number;
  periodo: PeriodoDoPainel;
  t: (s: string) => string;
}) {
  const caixa = "flex flex-col gap-2 rounded-lg border border-border bg-surface p-4";
  if (falhou || !meta) {
    return (
      <section className={caixa} aria-label={t("Meta de agendas")} data-meta-de-agendas="falhou">
        <p className="text-sm text-text-muted">{t("Não foi possível carregar agora.")}</p>
      </section>
    );
  }
  if (meta.porDia === null || meta.alvo === null) {
    return (
      <section className={caixa} aria-label={t("Meta de agendas")} data-meta-de-agendas="sem-meta">
        <p className="text-sm text-text-muted">
          {t("A empresa ainda não tem meta de agendas por dia.")}{" "}
          <Link href="/app/settings/metas" className="font-medium text-accent hover:underline">
            {t("Definir a meta de agendas")}
          </Link>
        </p>
      </section>
    );
  }
  if (meta.alvo === 0) {
    return (
      <section className={caixa} aria-label={t("Meta de agendas")} data-meta-de-agendas="sem-dia-util">
        <p className="text-sm text-text-muted">
          {t("Hoje não é dia útil. A meta de {n} agendas por dia conta de segunda a sexta.").replace(
            "{n}",
            String(meta.porDia),
          )}
        </p>
      </section>
    );
  }
  const pct = Math.round((marcadas / meta.alvo) * 100);
  const bateu = marcadas >= meta.alvo;
  const conta =
    periodo === "hoje"
      ? t("meta de hoje")
      : t("{dias} dias úteis × {n} por dia").replace("{dias}", String(meta.diasUteis)).replace("{n}", String(meta.porDia));
  return (
    <section className={caixa} aria-label={t("Meta de agendas")} data-meta-de-agendas="com-meta">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold text-text">{t("Meta de agendas")}</h2>
        <span className="text-xs text-text-muted">{conta}</span>
      </div>
      <p className="text-2xl font-semibold tabular-nums text-text">
        {marcadas}
        <span className="text-base font-normal text-text-muted"> / {meta.alvo}</span>
        <span className={bateu ? "ml-2 text-sm font-medium text-success-fg" : "ml-2 text-sm font-medium text-text-muted"}>
          {bateu ? t("Meta batida") : `${pct}%`}
        </span>
      </p>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={t("Meta de agendas")}
        aria-valuemin={0}
        aria-valuemax={meta.alvo}
        aria-valuenow={Math.min(marcadas, meta.alvo)}
      >
        <div
          className={bateu ? "h-full rounded-full bg-success" : "h-full rounded-full bg-accent"}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      <p className="text-xs text-text-muted">
        {bateu
          ? t("Agendas marcadas no período, pela equipe, pela IA e pelo cliente.")
          : t("Faltam {n} agendas. Contam as marcadas no período, pela equipe, pela IA e pelo cliente.").replace(
              "{n}",
              String(meta.alvo - marcadas),
            )}
      </p>
    </section>
  );
}

function total(c: ContagemDaAgenda): number {
  return c.aAcontecer + c.realizadas + c.faltas + c.semRegistro;
}

/**
 * As ligações da IA no período (6.6, Fase 4): os números do topo, a tabela por
 * campanha e a taxa de atendimento por faixa de horário, para escolher a melhor
 * hora de ligar.
 */
function LigacoesDaEquipe({
  resumo,
  titulo,
  t,
  pct,
}: {
  resumo: ResumoDasLigacoesDaEquipe;
  titulo: string;
  t: (texto: string) => string;
  pct: (x: number) => string;
}) {
  // Abaixo de um minuto, em segundos: "0 min" escondia a ligação curta que aconteceu.
  const min = (s: number) => (s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
  return (
    <Secao titulo={titulo} rodape={{ href: "/app/calls", rotulo: t("Abrir Chamadas") }}>
      <table className="w-full text-sm max-md:block" data-ligacoes-da-equipe="">
        <thead className="text-left text-xs text-text-muted max-md:hidden">
          <tr>
            <th className="py-2 pr-2 font-medium">{t("Pessoa")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("Ligações")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("Atendidas")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("Tempo falado")}</th>
            <th className="px-2 py-2 text-right font-medium">{t("Marcaram horário")}</th>
            <th className="py-2 pl-2 text-right font-medium">{t("Pelo WhatsApp")}</th>
          </tr>
        </thead>
        <tbody className="max-md:block">
          {resumo.porPessoa.map((p) => (
            <tr
              key={p.id ?? "sem-dono"}
              className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-1 max-md:py-3"
              data-pessoa={p.id ?? "sem-dono"}
            >
              <td className="py-2 pr-2 font-medium max-md:col-span-2 max-md:p-0">{p.nome}</td>
              <Num rotulo={t("Ligações")}>{p.ligacoes}</Num>
              <Num rotulo={t("Atendidas")}>
                {p.atendidas}
                {p.ligacoes > 0 ? <span className="ml-1 text-xs text-text-muted">({pct(p.atendidas / p.ligacoes)})</span> : null}
              </Num>
              <Num rotulo={t("Tempo falado")}>{min(p.tempoFaladoS)}</Num>
              <Num rotulo={t("Marcaram horário")}>{p.marcaramHorario}</Num>
              <Num rotulo={t("Pelo WhatsApp")}>{p.peloWhatsapp}</Num>
            </tr>
          ))}
        </tbody>
      </table>
    </Secao>
  );
}

function LigacoesDaIa({
  resumo,
  titulo,
  periodo,
  t,
  pct,
}: {
  resumo: ResumoDasLigacoesDaIa;
  titulo: string;
  periodo: PeriodoDoPainel;
  t: (texto: string) => string;
  pct: (x: number) => string;
}) {
  const minutos = Math.round(resumo.tempoFaladoS / 60);
  const numeros = [
    { rotulo: t("Ligações"), valor: String(resumo.concluidas) },
    {
      rotulo: t("Atendidas"),
      valor: String(resumo.atendidas),
      detalhe: resumo.taxaDeAtendimento === null ? undefined : t("{taxa} de atendimento").replace("{taxa}", pct(resumo.taxaDeAtendimento)),
    },
    { rotulo: t("Tempo falado"), valor: `${minutos} min` },
    { rotulo: t("Nota média da conversa"), valor: resumo.notaMedia === null ? "—" : String(resumo.notaMedia).replace(".", ",") },
  ];
  return (
    <Secao titulo={titulo} rodape={{ href: "/app/calls/campanhas", rotulo: t("Abrir campanhas de ligação") }}>
      <div className="flex flex-col gap-4" data-ligacoes-ia="">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {numeros.map((n) => (
            <div key={n.rotulo} className="flex min-w-0 flex-col">
              <dt className="text-xs text-text-muted">{n.rotulo}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-text">{n.valor}</dd>
              {n.detalhe ? <dd className="text-xs text-text-muted">{n.detalhe}</dd> : null}
            </div>
          ))}
        </dl>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-text">{t("Por campanha")}</h3>
            <PlanilhaDasLigacoesDaIa resumo={resumo} arquivo={`ligacoes-da-ia-${periodo}.csv`} />
          </div>
          <table className="w-full text-sm max-md:block" data-por-campanha="">
            <thead className="text-left text-xs text-text-muted max-md:hidden">
              <tr>
                <th className="py-2 pr-2 font-medium">{t("Campanha")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Ligações")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Atendidas")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Números validados")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Qualificados")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Confirmaram")}</th>
                <th className="px-2 py-2 text-right font-medium">{t("Acordos")}</th>
                <th className="py-2 pl-2 text-right font-medium">{t("Nota média")}</th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {resumo.porCampanha.map((c) => (
                <tr
                  key={c.id ?? "fora"}
                  className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-1 max-md:py-3"
                  data-campanha={c.id ?? "fora"}
                >
                  <td className="py-2 pr-2 font-medium max-md:col-span-2 max-md:p-0">{c.nome}</td>
                  <Num rotulo={t("Ligações")}>{c.ligacoes}</Num>
                  <Num rotulo={t("Atendidas")}>
                    {c.atendidas}
                    {c.ligacoes > 0 ? <span className="ml-1 text-xs text-text-muted">({pct(c.atendidas / c.ligacoes)})</span> : null}
                  </Num>
                  <Num rotulo={t("Números validados")}>{c.validadas}</Num>
                  <Num rotulo={t("Qualificados")}>{c.qualificadas}</Num>
                  <Num rotulo={t("Confirmaram")}>{c.confirmaram}</Num>
                  <Num rotulo={t("Acordos")}>{c.acordos}</Num>
                  <Num rotulo={t("Nota média")}>{c.notaMedia === null ? "—" : String(c.notaMedia).replace(".", ",")}</Num>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {resumo.porFaixa.length > 0 ? (
          <div className="flex flex-col gap-2" data-por-faixa="">
            <h3 className="text-sm font-medium text-text">{t("Atendimento por horário")}</h3>
            <ul className="flex flex-col gap-1.5">
              {resumo.porFaixa.map((f) => (
                <li key={f.inicio} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 text-sm">
                  <span className="text-text-muted">{t("{de}h às {ate}h").replace("{de}", String(f.inicio)).replace("{ate}", String(f.inicio + 2))}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-surface-elevated" aria-hidden>
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${(f.atendidas / f.ligacoes) * 100}%` }} />
                  </span>
                  <span className="tabular-nums text-text">
                    {t("{a} de {n} atendidas").replace("{a}", String(f.atendidas)).replace("{n}", String(f.ligacoes))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Secao>
  );
}

/** Número que, no celular, vira "Rótulo valor" dentro do cartão da pessoa. */
function Num({ rotulo, alerta = false, children }: { rotulo: string; alerta?: boolean; children: ReactNode }) {
  return (
    <td
      data-rotulo={rotulo}
      className={`px-2 py-2 text-right tabular-nums max-md:p-0 max-md:text-left max-md:before:mr-1 max-md:before:text-text-muted max-md:before:content-[attr(data-rotulo)]${alerta ? " text-warning-fg" : ""}`}
    >
      {children}
    </td>
  );
}

function Secao({ titulo, rodape, children }: { titulo: string; rodape: { href: string; rotulo: string }; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-border bg-surface" aria-label={titulo}>
      <h2 className="px-4 pt-4 text-sm font-semibold text-text">{titulo}</h2>
      <div className="flex-1 overflow-hidden px-4 py-3">{children}</div>
      <Link
        href={rodape.href}
        className="flex min-h-11 items-center gap-1 border-t border-border px-4 text-sm font-medium text-accent hover:underline"
      >
        {rodape.rotulo}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </section>
  );
}
