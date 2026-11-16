import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AtividadeAoVivo } from "@/components/nautilus/AtividadeAoVivo";
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { ResumoDoDia } from "@/components/nautilus/ResumoDoDia";
import { Badge } from "@/components/ui/badge";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { ItemDaLinhaDoTempo, LinhaDoTempo } from "@/components/ui/linha-do-tempo";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { AnelDeProgresso, BarraDeProgresso } from "@/components/ui/progresso";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import {
  destinosDaInterface,
  homeDaInterface,
  interfaceRecortada,
} from "@/lib/navigation/interface";
import {
  PERIODOS_DO_INICIO,
  blocosDaInterface,
  carregarHoje,
  lerPeriodoDoInicio,
  variacao,
  type PeriodoDoInicio,
} from "@/lib/nautilus/inicio";
import {
  ONDE_FAZER,
  PASSOS_DO_PRIMEIRO_ACESSO,
  carregarPrimeiroAcesso,
  type PassoDoPrimeiroAcesso,
} from "@/lib/nautilus/primeiro-acesso";
import { resumoDoInicio, type AcaoSugerida } from "@/lib/nautilus/resumo-do-inicio";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import {
  ArrowRight,
  CalendarBlank,
  CalendarCheck,
  ChatsCircle,
  Check,
  CurrencyDollar,
  Gauge,
  Kanban,
  ListChecks,
  UsersThree,
} from "@/lib/ui/icons";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Início" };

// "Dia", e não "Hoje": a aba da área já se chama Hoje (Hoje e Radar), e dois
// controles com a mesma palavra, um embaixo do outro no celular, confundem.
const ROTULO_DO_PERIODO: Record<PeriodoDoInicio, string> = {
  hoje: "Dia",
  semana: "Semana",
  mes: "Mês",
};
const NOVOS_NO_PERIODO: Record<PeriodoDoInicio, string> = {
  hoje: "Novos contatos hoje",
  semana: "Novos contatos na semana",
  mes: "Novos contatos no mês",
};
const AGENDADOS_NO_PERIODO: Record<PeriodoDoInicio, string> = {
  hoje: "Agendados hoje",
  semana: "Agendados na semana",
  mes: "Agendados no mês",
};
const COMPARADO_COM: Record<PeriodoDoInicio, string> = {
  hoje: "contra ontem a esta hora",
  semana: "contra a semana passada",
  mes: "contra o mês passado",
};
const ICONE_DA_ACAO: Record<AcaoSugerida["id"], typeof ChatsCircle> = {
  responder: ChatsCircle,
  confirmar: CalendarCheck,
  atribuir: UsersThree,
  parados: Kanban,
  tarefas: ListChecks,
};

/**
 * NAUTILUS: a tela Início, "Hoje", na base E (Etapa 2 do plano de 16/11/2026).
 *
 * De cima para baixo, como no desenho aprovado: o resumo com as ações de um
 * toque, quatro números, quem espera resposta e a atividade ao vivo à esquerda,
 * a agenda de hoje e o funil à direita. A saudação, a data, o título e as abas
 * Hoje e Radar vêm do cabeçalho da casca; esta tela põe lá o controle de
 * período e a porta do painel do gestor.
 *
 * Os dados saem de `carregarHoje` (lib/nautilus/inicio.ts), lidos com a RLS de
 * quem está vendo. Cada número leva ao lugar onde ele se resolve.
 */
