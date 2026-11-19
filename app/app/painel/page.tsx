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
 *
 * Base E (Etapa 8): o título é da casca ("Resultados"), o período é controle
 * segmentado no cabeçalho dela (no celular, no conteúdo), os números são
 * `CartaoDeNumero`, a meta é `BarraDeProgresso`, a equipe aparece em cartões
 * por pessoa (com a linha da IA) e as tabelas são a tabela da fundação. Só
 * entra o que `carregarPainel` e as duas leituras de ligações já devolvem.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { SeletorCompacto } from "@/components/analise/SeletorCompacto";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  type LinhaDaEquipe,
  type MetaDeAgendas,
  type PeriodoDoPainel,
} from "@/lib/nautilus/painel-do-gestor";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { ArrowRight, Sparkle } from "@/lib/ui/icons";
import { carregarLigacoesDaIa } from "@/lib/voice/ligacao-ia/painel-carregar";
import type { ResumoDasLigacoesDaIa } from "@/lib/voice/ligacao-ia/painel";
import {
  carregarLigacoesDaEquipe,
  resumirLigacoesDaEquipe,
  type ResumoDasLigacoesDaEquipe,
} from "@/lib/voice/ligacoes-da-equipe-painel";

import { PlanilhaDasLigacoesDaIa } from "./_planilha-ligacoes-ia";
import { VazioDoPainel } from "./_vazio";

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
  const adminDaPlataforma = user.is_platform_admin && !user.support;
  if (!adminDaPlataforma && ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/403");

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
    ligacoesDaEquipe = await carregarLigacoesDaEquipe(createAdminClient(), {
      orgId: org.orgId,
      de: janela.de,
      ate: janela.ate,
    })
      .then(async (ligacoes) => {
        const donos = [
          ...new Set(ligacoes.map((l) => l.dono).filter((d): d is string => d !== null)),
        ];
        return resumirLigacoesDaEquipe(
          ligacoes,
          await nomesDaEquipe(donos),
          t("Pessoa que saiu da equipe"),
        );
      })
      .catch(() => null);
  }

  const dinheiro = (centavos: number, m = moeda) =>
    new Intl.NumberFormat(tag, { style: "currency", currency: m, maximumFractionDigits: 0 }).format(
      centavos / 100,
    );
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
  const rotuloDoPeriodo: Record<PeriodoDoPainel, string> = {
    hoje: t("Hoje"),
    semana: t("Esta semana"),
    "30dias": t("30 dias"),
  };
  const naoCarregouTexto = t("Não foi possível carregar agora.");
  const naoCarregou = <p className="text-sm text-muted-foreground">{naoCarregouTexto}</p>;
  /** O período em controle segmentado. `cheio` é o do celular: ocupa a largura. */
  const periodos = (cheio: boolean) => (
    <div className={cheio ? `${trilhoSegmentado} flex w-full` : trilhoSegmentado}>
      {PERIODOS_DO_PAINEL.map((x) => (
        <Link
          key={x}
          href={link({ periodo: x })}
          aria-current={x === periodo ? "page" : undefined}
          className={
            cheio
              ? `${opcaoSegmentada(x === periodo)} flex-1 justify-center`
              : opcaoSegmentada(x === periodo)
          }
        >
          {rotuloDoPeriodo[x]}
        </Link>
      ))}
    </div>
  );

  const agenda = d.agenda.dados;
  const vendas = d.vendas.dados;
  const valorDasVendas = vendas
    ? [...vendas.valorPorMoeda.entries()].map(([m, c]) => dinheiro(c, m)).join(" + ")
    : "";
  const esperando = d.esperando.dados;

  const cartoes: {
    id: string;
    rotulo: string;
    /** O rótulo do celular, onde cabem três cartões por linha. */
    curto: string;
    valor: string;
    detalhe?: string;
    alerta?: boolean;
    /** O detalhe vira selo âmbar, como o "a mais antiga" do desenho. */
    emSelo?: boolean;
    href: string;
    falhou: boolean;
  }[] = [
    {
      id: "marcadas",
      rotulo: t("Agendas marcadas"),
      curto: t("Marcadas"),
      valor: String(agenda?.marcadas.total ?? 0),
      detalhe: agenda
        ? [
            t("{n} pela equipe").replace("{n}", String(agenda.marcadas.equipe)),
            t("{n} pela IA").replace("{n}", String(agenda.marcadas.ia)),
            ...(agenda.marcadas.cliente
              ? [t("{n} pelo cliente").replace("{n}", String(agenda.marcadas.cliente))]
              : []),
          ].join(", ")
        : undefined,
      href: "/app/agenda",
      falhou: d.agenda.falhou,
    },
    {
      id: "a-acontecer",
      rotulo: t("Agendas a acontecer"),
      curto: t("A acontecer"),
      valor: String(agenda?.aAcontecer ?? 0),
      detalhe:
        periodo === "30dias"
          ? t("Nos próximos 30 dias")
          : periodo === "semana"
            ? t("Até domingo")
            : t("Até o fim do dia"),
      href: "/app/agenda",
      falhou: d.agenda.falhou,
    },
    {
      id: "realizadas",
      rotulo: t("Agendas realizadas"),
      curto: t("Realizadas"),
      valor: String(agenda?.realizadas ?? 0),
      detalhe:
        agenda?.comparecimento != null
          ? t("{taxa} de comparecimento").replace("{taxa}", pct(agenda.comparecimento))
          : t("Sem desfecho registrado ainda"),
      href: "/app/agenda",
      falhou: d.agenda.falhou,
    },
    {
      id: "faltas",
      rotulo: t("Faltas"),
      curto: t("Faltas"),
      valor: String(agenda?.faltas ?? 0),
      detalhe: t("Quem não veio no horário marcado"),
      alerta: (agenda?.faltas ?? 0) > 0,
      href: "/app/agenda",
      falhou: d.agenda.falhou,
    },
    {
      id: "sem-registro",
      rotulo: t("Sem registro"),
      curto: t("Sem registro"),
      valor: String(agenda?.semRegistro ?? 0),
      detalhe: t("Já passaram e ninguém marcou se a pessoa veio"),
      alerta: (agenda?.semRegistro ?? 0) > 0,
      href: "/app/agenda",
      falhou: d.agenda.falhou,
    },
    {
      id: "negocios-novos",
      rotulo: t("Negócios novos"),
      curto: t("Novos"),
      valor: String(d.negociosNovos.dados ?? 0),
      href: "/app/kanban",
      falhou: d.negociosNovos.falhou,
    },
    {
      id: "vendas",
      rotulo: t("Vendas"),
      curto: t("Vendas"),
      valor: String(vendas?.total ?? 0),
      detalhe: valorDasVendas || t("Sem valor registrado"),
      href: "/app/kanban",
      falhou: d.vendas.falhou,
    },
    {
      id: "esperando",
      rotulo: t("Esperando resposta agora"),
      curto: t("Esperando"),
      valor: String(esperando?.total ?? 0),
      detalhe: esperando?.desde
        ? t("A mais antiga, {tempo}").replace("{tempo}", ha(esperando.desde))
        : t("Ninguém esperando"),
      alerta: (esperando?.total ?? 0) > 0,
      emSelo: Boolean(esperando?.desde),
      href: "/app/inbox",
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
        .map(([id, c]) => ({
          id,
          nome: id ? nomePor.get(id) || t("Pessoa da equipe") : t("Sem responsável"),
          c,
        }))
        .sort((a, b) => total(b.c) - total(a.c) || a.nome.localeCompare(b.nome))
    : [];
  const nomeDe = (l: LinhaDaEquipe) => l.nome || t("Pessoa da equipe");
  /** A linha curta da pessoa no celular: "18 conversas · 3 agendas". */
  const resumoDaPessoa = (l: LinhaDaEquipe) =>
    [
      ...(l.conversas === null
        ? []
        : [
            (l.conversas === 1 ? t("{n} conversa") : t("{n} conversas")).replace(
              "{n}",
              String(l.conversas),
            ),
          ]),
      (l.marcou === 1 ? t("{n} agenda") : t("{n} agendas")).replace("{n}", String(l.marcou)),
    ].join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-[1400px] min-w-0 flex-col gap-4">
      <h2 className="sr-only">{t("Painel do gestor")}</h2>
      <NoCabecalho>
        <nav aria-label={t("Período")} className="max-lg:hidden" data-periodo={periodo}>
          {periodos(false)}
        </nav>
        {/* Abaixo de `lg` o período é um seletor só, ao lado do título: numa
            linha própria ele empurrava os números para baixo da dobra. */}
        <div className="lg:hidden" data-periodo={periodo}>
          <SeletorCompacto
            rotulo={t("Período")}
            valor={periodo}
            opcoes={PERIODOS_DO_PAINEL.map((x) => ({
              id: x,
              rotulo: rotuloDoPeriodo[x],
              href: link({ periodo: x }),
            }))}
          />
        </div>
      </NoCabecalho>

      <MetaDasAgendas
        meta={d.metaDeAgendas.dados}
        falhou={d.metaDeAgendas.falhou || d.agenda.falhou}
        marcadas={agenda?.marcadas.total ?? 0}
        periodo={periodo}
        t={t}
      />

      {/* Celular: três números por linha, rótulo curto em cinza e número médio,
          como no desenho. A frase de apoio fica no computador. */}
      <section
        className="grid grid-cols-3 gap-2.5 md:hidden"
        aria-label={t("Números do período")}
        data-numeros-curtos=""
      >
        {cartoes.map((c) => (
          <Link
            key={c.id}
            href={c.href}
            className="flex min-h-11 min-w-0 flex-col gap-1 rounded-xl bg-surface p-3 shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            {/* Mesmo rótulo dos outros sete, com um ponto âmbar quando há
                alguém esperando: em selo, a linha era mais alta e o número
                descia (o tratamento do "A confirmar" da Agenda). */}
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] leading-snug text-muted-foreground">
              {c.emSelo && !c.falhou ? (
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
              ) : null}
              <span className="truncate">{c.curto}</span>
            </span>
            <span className="ds-numero-medio truncate text-foreground">
              {c.falhou ? "—" : c.valor}
            </span>
            {c.falhou ? <span className="sr-only">{naoCarregouTexto}</span> : null}
          </Link>
        ))}
      </section>

      <section
        className="grid grid-cols-2 gap-4 max-md:hidden xl:grid-cols-4"
        aria-label={t("Números do período")}
        data-numeros=""
      >
        {cartoes.map((c) => (
          <CartaoDeNumero
            key={c.id}
            rotulo={c.rotulo}
            valor={c.valor}
            href={c.href}
            falhou={c.falhou ? naoCarregouTexto : undefined}
            // Todo aviso âmbar sai em selo, o mesmo desenho do "a mais antiga":
            // "Sem registro" e "Faltas" diziam o mesmo tipo de alerta em texto
            // âmbar solto, ao lado de um cartão que o dizia em selo.
            apoio={c.detalhe && !c.emSelo && !c.alerta ? c.detalhe : undefined}
            selo={
              c.detalhe && (c.emSelo || c.alerta) ? (
                // Só não quebra onde o cartão é largo: no celular o selo passaria da borda.
                <Badge variant="warning" className={c.emSelo ? "xl:whitespace-nowrap" : undefined}>
                  {c.detalhe}
                </Badge>
              ) : undefined
            }
          />
        ))}
      </section>

      {agenda?.cortado || vendas?.cortado ? (
        <p className="rounded-xl bg-warning-bg px-4 py-3 text-sm text-warning-fg">
          {t("O período tem muitos registros e foi cortado em 5.000. Escolha um período menor.")}
        </p>
      ) : null}

      {!d.equipe.falhou && equipe.length > 0 ? (
        <section
          className="flex flex-col gap-3"
          aria-label={`${t("Equipe")} · ${rotuloDoPeriodo[periodo]}`}
          data-equipe-em-cartoes=""
        >
          {/* Sem `px-1`, na borda dos cartões; `mb-1` deixa 16px até eles. */}
          <h2 className="ds-titulo-de-cartao mb-1 text-foreground">
            {t("Equipe")} · {rotuloDoPeriodo[periodo]}
          </h2>
          {/* Celular: uma lista só, uma linha por pessoa, como no desenho. */}
          <Card className="px-4 md:hidden">
            <ul className="divide-y divide-border">
              {equipe.map((l) => (
                <li key={l.userId ?? "ia"} className="flex min-h-[64px] items-center gap-3 py-3">
                  <AvatarDaPessoa linha={l} nome={nomeDe(l)} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground lg:text-sm">
                    {nomeDe(l)}
                  </span>
                  <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                    {resumoDaPessoa(l)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          {/* Computador: um cartão por pessoa, lado a lado, com a linha da IA no fim. */}
          <ul className="grid grid-cols-2 gap-4 max-md:hidden xl:grid-cols-4">
            {equipe.map((l) => (
              <li key={l.userId ?? "ia"} className="min-w-0">
                <Card className="flex h-full flex-col gap-4 p-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarDaPessoa linha={l} nome={nomeDe(l)} />
                    <span className="ds-titulo-de-cartao min-w-0 truncate text-foreground">
                      {nomeDe(l)}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                    <NumeroDaPessoa rotulo={t("Conversas")}>{l.conversas ?? "—"}</NumeroDaPessoa>
                    <NumeroDaPessoa rotulo={t("1ª resposta")}>
                      {formatarDuracao(l.primeiraRespostaMediana)}
                    </NumeroDaPessoa>
                    <NumeroDaPessoa rotulo={t("Marcou")}>{l.marcou}</NumeroDaPessoa>
                    <NumeroDaPessoa rotulo={t("Ganhos")}>{l.ganhos}</NumeroDaPessoa>
                  </dl>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Secao
          titulo={t("Funil por etapa")}
          rodape={{ href: "/app/kanban", rotulo: t("Abrir funil") }}
        >
          {!funil ? (
            naoCarregou
          ) : (
            <div className="flex flex-col gap-3">
              {funil.funis.length > 1 ? (
                <nav aria-label={t("Funil")} className={trilhoSegmentado}>
                  {funil.funis.map((f) => (
                    <Link
                      key={f.id}
                      href={link({ funil: f.id })}
                      aria-current={f.id === funil.escolhido ? "page" : undefined}
                      className={opcaoSegmentada(f.id === funil.escolhido)}
                    >
                      {f.nome}
                    </Link>
                  ))}
                </nav>
              ) : null}
              {funil.etapas.length === 0 ? (
                <VazioDoPainel bloco="funil" titulo={t("Nenhuma etapa configurada.")} />
              ) : (
                <>
                  <p className="text-[13px] text-muted-foreground">
                    {t("{total} negócios abertos agora").replace("{total}", String(totalAberto))}
                  </p>
                  <ul className="flex flex-col gap-2.5" data-funil="">
                    {funil.etapas.map((e) => (
                      <li key={e.id} className="flex items-center gap-3">
                        <span className="w-28 shrink-0 truncate text-sm md:w-40">{e.nome}</span>
                        <BarraDeProgresso
                          rotulo={e.nome}
                          valor={e.abertos}
                          maximo={maiorEtapa}
                          tom={e.perdido ? "erro" : e.ganho ? "sucesso" : "destaque"}
                          className="min-w-0 flex-1"
                        />
                        <span className="w-10 shrink-0 text-right text-sm tabular-nums">
                          {e.abertos}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </Secao>

        <Secao
          titulo={t("Agenda de hoje da equipe")}
          rodape={{ href: "/app/agenda", rotulo: t("Abrir agenda") }}
        >
          {!hoje ? (
            naoCarregou
          ) : agendaDeHoje.length === 0 ? (
            <VazioDoPainel bloco="agenda" titulo={t("Nenhum compromisso marcado para hoje.")} />
          ) : (
            <Table className={TABELA} data-agenda-de-hoje="">
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead>{t("Responsável")}</TableHead>
                  <TableHead numerico>{t("A acontecer")}</TableHead>
                  <TableHead numerico>{t("Realizadas")}</TableHead>
                  <TableHead numerico>{t("Faltas")}</TableHead>
                  <TableHead numerico>{t("Sem registro")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {agendaDeHoje.map((l) => (
                  <TableRow key={l.id ?? "sem"} className={LINHA}>
                    <TableCell className="max-w-0 truncate font-medium max-md:col-span-2 max-md:max-w-none max-md:p-0">
                      {l.nome}
                    </TableCell>
                    <Num rotulo={t("A acontecer")}>{l.c.aAcontecer}</Num>
                    <Num rotulo={t("Realizadas")}>{l.c.realizadas}</Num>
                    <Num rotulo={t("Faltas")}>{l.c.faltas}</Num>
                    <Num rotulo={t("Sem registro")} alerta={l.c.semRegistro > 0}>
                      {l.c.semRegistro}
                    </Num>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Secao>
      </div>

      <Secao
        titulo={`${t("Resultado por pessoa")} · ${rotuloDoPeriodo[periodo]}`}
        rodape={{ href: "/app/metrics", rotulo: t("Ver o desempenho de 30 dias") }}
      >
        {d.equipe.falhou ? (
          naoCarregou
        ) : equipe.length === 0 ? (
          <VazioDoPainel
            bloco="equipe"
            titulo={t("Ninguém da equipe teve atividade no período.")}
          />
        ) : (
          <Table className={TABELA} data-equipe="">
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead>{t("Pessoa")}</TableHead>
                <TableHead numerico>{t("Marcou")}</TableHead>
                <TableHead numerico>{t("Realizadas")}</TableHead>
                <TableHead numerico>{t("Faltas")}</TableHead>
                <TableHead numerico>{t("Conversas")}</TableHead>
                <TableHead numerico>{t("1ª resposta")}</TableHead>
                <TableHead numerico>{t("Ganhos")}</TableHead>
                <TableHead numerico>{t("Perdidos")}</TableHead>
                <TableHead numerico>{t("Valor ganho")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {equipe.map((l) => (
                <TableRow key={l.userId ?? "ia"} className={LINHA} data-pessoa={l.userId ?? "ia"}>
                  <TableCell className="font-medium max-md:col-span-2 max-md:p-0">
                    <span className="flex min-w-0 items-center gap-3">
                      <AvatarDaPessoa linha={l} nome={nomeDe(l)} pequeno />
                      <span className="min-w-0 truncate">{nomeDe(l)}</span>
                    </span>
                  </TableCell>
                  <Num rotulo={t("Marcou")}>{l.marcou}</Num>
                  <Num rotulo={t("Realizadas")}>{l.userId ? l.agenda.realizadas : "—"}</Num>
                  <Num rotulo={t("Faltas")}>
                    {!l.userId ? (
                      "—"
                    ) : l.agenda.faltas > 0 ? (
                      <Badge variant="warning">{l.agenda.faltas}</Badge>
                    ) : (
                      l.agenda.faltas
                    )}
                  </Num>
                  <Num rotulo={t("Conversas")}>{l.conversas ?? "—"}</Num>
                  <Num rotulo={t("1ª resposta")}>
                    {l.primeiraRespostaMediana == null ? (
                      "—"
                    ) : (
                      <Badge variant="neutral" className="whitespace-nowrap">
                        {formatarDuracao(l.primeiraRespostaMediana)}
                      </Badge>
                    )}
                  </Num>
                  <Num rotulo={t("Ganhos")}>
                    {l.ganhos > 0 ? <Badge variant="success">{l.ganhos}</Badge> : l.ganhos}
                  </Num>
                  <Num rotulo={t("Perdidos")}>{l.perdidos ?? "—"}</Num>
                  <Num rotulo={t("Valor ganho")}>{dinheiro(l.valorGanhoCentavos)}</Num>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="mt-3 text-[13px] leading-snug text-muted-foreground">
          {t(
            "Marcou conta as agendas que a pessoa criou no período. Realizadas e faltas contam as agendas em que ela é a responsável. A 1ª resposta é a mediana do tempo até a primeira mensagem dela em cada conversa.",
          )}
        </p>
      </Secao>

      {ligacoesDaEquipe && ligacoesDaEquipe.total > 0 ? (
        <LigacoesDaEquipe
          resumo={ligacoesDaEquipe}
          titulo={`${t("Ligações da equipe")} · ${rotuloDoPeriodo[periodo]}`}
          t={t}
          pct={pct}
        />
      ) : null}

      {ligacoesDaIa && ligacoesDaIa.total > 0 ? (
        <LigacoesDaIa
          resumo={ligacoesDaIa}
          titulo={`${t("Ligações da IA")} · ${rotuloDoPeriodo[periodo]}`}
          periodo={periodo}
          t={t}
          pct={pct}
        />
      ) : null}
    </div>
  );
}

/**
 * No celular a tabela vira uma pilha: cada linha é um bloco com o nome em cima
 * e os números em duas colunas, cada um com o seu rótulo (`Num`).
 */
const TABELA = "max-md:block";
const LINHA = "max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-1 max-md:py-3";

/** A pessoa pelas iniciais; a linha da IA (sem `userId`) pelo ícone dela. */
function AvatarDaPessoa({
  linha,
  nome,
  pequeno = false,
}: {
  linha: LinhaDaEquipe;
  nome: string;
  pequeno?: boolean;
}) {
  const tamanho = pequeno ? "size-8" : "size-10";
  if (linha.userId)
    return <AvatarDoContato nome={nome} className={pequeno ? tamanho : undefined} />;
  return (
    <span
      aria-hidden
      className={`grid ${tamanho} shrink-0 place-items-center rounded-full bg-accent-soft text-accent-700`}
    >
      <Sparkle size={pequeno ? 16 : 20} aria-hidden />
    </span>
  );
}

/** Um número do cartão da pessoa: o valor em cima, o rótulo embaixo. */
function NumeroDaPessoa({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="mt-1 truncate text-[13px] leading-snug text-muted-foreground">{rotulo}</dt>
      <dd className="ds-numero-medio whitespace-nowrap text-foreground">{children}</dd>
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
  // A altura mínima é a do estado com meta: trocar de período não faz a tela pular.
  const caixa = "flex min-h-[92px] flex-col justify-center gap-2 px-4 py-4 sm:px-5";
  if (falhou || !meta) {
    return (
      <Card
        role="region"
        className={caixa}
        aria-label={t("Meta de agendas")}
        data-meta-de-agendas="falhou"
      >
        <p className="text-sm text-muted-foreground">{t("Não foi possível carregar agora.")}</p>
      </Card>
    );
  }
  if (meta.porDia === null || meta.alvo === null) {
    // Sem meta não há barra: a faixa fica fina, do tamanho da frase, em vez de
    // reservar a altura do estado com meta e deixar metade vazia. Este estado não
    // muda com o período, então não há salto ao trocar.
    return (
      <Card
        role="region"
        className="px-4 py-3 sm:px-5"
        aria-label={t("Meta de agendas")}
        data-meta-de-agendas="sem-meta"
      >
        <p className="text-sm text-muted-foreground">
          {t("A empresa ainda não tem meta de agendas por dia.")}{" "}
          <Link href="/app/settings/metas" className="font-medium text-accent hover:underline">
            {t("Definir a meta de agendas")}
          </Link>
        </p>
      </Card>
    );
  }
  if (meta.alvo === 0) {
    return (
      <Card
        role="region"
        className={caixa}
        aria-label={t("Meta de agendas")}
        data-meta-de-agendas="sem-dia-util"
      >
        <p className="text-sm text-muted-foreground">
          {t(
            "Hoje não é dia útil. A meta de {n} agendas por dia conta de segunda a sexta.",
          ).replace("{n}", String(meta.porDia))}
        </p>
      </Card>
    );
  }
  const pct = Math.round((marcadas / meta.alvo) * 100);
  const bateu = marcadas >= meta.alvo;
  const conta =
    periodo === "hoje"
      ? t("meta de hoje")
      : t("{dias} dias úteis × {n} por dia")
          .replace("{dias}", String(meta.diasUteis))
          .replace("{n}", String(meta.porDia));
  return (
    <Card
      role="region"
      className={caixa}
      aria-label={t("Meta de agendas")}
      data-meta-de-agendas="com-meta"
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-5">
        <div className="flex shrink-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Meta de agendas")}
          </h2>
          <span className="text-[13px] text-muted-foreground">{conta}</span>
        </div>
        <BarraDeProgresso
          rotulo={t("Meta de agendas")}
          valor={Math.min(marcadas, meta.alvo)}
          maximo={meta.alvo}
          tom={bateu ? "sucesso" : "destaque"}
          className="md:min-w-0 md:flex-1"
        />
        <p className="flex shrink-0 items-center gap-2 text-[15px] font-semibold text-foreground tabular-nums lg:text-sm">
          <span>
            {marcadas}
            <span className="font-normal text-muted-foreground"> / {meta.alvo}</span>
          </span>
          <Badge variant={bateu ? "success" : "neutral"} className="whitespace-nowrap">
            {bateu ? t("Meta batida") : `${pct}%`}
          </Badge>
        </p>
      </div>
      <p className="text-[13px] leading-snug text-muted-foreground">
        {bateu
          ? t("Agendas marcadas no período, pela equipe, pela IA e pelo cliente.")
          : t(
              "Faltam {n} agendas. Contam as marcadas no período, pela equipe, pela IA e pelo cliente.",
            ).replace("{n}", String(meta.alvo - marcadas))}
      </p>
    </Card>
  );
}

function total(c: ContagemDaAgenda): number {
  return c.aAcontecer + c.realizadas + c.faltas + c.semRegistro;
}

/**
 * As ligações da equipe por pessoa no período: o "Eu ligo" e o "Ligar pelo
 * WhatsApp", com quantas foram atendidas e quanto tempo de conversa.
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
      <Table className={TABELA} data-ligacoes-da-equipe="">
        <TableHeader className="max-md:hidden">
          <TableRow>
            <TableHead>{t("Pessoa")}</TableHead>
            <TableHead numerico>{t("Ligações")}</TableHead>
            <TableHead numerico>{t("Atendidas")}</TableHead>
            <TableHead numerico>{t("Tempo falado")}</TableHead>
            <TableHead numerico>{t("Marcaram horário")}</TableHead>
            <TableHead numerico>{t("Pelo WhatsApp")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="max-md:block">
          {resumo.porPessoa.map((p) => (
            <TableRow key={p.id ?? "sem-dono"} className={LINHA} data-pessoa={p.id ?? "sem-dono"}>
              <TableCell className="font-medium max-md:col-span-2 max-md:p-0">{p.nome}</TableCell>
              <Num rotulo={t("Ligações")}>{p.ligacoes}</Num>
              <Num rotulo={t("Atendidas")}>
                {p.atendidas}
                {p.ligacoes > 0 ? (
                  <span className="ml-1 text-xs text-muted-foreground">
                    ({pct(p.atendidas / p.ligacoes)})
                  </span>
                ) : null}
              </Num>
              <Num rotulo={t("Tempo falado")}>{min(p.tempoFaladoS)}</Num>
              <Num rotulo={t("Marcaram horário")}>{p.marcaramHorario}</Num>
              <Num rotulo={t("Pelo WhatsApp")}>{p.peloWhatsapp}</Num>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Secao>
  );
}

/**
 * As ligações da IA no período (6.6, Fase 4): os números do topo, a tabela por
 * campanha e a taxa de atendimento por faixa de horário, para escolher a melhor
 * hora de ligar.
 */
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
      detalhe:
        resumo.taxaDeAtendimento === null
          ? undefined
          : t("{taxa} de atendimento").replace("{taxa}", pct(resumo.taxaDeAtendimento)),
    },
    { rotulo: t("Tempo falado"), valor: `${minutos} min` },
    {
      rotulo: t("Nota média da conversa"),
      valor: resumo.notaMedia === null ? "—" : String(resumo.notaMedia).replace(".", ","),
    },
  ];
  return (
    <Secao
      titulo={titulo}
      rodape={{ href: "/app/calls/campanhas", rotulo: t("Abrir campanhas de ligação") }}
    >
      <div className="flex flex-col gap-5" data-ligacoes-ia="">
        <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {numeros.map((n) => (
            <div key={n.rotulo} className="flex min-w-0 flex-col">
              <dt className="text-[13px] text-muted-foreground">{n.rotulo}</dt>
              <dd className="ds-numero-medio mt-1 whitespace-nowrap text-foreground">{n.valor}</dd>
              {n.detalhe ? (
                <dd className="mt-1 text-[13px] text-muted-foreground">{n.detalhe}</dd>
              ) : null}
            </div>
          ))}
        </dl>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-foreground lg:text-sm">
              {t("Por campanha")}
            </h3>
            <PlanilhaDasLigacoesDaIa resumo={resumo} arquivo={`ligacoes-da-ia-${periodo}.csv`} />
          </div>
          <Table className={TABELA} data-por-campanha="">
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead>{t("Campanha")}</TableHead>
                <TableHead numerico>{t("Ligações")}</TableHead>
                <TableHead numerico>{t("Atendidas")}</TableHead>
                <TableHead numerico>{t("Números validados")}</TableHead>
                <TableHead numerico>{t("Qualificados")}</TableHead>
                <TableHead numerico>{t("Confirmaram")}</TableHead>
                <TableHead numerico>{t("Acordos")}</TableHead>
                <TableHead numerico>{t("Nota média")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {resumo.porCampanha.map((c) => (
                <TableRow key={c.id ?? "fora"} className={LINHA} data-campanha={c.id ?? "fora"}>
                  <TableCell className="font-medium max-md:col-span-2 max-md:p-0">
                    {c.nome}
                  </TableCell>
                  <Num rotulo={t("Ligações")}>{c.ligacoes}</Num>
                  <Num rotulo={t("Atendidas")}>
                    {c.atendidas}
                    {c.ligacoes > 0 ? (
                      <span className="ml-1 text-xs text-muted-foreground">
                        ({pct(c.atendidas / c.ligacoes)})
                      </span>
                    ) : null}
                  </Num>
                  <Num rotulo={t("Números validados")}>{c.validadas}</Num>
                  <Num rotulo={t("Qualificados")}>{c.qualificadas}</Num>
                  <Num rotulo={t("Confirmaram")}>{c.confirmaram}</Num>
                  <Num rotulo={t("Acordos")}>{c.acordos}</Num>
                  <Num rotulo={t("Nota média")}>
                    {c.notaMedia === null ? "—" : String(c.notaMedia).replace(".", ",")}
                  </Num>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {resumo.porFaixa.length > 0 ? (
          <div className="flex flex-col gap-2" data-por-faixa="">
            <h3 className="text-[15px] font-semibold text-foreground lg:text-sm">
              {t("Atendimento por horário")}
            </h3>
            <ul className="flex flex-col gap-2">
              {resumo.porFaixa.map((f) => {
                const faixa = t("{de}h às {ate}h")
                  .replace("{de}", String(f.inicio))
                  .replace("{ate}", String(f.inicio + 2));
                return (
                  <li
                    key={f.inicio}
                    className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 text-sm"
                  >
                    <span className="text-muted-foreground">{faixa}</span>
                    <BarraDeProgresso rotulo={faixa} valor={f.atendidas} maximo={f.ligacoes} />
                    <span className="text-foreground tabular-nums">
                      {t("{a} de {n} atendidas")
                        .replace("{a}", String(f.atendidas))
                        .replace("{n}", String(f.ligacoes))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </Secao>
  );
}

/** Número que, no celular, vira "Rótulo valor" dentro do bloco da pessoa. */
function Num({
  rotulo,
  alerta = false,
  children,
}: {
  rotulo: string;
  alerta?: boolean;
  children: ReactNode;
}) {
  return (
    <TableCell
      numerico
      data-rotulo={rotulo}
      className={`max-md:p-0 max-md:text-left max-md:before:mr-1 max-md:before:text-muted-foreground max-md:before:content-[attr(data-rotulo)]${alerta ? " text-warning-fg" : ""}`}
    >
      {children}
    </TableCell>
  );
}

function Secao({
  titulo,
  rodape,
  children,
}: {
  titulo: string;
  rodape: { href: string; rotulo: string };
  children: ReactNode;
}) {
  return (
    <Card role="region" className="flex min-w-0 flex-col" aria-label={titulo}>
      <h2 className="ds-titulo-de-cartao px-4 pt-4 text-foreground sm:px-5 sm:pt-5">{titulo}</h2>
      <div className="min-w-0 flex-1 px-4 py-3 sm:px-5">{children}</div>
      <Link
        href={rodape.href}
        className="flex min-h-11 items-center gap-1 border-t border-border px-4 text-sm font-medium text-accent hover:underline sm:px-5"
      >
        {rodape.rotulo}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </Card>
  );
}
