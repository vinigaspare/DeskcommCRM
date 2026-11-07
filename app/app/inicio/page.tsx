import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ComponentType, ReactNode } from "react";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { rotuloParaAEquipe } from "@/lib/contacts/rotulo-do-contato";
import { traduzir } from "@/lib/i18n/dicionario";
import { destinosDaInterface, homeDaInterface, interfaceRecortada } from "@/lib/navigation/interface";
import { DIAS_PARA_PARADO, blocosDaInterface, carregarInicio, saudacao } from "@/lib/nautilus/inicio";
import {
  ONDE_FAZER,
  PASSOS_DO_PRIMEIRO_ACESSO,
  carregarPrimeiroAcesso,
  type PassoDoPrimeiroAcesso,
} from "@/lib/nautilus/primeiro-acesso";
import { ROLE_RANK } from "@/lib/auth/types";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import {
  ArrowRight,
  Bell,
  CalendarBlank,
  ChartLineUp,
  ChatsCircle,
  Check,
  Gauge,
  Kanban,
  ListChecks,
} from "@/lib/ui/icons";
import { tagDeIdioma } from "@/lib/i18n/datas";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Início" };

/**
 * NAUTILUS: a tela Início da interface nova (Etapa 5). O que precisa de você
 * hoje, com o link que resolve em cada bloco. Os dados saem de
 * `lib/nautilus/inicio.ts`, lidos com a RLS de quem está vendo.
 */
export default async function InicioPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  const t = (texto: string) => traduzir(texto, user.idioma);
  const tag = tagDeIdioma(user.idioma);
  const fuso = fusoUtilizavel(org.timezone);
  const agora = new Date();
  const supabase = await createClient();
  const [d, primeiroAcesso] = await Promise.all([
    carregarInicio(supabase, { orgId: org.orgId, userId: user.id, fuso, agora }),
    // Nautilus (Etapa 11): os primeiros passos, só para quem consegue fazê-los.
    ROLE_RANK[org.role] >= ROLE_RANK.admin ? carregarPrimeiroAcesso(supabase, org.orgId) : Promise.resolve(null),
  ]);

  // O recorte de interface vale aqui também. Sem nenhum bloco para mostrar, a casa
  // da pessoa é a primeira tela que ela alcança.
  const plataforma = user.is_platform_admin && !user.support;
  const blocos = blocosDaInterface(
    interfaceRecortada(org.interface_settings),
    destinosDaInterface(org.interface_settings, plataforma, org.role).map((x) => x.href),
  );
  if (blocos.size === 0 && !primeiroAcesso) redirect(homeDaInterface(org.interface_settings, plataforma, org.role));

  const ha = (iso: string) => {
    const min = Math.max(1, Math.round((agora.getTime() - new Date(iso).getTime()) / 60_000));
    const haTempo = (tempo: string) => t("há {tempo}").replace("{tempo}", tempo);
    if (min < 60) return haTempo(`${min} min`);
    const h = Math.round(min / 60);
    if (h < 24) return haTempo(`${h} h`);
    const dias = Math.round(h / 24);
    return dias === 1 ? t("desde ontem") : haTempo(`${dias} ${t("dias")}`);
  };
  const hora = (iso: string) =>
    new Date(iso).toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit", timeZone: fuso });
  const dataDeHoje = agora.toLocaleDateString(tag, { weekday: "long", day: "numeric", month: "long", timeZone: fuso });
  const primeiroNome = (user.full_name ?? "").trim().split(/\s+/)[0] ?? "";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground first-letter:uppercase">{dataDeHoje}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t(saudacao(agora, fuso))}
          {primeiroNome ? `, ${primeiroNome}` : ""}
        </h1>
        <p className="text-sm text-muted-foreground">{t("O que precisa de você hoje.")}</p>
        {/* Nautilus 6.8: a porta do Painel do gestor, só para quem o abre. */}
        {ROLE_RANK[org.role] >= ROLE_RANK.manager && (
          <Link
            href="/app/painel"
            className="mt-2 inline-flex min-h-11 w-fit items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-accent hover:bg-surface-elevated"
            data-atalho-painel=""
          >
            <Gauge size={18} aria-hidden />
            {t("Painel do gestor: a equipe hoje e na semana")}
            <ArrowRight size={14} aria-hidden />
          </Link>
        )}
      </header>

      {primeiroAcesso && <PrimeirosPassos feitos={primeiroAcesso} t={t} />}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {blocos.has("conversas") && (
          <Bloco
            icone={ChatsCircle}
            titulo={t("Esperando resposta")}
            total={d.conversas.total}
            falhou={d.conversas.falhou}
            t={t}
            vazio={t("Ninguém esperando uma pessoa da equipe agora.")}
            rodape={{ href: "/app/inbox", rotulo: t("Abrir conversas") }}
          >
            {d.conversas.itens.map((c) => (
              <Item key={c.id} href={`/app/inbox?id=${c.id}`} titulo={rotuloParaAEquipe(c.contato, t)} detalhe={ha(c.desde)} />
            ))}
          </Bloco>
        )}

        {blocos.has("tarefas") && (
          <Bloco
            icone={ListChecks}
            titulo={t("Tarefas de hoje")}
            total={d.tarefas.total}
            falhou={d.tarefas.falhou}
            t={t}
            vazio={t("Nenhuma tarefa para hoje nem atrasada.")}
            rodape={{ href: "/app/tasks", rotulo: d.tarefas.total ? t("Ver tarefas") : t("Criar tarefa") }}
          >
            {d.tarefas.itens.map((x) => (
              <Item
                key={x.id}
                href="/app/tasks"
                titulo={x.titulo}
                detalhe={x.atrasada ? t("Atrasada") : x.prazo ? hora(x.prazo) : t("Hoje")}
                alerta={x.atrasada}
              />
            ))}
          </Bloco>
        )}

        {blocos.has("agenda") && (
          <Bloco
            icone={CalendarBlank}
            titulo={t("Agenda de hoje")}
            total={d.agenda.total}
            falhou={d.agenda.falhou}
            t={t}
            vazio={t("Nenhum compromisso marcado para hoje.")}
            rodape={{ href: "/app/agenda", rotulo: d.agenda.total ? t("Abrir agenda") : t("Marcar compromisso") }}
          >
            {d.agenda.itens.map((a) => (
              <Item key={a.id} href="/app/agenda" titulo={a.titulo} detalhe={hora(a.inicio)} />
            ))}
          </Bloco>
        )}

        {blocos.has("parados") && (
          <Bloco
            icone={Kanban}
            titulo={t("Negócios parados")}
            total={d.parados.total}
            falhou={d.parados.falhou}
            t={t}
            vazio={`${t("Nenhum negócio parado há mais de")} ${DIAS_PARA_PARADO} ${t("dias")}.`}
            rodape={{ href: "/app/kanban", rotulo: t("Abrir funil") }}
          >
            {d.parados.itens.map((l) => (
              <Item key={l.id} href={`/app/leads/${l.id}`} titulo={l.titulo} detalhe={ha(l.desde)} alerta />
            ))}
          </Bloco>
        )}

        {blocos.has("avisos") && (
          <Bloco
            icone={Bell}
            titulo={t("Avisos")}
            total={d.avisos.total}
            falhou={d.avisos.falhou}
            t={t}
            vazio={t("Nenhum aviso aberto.")}
            rodape={{ href: "/app/ai/inbox", rotulo: t("Ver todos os avisos") }}
          >
            {d.avisos.itens.map((a) => (
              <Item key={a.id} href="/app/ai/inbox" titulo={a.titulo} alerta={a.grave} />
            ))}
          </Bloco>
        )}

        {blocos.has("meta") && <MetaDoMes ganhas={d.meta.ganhas} alvo={d.meta.alvo} falhou={d.meta.falhou} t={t} />}
      </div>
    </div>
  );
}

