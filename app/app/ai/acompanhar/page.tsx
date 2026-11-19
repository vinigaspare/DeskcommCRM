import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Badge } from "@/components/ui/badge";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { lerNotaLigada, notasRecentes } from "@/lib/atendimento/nota-da-conversa";
import { isServiceRoleConfigured } from "@/lib/audit";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { getBudgetStatus } from "@/lib/ai/budget/check";
import { FRASE_DO_MOTIVO } from "@/lib/escalacao/passagem";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import {
  DIAS_DO_ACOMPANHAR,
  carregarAcompanhar,
  ehMotivoConhecido,
} from "@/lib/nautilus/acompanhar-ia";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fusoUtilizavel } from "@/lib/tempo/fusos";

import { FileiraDoAcompanhar } from "./_fileira";
import { LigarNotaDaConversa } from "./_ligar-nota";
import { VazioDePassagens, VazioDeRespostas } from "./_vazio";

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
          t,
        }),
      ]).catch(() => null)
    : null;

  const quando = (iso: string) =>
    new Date(iso).toLocaleString(tag, {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: fuso,
    });
  // O orçamento é centavo de DÓLAR (o que o provedor cobra), escrito no idioma de quem lê.
  const dolar = (cents: number) =>
    new Intl.NumberFormat(tag, { style: "currency", currency: "USD" }).format((cents ?? 0) / 100);
  const semTeto = !orcamento.monthly_limit_cents;
  const periodo = t("Últimos {n} dias").replace("{n}", String(DIAS_DO_ACOMPANHAR));

  const tomDoGasto =
    orcamento.pct >= 100
      ? "erro"
      : orcamento.pct >= orcamento.alarm_threshold_pct
        ? "alerta"
        : "destaque";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4" data-acompanhar-ia="">
      <h2 className="sr-only">{t("Acompanhar a IA")}</h2>
      {/* Só o período ao lado da fileira, e só no computador: a frase que
          explicava a tela empurrava o primeiro número para baixo. No celular o
          período já está no apoio de "Passou para uma pessoa". */}
      <div className="flex items-center justify-between gap-3">
        <FileiraDoAcompanhar atual="acompanhar" t={t} />
        <p className="text-[13px] text-muted-foreground max-md:hidden">{periodo}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <CartaoDeNumero
          rotulo={t("Respostas da IA")}
          valor={String(d.respostas.total)}
          apoio={t("em {n} conversas").replace("{n}", String(d.respostas.conversas))}
        />
        <CartaoDeNumero
          rotulo={t("Passou para uma pessoa")}
          valor={String(d.passagens.total)}
          apoio={periodo}
          href="/app/ai/cases"
        />
        <CartaoDeNumero
          className="max-lg:col-span-2"
          rotulo={t("Gasto de IA no mês")}
          valor={dolar(orcamento.current_month_consumed_cents)}
          href="/app/ai/usage"
          apoio={
            semTeto
              ? t("Sem teto definido")
              : t("{pct}% do teto de {teto}")
                  .replace("{pct}", String(Math.round(orcamento.pct)))
                  .replace("{teto}", dolar(orcamento.monthly_limit_cents))
          }
          selo={
            semTeto ? undefined : (
              <BarraDeProgresso
                valor={Math.min(orcamento.pct, 100)}
                rotulo={t("Gasto de IA no mês")}
                tom={tomDoGasto}
                // Mais larga onde o cartão tem folga: a largura inteira pediria
                // o bloco do número crescer, e ele é do CartaoDeNumero.
                className="h-1.5 w-44 max-w-full xl:w-60"
              />
            )
          }
        />
      </div>

      {/* As duas listas uma embaixo da outra, em largura inteira, como o
          "Onde passou para uma pessoa" do desenho. */}
      <div className="grid gap-4">
        <Lista
          id="passagens"
          titulo={t("Onde passou para uma pessoa")}
          vazio={<VazioDePassagens />}
          rodape={{ href: "/app/ai/cases", rotulo: t("Ver os casos") }}
        >
          {d.passagens.ultimas.map((p, i) => (
            <LinhaDaLista
              key={`${p.conversa ?? "sem"}-${i}`}
              href={p.conversa ? `/app/inbox?id=${p.conversa}` : undefined}
              inicio={<AvatarDoContato nome={p.contato} />}
              titulo={p.contato}
              descricao={ehMotivoConhecido(p.motivo) ? t(FRASE_DO_MOTIVO[p.motivo]) : p.motivo}
              fim={quando(p.quando)}
            />
          ))}
        </Lista>
        <Lista
          id="respostas"
          titulo={t("O que a IA respondeu")}
          vazio={<VazioDeRespostas />}
          rodape={{ href: "/app/ai/runs", rotulo: t("Ver cada execução") }}
        >
          {d.respostas.ultimas.map((r, i) => (
            <LinhaDaLista
              key={`${r.conversa}-${i}`}
              href={`/app/inbox?id=${r.conversa}`}
              inicio={<AvatarDoContato nome={r.contato} />}
              titulo={r.contato}
              descricao={r.texto}
              fim={quando(r.quando)}
            />
          ))}
        </Lista>
      </div>

      {notas ? (
        <section
          className="min-w-0 rounded-xl bg-surface shadow-sm"
          aria-labelledby="nota-das-conversas-titulo"
          data-nota-das-conversas=""
        >
          <div className="flex flex-col gap-3 px-4 pt-4 pb-4 sm:px-5 sm:pt-5 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id="nota-das-conversas-titulo" className="ds-titulo-de-cartao text-foreground">
                {t("Nota das conversas")}
              </h2>
              <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
                {notas[1].media === null
                  ? t("Nenhuma conversa com nota nestes dias.")
                  : t("Nota média {nota} em {n} conversas")
                      .replace("{nota}", String(notas[1].media).replace(".", ","))
                      .replace("{n}", String(notas[1].total))}
              </p>
            </div>
            <div className="lg:max-w-md">
              <LigarNotaDaConversa ligada={notas[0]} />
            </div>
          </div>
          {notas[1].conversas.length > 0 ? (
            <ListaAgrupada
              semCartao
              aria-labelledby="nota-das-conversas-titulo"
              className="border-t border-border pb-1"
            >
              {notas[1].conversas.map((c) => (
                <LinhaDaLista
                  key={c.conversaId}
                  href={`/app/inbox?id=${c.conversaId}`}
                  inicio={<AvatarDoContato nome={c.contato} />}
                  titulo={c.contato}
                  descricao={[
                    c.pontoForte,
                    c.pontoFraco ? `${t("A melhorar")}: ${c.pontoFraco}` : null,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  fim={
                    <>
                      <span className="max-sm:hidden">{quando(c.avaliadaEm)}</span>
                      <Badge
                        variant={c.nota >= 7 ? "success" : c.nota >= 5 ? "warning" : "error"}
                        className="whitespace-nowrap"
                      >
                        {t("Nota {nota}").replace("{nota}", String(c.nota))}
                      </Badge>
                    </>
                  }
                />
              ))}
            </ListaAgrupada>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Um cartão com título, a lista dentro e o caminho para o detalhe no canto. */
function Lista({
  id,
  titulo,
  vazio,
  rodape,
  children,
}: {
  id: string;
  titulo: string;
  vazio: ReactNode;
  rodape: { href: string; rotulo: string };
  children: ReactNode[];
}) {
  return (
    <section className="min-w-0 rounded-xl bg-surface shadow-sm" aria-labelledby={id}>
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        {/* O título quebra linha em vez de cortar: no celular o link dividia a
            linha e "Onde passou para uma pessoa" virava "Onde passou para u…". */}
        <h2 id={id} className="ds-titulo-de-cartao min-w-0 text-foreground">
          {titulo}
        </h2>
        <Link
          href={rodape.href}
          className="-my-2 inline-flex min-h-11 shrink-0 items-center text-[15px] font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:text-sm"
        >
          {rodape.rotulo}
        </Link>
      </div>
      <div className="pt-1 pb-1">
        <ListaAgrupada semCartao aria-labelledby={id} vazio={vazio}>
          {children}
        </ListaAgrupada>
      </div>
    </section>
  );
}
