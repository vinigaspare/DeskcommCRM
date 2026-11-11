import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ComponentType, ReactNode } from "react";

import { lerNotaLigada, notasRecentes } from "@/lib/atendimento/nota-da-conversa";
import { isServiceRoleConfigured } from "@/lib/audit";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { getBudgetStatus } from "@/lib/ai/budget/check";
import { FRASE_DO_MOTIVO } from "@/lib/escalacao/passagem";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import { DIAS_DO_ACOMPANHAR, carregarAcompanhar, ehMotivoConhecido } from "@/lib/nautilus/acompanhar-ia";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { ArrowRight, ChatCircle, CurrencyDollar, UsersThree } from "@/lib/ui/icons";

import { LigarNotaDaConversa } from "./_ligar-nota";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Acompanhar a IA" };

/**
 * NAUTILUS: acompanhar a IA numa tela só (Etapa 9). O que ela respondeu, onde
 * passou para uma pessoa e quanto gastou, com o caminho para o detalhe de cada
 * um. A mesma régua da tela de uso: gerente para cima.
 */
export default async function AcompanharIaPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/403");
  const t = (texto: string) => traduzir(texto, user.idioma);
  const tag = tagDeIdioma(user.idioma);
  const fuso = fusoUtilizavel(org.timezone);
  const agora = new Date();
  const supabase = await createClient();
  const [d, orcamento] = await Promise.all([
    carregarAcompanhar(supabase, { orgId: org.orgId, agora }),
    getBudgetStatus(org.orgId),
  ]);

  // A nota das conversas (6.6, Fase 4) mora na metadata da conversa e na
  // settings da empresa; a leitura é do admin, filtrada pela organização ativa.
  const notas = isServiceRoleConfigured()
    ? await Promise.all([
        lerNotaLigada(createAdminClient(), org.orgId),
        notasRecentes(createAdminClient(), {
          orgId: org.orgId,
          desde: new Date(agora.getTime() - DIAS_DO_ACOMPANHAR * 24 * 60 * 60_000),
          limite: 8,
        }),
      ]).catch(() => null)
    : null;

  const quando = (iso: string) =>
    new Date(iso).toLocaleString(tag, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: fuso });
  // O orçamento é centavo de DÓLAR (o que o provedor cobra), escrito no idioma de quem lê.
  const dolar = (cents: number) => new Intl.NumberFormat(tag, { style: "currency", currency: "USD" }).format((cents ?? 0) / 100);
  const semTeto = !orcamento.monthly_limit_cents;
  const periodo = t("Últimos {n} dias").replace("{n}", String(DIAS_DO_ACOMPANHAR));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6" data-acompanhar-ia="">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("Acompanhar a IA")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("O que a IA respondeu, onde passou para uma pessoa e quanto gastou.")} {periodo}.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Numero
          icone={ChatCircle}
          rotulo={t("Respostas da IA")}
          valor={String(d.respostas.total)}
          detalhe={t("em {n} conversas").replace("{n}", String(d.respostas.conversas))}
        />
        <Numero
          icone={UsersThree}
          rotulo={t("Passou para uma pessoa")}
          valor={String(d.passagens.total)}
          detalhe={periodo}
        />
        <Numero
          icone={CurrencyDollar}
          rotulo={t("Gasto de IA no mês")}
          valor={dolar(orcamento.current_month_consumed_cents)}
          detalhe={
            semTeto
              ? t("Sem teto definido")
              : t("{pct}% do teto de {teto}")
                  .replace("{pct}", String(Math.round(orcamento.pct)))
                  .replace("{teto}", dolar(orcamento.monthly_limit_cents))
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Lista
          titulo={t("O que a IA respondeu")}
          vazio={t("A IA não respondeu ninguém nestes dias.")}
          rodape={{ href: "/app/ai/runs", rotulo: t("Ver cada execução") }}
        >
          {d.respostas.ultimas.map((r, i) => (
            <Linha key={`${r.conversa}-${i}`} href={`/app/inbox?id=${r.conversa}`} titulo={r.contato} quando={quando(r.quando)}>
              {r.texto}
            </Linha>
          ))}
        </Lista>
        <Lista
          titulo={t("Onde passou para uma pessoa")}
          vazio={t("Nenhuma conversa saiu da IA para uma pessoa nestes dias.")}
          rodape={{ href: "/app/ai/cases", rotulo: t("Ver os casos") }}
        >
          {d.passagens.ultimas.map((p, i) => (
            <Linha
              key={`${p.conversa ?? "sem"}-${i}`}
              href={p.conversa ? `/app/inbox?id=${p.conversa}` : null}
              titulo={p.contato}
              quando={quando(p.quando)}
            >
              {ehMotivoConhecido(p.motivo) ? t(FRASE_DO_MOTIVO[p.motivo]) : p.motivo}
            </Linha>
          ))}
        </Lista>
      </div>

      {notas ? (
        <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" data-nota-das-conversas="">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-base font-semibold">{t("Nota das conversas")}</h2>
              <p className="text-sm text-muted-foreground">
                {notas[1].media === null
                  ? t("Nenhuma conversa com nota nestes dias.")
                  : t("Nota média {nota} em {n} conversas")
                      .replace("{nota}", String(notas[1].media).replace(".", ","))
                      .replace("{n}", String(notas[1].total))}
              </p>
            </div>
            <LigarNotaDaConversa ligada={notas[0]} />
          </div>
          {notas[1].conversas.length > 0 ? (
            <ul className="-mx-2 divide-y divide-border">
              {notas[1].conversas.map((c) => (
                <Linha
                  key={c.conversaId}
                  href={`/app/inbox?id=${c.conversaId}`}
                  titulo={`${c.contato || t("Contato")} · ${t("Nota {nota}").replace("{nota}", String(c.nota))}`}
                  quando={quando(c.avaliadaEm)}
                >
                  {[c.pontoForte, c.pontoFraco ? `${t("A melhorar")}: ${c.pontoFraco}` : null].filter(Boolean).join(" ")}
                </Linha>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <Link
        href="/app/ai/usage"
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-primary hover:underline"
      >
        {t("Ver uso e orçamento em detalhe")}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </div>
  );
}

function Numero({
  icone: Icone,
  rotulo,
  valor,
  detalhe,
}: {
  icone: ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean; weight?: "duotone" }>;
  rotulo: string;
  valor: string;
  detalhe: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icone size={14} weight="duotone" aria-hidden />
        {rotulo}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{valor}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{detalhe}</p>
    </div>
  );
}

function Lista({
  titulo,
  vazio,
  rodape,
  children,
}: {
  titulo: string;
  vazio: string;
  rodape: { href: string; rotulo: string };
  children: ReactNode[];
}) {
  return (
    <section className="flex flex-col rounded-lg border border-border bg-card p-4">
      <h2 className="mb-2 text-base font-semibold">{titulo}</h2>
      {children.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">{vazio}</p>
      ) : (
        <ul className="-mx-2 flex-1 divide-y divide-border">{children}</ul>
      )}
      <Link href={rodape.href} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        {rodape.rotulo}
        <ArrowRight size={14} aria-hidden />
      </Link>
    </section>
  );
}

function Linha({
  href,
  titulo,
  quando,
  children,
}: {
  href: string | null;
  titulo: string;
  quando: string;
  children: ReactNode;
}) {
  const corpo = (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-medium">{titulo}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{quando}</span>
      </span>
      <span className="line-clamp-2 text-sm text-muted-foreground">{children}</span>
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} className="flex min-h-11 flex-col gap-0.5 rounded-md px-2 py-2 hover:bg-muted">
          {corpo}
        </Link>
      ) : (
        <div className="flex min-h-11 flex-col gap-0.5 px-2 py-2">{corpo}</div>
      )}
    </li>
  );
}