function Bloco({
  icone: Icone,
  titulo,
  total,
  falhou,
  vazio,
  rodape,
  t,
  children,
}: {
  icone: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  titulo: string;
  total: number;
  falhou: boolean;
  vazio: string;
  rodape: { href: string; rotulo: string };
  t: (s: string) => string;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-border bg-surface" aria-label={titulo}>
      <header className="flex items-center gap-2 px-4 pt-4">
        <Icone size={18} aria-hidden />
        <h2 className="text-sm font-semibold">{titulo}</h2>
        {total > 0 && (
          <span className="ml-auto rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent tabular-nums dark:text-foreground">{total}</span>
        )}
      </header>
      <div className="flex-1 px-2 py-2">
        {falhou ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{t("Não foi possível carregar agora.")}</p>
        ) : total === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground">{vazio}</p>
        ) : (
          <ul className="flex flex-col">{children}</ul>
        )}
      </div>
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

const TEXTO_DO_PASSO: Record<PassoDoPrimeiroAcesso, { titulo: string; detalhe: string }> = {
  whatsapp: { titulo: "Conectar o WhatsApp", detalhe: "O número da empresa, para as conversas chegarem aqui." },
  equipe: { titulo: "Chamar a equipe", detalhe: "Quem atende junto com você, cada um com o seu acesso." },
  funil: { titulo: "Montar o funil", detalhe: "As etapas por onde o cliente passa até fechar." },
  ia: { titulo: "Ligar a IA", detalhe: "O agente que responde quando ninguém da equipe pode." },
};