export default async function InicioPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string | string[] }>;
}) {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const t = (texto: string) => traduzir(texto, user.idioma);
  const tag = tagDeIdioma(user.idioma);
  const fuso = fusoUtilizavel(org.timezone);
  const moeda = org.currency || "BRL";
  const periodo = lerPeriodoDoInicio((await searchParams).periodo);
  const agora = new Date();
  const supabase = await createClient();
  const [d, primeiroAcesso] = await Promise.all([
    carregarHoje(supabase, { orgId: org.orgId, userId: user.id, fuso, agora, periodo, moeda }),
    // Nautilus (Etapa 11): os primeiros passos, só para quem consegue fazê-los.
    ROLE_RANK[org.role] >= ROLE_RANK.admin
      ? carregarPrimeiroAcesso(supabase, org.orgId)
      : Promise.resolve(null),
  ]);

  // O recorte de interface vale aqui também. Sem nenhum bloco para mostrar, a casa
  // da pessoa é a primeira tela que ela alcança.
  const plataforma = user.is_platform_admin && !user.support;
  const recortada = interfaceRecortada(org.interface_settings);
  const portas = destinosDaInterface(org.interface_settings, plataforma, org.role).map(
    (x) => x.href,
  );
  const blocos = blocosDaInterface(recortada, portas);
  // Contatos novos não é um dos seis blocos antigos: segue a mesma régua, pela porta de Contatos.
  const veContatos = !recortada || portas.includes("/app/contacts");
  if (blocos.size === 0 && !primeiroAcesso)
    redirect(homeDaInterface(org.interface_settings, plataforma, org.role));

  const ha = (iso: string) => {
    const min = Math.max(1, Math.round((agora.getTime() - new Date(iso).getTime()) / 60_000));
    if (min < 60) return `${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} h`;
    const dias = Math.round(h / 24);
    return dias === 1 ? t("ontem") : `${dias} ${t("dias")}`;
  };
  // "9h" e "10h30" em português, como no desenho; nos outros idiomas, a hora do idioma.
  const hora = (iso: string) => {
    const texto = new Date(iso).toLocaleTimeString(tag, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: fuso,
    });
    if (!tag.startsWith("pt")) return texto;
    const [h, m] = texto.split(":");
    return `${Number(h)}h${m === "00" ? "" : m}`;
  };
  const dinheiro = (centavos: number) =>
    new Intl.NumberFormat(tag, {
      style: "currency",
      currency: moeda,
      maximumFractionDigits: 0,
    }).format(centavos / 100);

  const subiu = variacao(d.novos.atual, d.novos.anterior);
  const resumo = resumoDoInicio(d, t, subiu);
  const pctDaMeta = d.vendido.alvo
    ? Math.min(100, Math.round((d.vendido.ganhas / d.vendido.alvo) * 100))
    : null;
  const maiorEtapa = Math.max(1, ...d.funil.etapas.map((e) => e.total));
  const naoCarregou = t("Não foi possível carregar agora.");

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
      <NoCabecalho>
        {/* Nautilus 6.8: a porta do Painel do gestor, só para quem o abre. */}
        {ROLE_RANK[org.role] >= ROLE_RANK.manager && (
          <Link
            href="/app/painel"
            className="inline-flex h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-accent transition-colors duration-fast hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:w-11 max-md:justify-center max-md:px-0 lg:h-9"
            data-atalho-painel=""
          >
            <Gauge size={18} aria-hidden />
            <span className="max-md:sr-only">{t("Painel do gestor")}</span>
          </Link>
        )}
        <nav aria-label={t("Período")} className="max-md:hidden">
          <PeriodoDoInicio atual={periodo} t={t} />
        </nav>
      </NoCabecalho>
      {/* No celular o período fica na tela, numa linha só dele: no cabeçalho não cabe ao lado do título. */}
      <nav aria-label={t("Período")} className="md:hidden">
        <PeriodoDoInicio atual={periodo} t={t} cheio />
      </nav>

      {primeiroAcesso && <PrimeirosPassos feitos={primeiroAcesso} t={t} />}

      <ResumoDoDia
        titulo={t("Resumo do dia")}
        acoes={resumo.acoes.map((a) => ({
          rotulo: a.rotulo,
          href: a.href,
          icone: ICONE_DA_ACAO[a.id],
        }))}
      >
        {resumo.frases.length > 0 ? resumo.frases.join(" ") : naoCarregou}
      </ResumoDoDia>

      {/* O quarto cartão é mais largo, como no desenho: leva o valor em dinheiro e o anel. */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-[1fr_1fr_1fr_1.25fr]">
        {veContatos && (
          <CartaoDeNumero
            rotulo={t(NOVOS_NO_PERIODO[periodo])}
            icone={UsersThree}
            valor={String(d.novos.atual)}
            falhou={d.novos.falhou ? naoCarregou : undefined}
            href="/app/contacts"
            selo={
              subiu === null ? undefined : (
                <Badge
                  variant={subiu >= 0 ? "success" : "warning"}
                  title={t(COMPARADO_COM[periodo])}
                >
                  {subiu > 0 ? "+" : ""}
                  {subiu}%<span className="sr-only"> {t(COMPARADO_COM[periodo])}</span>
                </Badge>
              )
            }
          />
        )}
        {blocos.has("conversas") && (
          <CartaoDeNumero
            rotulo={t("Esperando resposta")}
            icone={ChatsCircle}
            valor={String(d.esperando.total)}
            falhou={d.esperando.falhou ? naoCarregou : undefined}
            href="/app/inbox"
            selo={
              d.esperando.haMaisDeUmaHora > 0 ? (
                <Badge variant="warning">
                  {t("{n} há mais de 1 hora").replace("{n}", String(d.esperando.haMaisDeUmaHora))}
                </Badge>
              ) : undefined
            }
          />
        )}
        {blocos.has("agenda") && (
          <CartaoDeNumero
            rotulo={t(AGENDADOS_NO_PERIODO[periodo])}
            icone={CalendarBlank}
            valor={String(d.agenda.noPeriodo)}
            falhou={d.agenda.falhou ? naoCarregou : undefined}
            href="/app/agenda"
            selo={
              d.agenda.aConfirmar > 0 ? (
                <Badge variant="neutral">
                  {t("{n} a confirmar hoje").replace("{n}", String(d.agenda.aConfirmar))}
                </Badge>
              ) : undefined
            }
          />
        )}
        {blocos.has("meta") && (
          <CartaoDeNumero
            rotulo={t("Vendido no mês")}
            icone={CurrencyDollar}
            valor={dinheiro(d.vendido.centavos)}
            falhou={d.vendido.falhou ? naoCarregou : undefined}
            href={d.vendido.alvo !== null ? "/app/metrics" : "/app/settings/metas"}
            apoio={
              d.vendido.alvo !== null
                ? t("{ganhas} de {alvo} vendas da meta")
                    .replace("{ganhas}", String(d.vendido.ganhas))
                    .replace("{alvo}", String(d.vendido.alvo))
                : t("Ainda sem meta do mês. Toque para definir.")
            }
            aoLado={
              pctDaMeta !== null ? (
                <AnelDeProgresso
                  valor={d.vendido.ganhas}
                  tamanho={64}
                  espessura={7}
                  maximo={d.vendido.alvo ?? 1}
                  tom={pctDaMeta >= 100 ? "sucesso" : "destaque"}
                  rotulo={t("Meta de vendas do mês")}
                >
                  {pctDaMeta}%
                </AnelDeProgresso>
              ) : undefined
            }
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {blocos.has("conversas") && (
            <Cartao
              id="esperando"
              titulo={t("Esperando resposta")}
              acao={
                d.esperando.total > 0 ? { href: "/app/inbox", rotulo: t("Responder") } : undefined
              }
            >
              {d.esperando.falhou ? (
                <Aviso>{naoCarregou}</Aviso>
              ) : d.esperando.total === 0 ? (
                <Aviso>{t("Ninguém esperando uma pessoa da equipe agora.")}</Aviso>
              ) : (
                <ListaAgrupada semCartao aria-labelledby="esperando">
                  {d.esperando.itens.map((c) => {
                    const nome = rotuloParaAEquipe(c.contato, t);
                    return (
                      <LinhaDaLista
                        key={c.id}
                        href={`/app/inbox?id=${c.id}`}
                        inicio={
                          <AvatarDoContato
                            nome={nome}
                            contatoId={c.contato?.id}
                            temFoto={!!c.contato?.avatar_storage_path}
                            canal={c.canal}
                          />
                        }
                        titulo={nome}
                        descricao={c.previa ?? undefined}
                        fim={ha(c.desde)}
                      />
                    );
                  })}
                </ListaAgrupada>
              )}
            </Cartao>
          )}
          <AtividadeAoVivo />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {blocos.has("agenda") && (
            <Cartao
              id="agenda-de-hoje"
              titulo={t("Agenda de hoje")}
              acao={{
                href: "/app/agenda",
                rotulo: d.agenda.total ? t("Abrir agenda") : t("Marcar"),
              }}
              comRespiro
            >
              {d.agenda.falhou ? (
                <Aviso solto>{naoCarregou}</Aviso>
              ) : d.agenda.total === 0 ? (
                <Aviso solto>{t("Nenhum compromisso marcado para hoje.")}</Aviso>
              ) : (
                <LinhaDoTempo aria-labelledby="agenda-de-hoje">
                  {d.agenda.itens.map((a) => (
                    <ItemDaLinhaDoTempo
                      key={a.id}
                      hora={hora(a.inicio)}
                      href="/app/agenda"
                      feito={a.status === "completed" || new Date(a.inicio) < agora}
                    >
                      {a.titulo}
                    </ItemDaLinhaDoTempo>
                  ))}
                </LinhaDoTempo>
              )}
            </Cartao>
          )}

          {blocos.has("tarefas") && d.tarefas.total > 0 && (
            <Cartao
              id="tarefas-de-hoje"
              titulo={t("Tarefas de hoje")}
              acao={{ href: "/app/tasks", rotulo: t("Ver tarefas") }}
            >
              <ListaAgrupada semCartao aria-labelledby="tarefas-de-hoje">
                {d.tarefas.itens.map((x) => (
                  <LinhaDaLista
                    key={x.id}
                    href="/app/tasks"
                    titulo={x.titulo}
                    fim={
                      x.atrasada ? (
                        <Badge variant="warning">{t("Atrasada")}</Badge>
                      ) : x.prazo ? (
                        hora(x.prazo)
                      ) : (
                        t("Hoje")
                      )
                    }
                  />
                ))}
              </ListaAgrupada>
            </Cartao>
          )}

          {blocos.has("parados") && (
            <Cartao
              id="funil"
              titulo={d.funil.nome ? `${t("Funil")}: ${d.funil.nome}` : t("Funil")}
              acao={{ href: "/app/kanban", rotulo: t("Abrir funil") }}
              comRespiro
            >
              {d.funil.falhou ? (
                <Aviso solto>{naoCarregou}</Aviso>
              ) : d.funil.etapas.length === 0 ? (
                <Aviso solto>{t("Nenhum funil montado ainda.")}</Aviso>
              ) : (
                <ul className="flex flex-col gap-2.5" aria-labelledby="funil">
                  {d.funil.etapas.map((e) => (
                    <li
                      key={e.id}
                      className="grid grid-cols-[minmax(0,7.5rem)_1fr_2.5rem] items-center gap-3 text-[15px]"
                    >
                      <span className="truncate">{e.nome}</span>
                      <BarraDeProgresso
                        valor={e.total}
                        maximo={maiorEtapa}
                        rotulo={e.nome}
                        tom={e.ganho ? "sucesso" : "destaque"}
                      />
                      <span className="text-right tabular-nums">{e.total}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          )}
        </div>
      </div>
    </div>
  );
}

/** O controle Hoje, Semana e Mês: três links que trocam `?periodo=`. */
function PeriodoDoInicio({
  atual,
  t,
  cheio = false,
}: {
  atual: PeriodoDoInicio;
  t: (s: string) => string;
  cheio?: boolean;
}) {
  return (
    <div className={cheio ? `${trilhoSegmentado} flex w-full` : trilhoSegmentado}>
      {PERIODOS_DO_INICIO.map((p) => (
        <Link
          key={p}
          href={p === "hoje" ? "/app/inicio" : `/app/inicio?periodo=${p}`}
          aria-current={p === atual ? "true" : undefined}
          className={
            cheio
              ? `${opcaoSegmentada(p === atual)} flex-1 justify-center`
              : opcaoSegmentada(p === atual)
          }
        >
          {t(ROTULO_DO_PERIODO[p])}
        </Link>
      ))}
    </div>
  );
}

/** O cartão de lista do Início: título, a ação dele à direita e o conteúdo. */
function Cartao({
  id,
  titulo,
  acao,
  comRespiro = false,
  children,
}: {
  id: string;
  titulo: string;
  acao?: { href: string; rotulo: string };
  /** O conteúdo não é lista de linhas: ganha o respiro do cartão. */
  comRespiro?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl bg-surface shadow-sm" aria-labelledby={id}>
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <h2 id={id} className="ds-titulo-de-cartao min-w-0 truncate text-foreground">
          {titulo}
        </h2>
        {acao && (
          <Link
            href={acao.href}
            className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1 text-[15px] font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            {acao.rotulo}
            <ArrowRight size={14} aria-hidden />
          </Link>
        )}
      </div>
      <div className={comRespiro ? "px-4 pt-3 pb-4 sm:px-5 sm:pb-5" : "pt-1 pb-1"}>{children}</div>
    </section>
  );
}

function Aviso({ children, solto = false }: { children: ReactNode; solto?: boolean }) {
  return (
    <p
      className={
        solto
          ? "text-[15px] text-muted-foreground"
          : "px-4 pt-2 pb-3 text-[15px] text-muted-foreground sm:px-5"
      }
    >
      {children}
    </p>
  );
}

const TEXTO_DO_PASSO: Record<PassoDoPrimeiroAcesso, { titulo: string; detalhe: string }> = {
  whatsapp: {
    titulo: "Conectar o WhatsApp",
    detalhe: "O número da empresa, para as conversas chegarem aqui.",
  },
  equipe: {
    titulo: "Chamar a equipe",
    detalhe: "Quem atende junto com você, cada um com o seu acesso.",
  },
  funil: { titulo: "Montar o funil", detalhe: "As etapas por onde o cliente passa até fechar." },
  ia: { titulo: "Ligar a IA", detalhe: "O agente que responde quando ninguém da equipe pode." },
};

/**
 * Os quatro primeiros passos, numa faixa só: o Início é de quem trabalha, e a
 * lista de configuração não pode empurrar o dia para baixo. Some sozinha quando
 * os quatro estão feitos (quem decide é `carregarPrimeiroAcesso`).
 */
function PrimeirosPassos({
  feitos,
  t,
}: {
  feitos: Record<PassoDoPrimeiroAcesso, boolean>;
  t: (texto: string) => string;
}) {
  const total = PASSOS_DO_PRIMEIRO_ACESSO.length;
  const prontos = PASSOS_DO_PRIMEIRO_ACESSO.filter((p) => feitos[p]).length;
  return (
    <section
      className="min-w-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5"
      aria-labelledby="primeiros-passos"
      data-primeiros-passos=""
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="primeiros-passos" className="text-[15px] font-semibold">
          {t("Primeiros passos")}
        </h2>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {t("{feitos} de {total} feitos")
            .replace("{feitos}", String(prontos))
            .replace("{total}", String(total))}
        </span>
        <BarraDeProgresso
          valor={prontos}
          maximo={total}
          rotulo={t("Primeiros passos")}
          className="h-1.5 min-w-24 flex-1"
        />
        {/* Nautilus 6.7: os quatro passos são o começo; a lista inteira mora lá. */}
        <Link
          href="/app/settings/configuracao-guiada"
          className="-my-2 inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
        >
          {t("Ver a configuração completa")}
          <ArrowRight size={14} aria-hidden />
        </Link>
      </div>
      <ol className="mt-3 flex [scrollbar-width:none] gap-2 overflow-x-auto pb-0.5">
        {PASSOS_DO_PRIMEIRO_ACESSO.map((p) => {
          const texto = TEXTO_DO_PASSO[p];
          return (
            <li key={p} data-passo={p} data-feito={feitos[p] ? "" : undefined} className="shrink-0">
              <Link
                href={ONDE_FAZER[p]}
                title={feitos[p] ? undefined : t(texto.detalhe)}
                className={
                  feitos[p]
                    ? "inline-flex min-h-11 items-center gap-2 rounded-full bg-neutro-bg px-3.5 text-sm text-muted-foreground line-through transition-colors duration-fast hover:bg-neutral-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9"
                    : "inline-flex min-h-11 items-center gap-2 rounded-full bg-accent-soft px-3.5 text-sm font-medium text-accent transition-colors duration-fast hover:bg-accent-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9"
                }
              >
                {feitos[p] ? <Check size={14} weight="bold" aria-hidden /> : null}
                {t(texto.titulo)}
                <span className="sr-only">{feitos[p] ? t("Feito") : t("A fazer")}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