/** A lista some sozinha quando os quatro passos estão feitos (quem decide é `carregarPrimeiroAcesso`). */
function PrimeirosPassos({ feitos, t }: { feitos: Record<PassoDoPrimeiroAcesso, boolean>; t: (texto: string) => string }) {
  const total = PASSOS_DO_PRIMEIRO_ACESSO.length;
  const prontos = PASSOS_DO_PRIMEIRO_ACESSO.filter((p) => feitos[p]).length;
  return (
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="primeiros-passos" data-primeiros-passos="">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="primeiros-passos" className="text-base font-semibold">
          {t("Primeiros passos")}
        </h2>
        <span className="text-sm tabular-nums text-muted-foreground">
          {t("{feitos} de {total} feitos").replace("{feitos}", String(prontos)).replace("{total}", String(total))}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-labelledby="primeiros-passos" aria-valuemin={0} aria-valuemax={total} aria-valuenow={prontos}>
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(prontos / total) * 100}%` }} />
      </div>
      <ol className="mt-3 grid gap-2 md:grid-cols-2">
        {PASSOS_DO_PRIMEIRO_ACESSO.map((p) => {
          const texto = TEXTO_DO_PASSO[p];
          return (
            <li key={p} data-passo={p} data-feito={feitos[p] ? "" : undefined}>
              <Link
                href={ONDE_FAZER[p]}
                className="flex min-h-11 items-start gap-3 rounded-md border border-border px-3 py-2 transition-colors hover:bg-muted"
              >
                <span
                  className={
                    feitos[p]
                      ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
                      : "mt-0.5 size-5 shrink-0 rounded-full border-2 border-border"
                  }
                  aria-hidden
                >
                  {feitos[p] ? <Check size={12} weight="bold" /> : null}
                </span>
                <span className="min-w-0">
                  <span className={feitos[p] ? "block text-sm text-muted-foreground line-through" : "block text-sm font-medium"}>
                    {t(texto.titulo)}
                  </span>
                  {!feitos[p] && <span className="block text-xs text-muted-foreground">{t(texto.detalhe)}</span>}
                </span>
                <span className="sr-only">{feitos[p] ? t("Feito") : t("A fazer")}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      {/* Nautilus 6.7: os quatro passos são o começo; a lista inteira mora lá. */}
      <Link href="/app/settings/configuracao-guiada" className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline">
        {t("Ver a configuração completa")}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </section>
  );
}

function Item({ href, titulo, detalhe, alerta = false }: { href: string; titulo: string; detalhe?: string; alerta?: boolean }) {
  return (
    <li>
      <Link href={href} className="flex min-h-11 items-center gap-3 rounded-md px-2 text-sm hover:bg-surface-elevated">
        <span className="min-w-0 flex-1 truncate">{titulo}</span>
        {detalhe && (
          <span className={alerta ? "shrink-0 text-xs text-warning-fg" : "shrink-0 text-xs text-muted-foreground"}>{detalhe}</span>
        )}
      </Link>
    </li>
  );
}

function MetaDoMes({ ganhas, alvo, falhou, t }: { ganhas: number; alvo: number | null; falhou: boolean; t: (s: string) => string }) {
  const pct = alvo ? Math.min(100, Math.round((ganhas / alvo) * 100)) : 0;
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-border bg-surface" aria-label={t("Vendas do mês")}>
      <header className="flex items-center gap-2 px-4 pt-4">
        <ChartLineUp size={18} aria-hidden />
        <h2 className="text-sm font-semibold">{t("Vendas do mês")}</h2>
      </header>
      <div className="flex-1 px-4 py-3">
        {falhou ? (
          <p className="text-sm text-muted-foreground">{t("Não foi possível carregar agora.")}</p>
        ) : (
          <>
            <p className="text-3xl font-semibold tabular-nums">
              {ganhas}
              {alvo !== null && <span className="text-base font-normal text-muted-foreground"> / {alvo}</span>}
            </p>
            <p className="text-sm text-muted-foreground">
              {alvo !== null ? `${t("vendas ganhas da meta do mês")} (${pct}%)` : t("vendas ganhas este mês. Ainda sem meta definida.")}
            </p>
            {alvo !== null && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-elevated" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
            )}
          </>
        )}
      </div>
      <Link
        href={alvo !== null ? "/app/metrics" : "/app/settings/metas"}
        className="flex min-h-11 items-center gap-1 border-t border-border px-4 text-sm font-medium text-accent hover:underline"
      >
        {alvo !== null ? t("Ver desempenho") : t("Definir meta do mês")}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </section>
  );
}
