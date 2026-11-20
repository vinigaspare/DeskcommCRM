/**
 * Configurações → Configuração guiada (Nautilus 6.7).
 *
 * Tudo o que a empresa precisa ter para começar, cada item marcado pelo que
 * existe no banco e com o link da tela que resolve. A lista é a mesma que o MCP
 * de quem implanta lê (`crm_configuracao_guiada`), de `lib/nautilus/configuracao-guiada.ts`.
 *
 * `manager`: é a empresa inteira, e quem a monta é quem administra. A leitura
 * vai com a chave de serviço depois da autorização porque alguns itens (canais,
 * equipe, convites) a RLS só mostra a admin, e a lista não pode marcar como "a
 * fazer" o que o gerente só não enxerga.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { carregarConfiguracaoGuiada } from "@/lib/nautilus/configuracao-guiada";
import { createAdminClient } from "@/lib/supabase/admin";
import { ArrowRight, CaretLeft, Check } from "@/lib/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AnelDeProgresso } from "@/components/ui/progresso";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Configuração guiada" };

export default async function ConfiguracaoGuiadaPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[org.role] < ROLE_RANK.manager)
    redirect("/403");
  const t = (texto: string) => traduzir(texto, user.idioma);

  const c = await carregarConfiguracaoGuiada(createAdminClient(), org.orgId);

  const proximo = c?.itens.find((i) => !i.feito) ?? null;
  const posicaoDoProximo = c && proximo ? c.itens.indexOf(proximo) + 1 : 0;
  const prontos = c
    ? t("{feitos} de {total} prontos")
        .replace("{feitos}", String(c.feitos))
        .replace("{total}", String(c.total))
    : "";
  const deTotal = c
    ? t("{feitos} de {total}")
        .replace("{feitos}", String(c.feitos))
        .replace("{total}", String(c.total))
    : "";

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Revisão visual de 18/11/2026, lote 3: como no desenho, a volta para o
          índice e o nome da tela ficam acima das colunas (a casca não escreve
          trilha aqui, ver `abasDosAjustes`). */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Link
          href="/app/settings"
          prefetch={false}
          className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-[15px] font-medium text-accent-700 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-0 lg:text-sm"
        >
          <CaretLeft size={14} weight="bold" aria-hidden />
          {t("Todos os ajustes")}
        </Link>
        <h2 className="ds-titulo-de-cartao text-foreground">{t("Configuração guiada")}</h2>
      </div>

      {!c ? (
        <Card role="alert" className="p-5 text-sm text-error-fg">
          {t("Não foi possível carregar agora.")}
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start">
          {/* Esquerda: o anel com o que está pronto e, embaixo, os passos. */}
          <Card className="flex min-w-0 flex-col">
            <section
              className="flex flex-col items-center gap-3 p-5 text-center"
              aria-labelledby="progresso-da-configuracao"
            >
              <AnelDeProgresso
                valor={c.feitos}
                maximo={c.total}
                rotulo={prontos}
                tamanho={148}
                espessura={12}
                tom={c.feitos === c.total ? "sucesso" : "destaque"}
              >
                {/* "9 de 10" e "prontos" dentro do anel, como no desenho. */}
                <span className="flex flex-col items-center" aria-hidden>
                  <span className="ds-numero-medio whitespace-nowrap">{deTotal}</span>
                  <span className="text-[13px] text-muted-foreground">{t("prontos")}</span>
                </span>
              </AnelDeProgresso>
              <h3 id="progresso-da-configuracao" className="sr-only">
                {prontos}
              </h3>
              <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                {t(
                  "O que a empresa precisa ter para começar. Cada item fica marcado sozinho quando está pronto.",
                )}
              </p>
            </section>

            {/* Linhas curtas, como no desenho: o visto, o nome e, no passo que
                falta agora, o negrito. O detalhe de cada passo mora no cartão
                da direita, quando ele é o próximo, e na tela que o resolve. */}
            <ol className="flex flex-col px-2 pb-2" data-configuracao-guiada="">
              {c.itens.map((i) => {
                const agora = i === proximo;
                return (
                  <li
                    key={i.id}
                    data-item={i.id}
                    data-feito={i.feito ? "" : undefined}
                    className="border-t border-border first:border-t-0"
                  >
                    <Link
                      href={i.onde}
                      prefetch={false}
                      aria-current={agora ? "step" : undefined}
                      className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-fast hover:bg-surface-elevated/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset lg:min-h-9 lg:py-1.5"
                    >
                      <span
                        className={
                          i.feito
                            ? "flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-500 text-white"
                            : "size-5 shrink-0 rounded-full border-2 border-accent-500"
                        }
                        aria-hidden
                      >
                        {i.feito ? <Check size={12} weight="bold" /> : null}
                      </span>
                      <span
                        className={
                          i.feito
                            ? "min-w-0 flex-1 text-[15px] text-muted-foreground lg:text-sm"
                            : agora
                              ? "flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold text-foreground lg:text-sm"
                              : "flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-foreground lg:text-sm"
                        }
                      >
                        {t(i.titulo)}
                        {i.essencial && !i.feito ? (
                          <Badge variant="warning" className="font-normal whitespace-nowrap">
                            {t("Essencial")}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="sr-only">{i.feito ? t("Feito") : t("A fazer")}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </Card>

          {/* Direita: o passo que falta agora, com a porta da tela que resolve. */}
          <div className="flex min-w-0 flex-col gap-4">
            {/* A régua dos passos, como no desenho: feitos em azul com o visto,
                os que faltam vazios. Só desenha: a lista da esquerda já diz o
                mesmo ao leitor de tela, com o link de cada passo. */}
            <div
              aria-hidden
              className="flex items-center justify-center max-lg:hidden"
              data-regua-da-guiada=""
            >
              {c.itens.map((i, n) => (
                <span key={i.id} className="flex min-w-0 items-center">
                  {n > 0 ? <span className="mx-1 h-px w-2 shrink bg-border-strong xl:w-4" /> : null}
                  <span
                    className={
                      i.feito
                        ? "grid size-8 shrink-0 place-items-center rounded-full bg-accent-500 text-white"
                        : "size-8 shrink-0 rounded-full border-2 border-accent-500 bg-surface"
                    }
                  >
                    {i.feito ? <Check size={14} weight="bold" /> : null}
                  </span>
                </span>
              ))}
            </div>
            <Card className="flex flex-col gap-3 p-4 sm:p-5" data-proximo-passo="">
              {proximo ? (
                <>
                  <p className="text-[13px] font-medium text-muted-foreground">
                    {t("Próximo passo")}
                  </p>
                  <h2 className="ds-titulo-de-cartao">
                    {posicaoDoProximo} · {t(proximo.titulo)}
                  </h2>
                  <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
                    {t(proximo.detalhe)}
                  </p>
                  <Button asChild className="mt-1 self-start">
                    <Link href={proximo.onde}>
                      {t("Abrir a tela deste passo")}
                      <ArrowRight size={16} aria-hidden />
                    </Link>
                  </Button>
                </>
              ) : (
                <>
                  <h2 className="ds-titulo-de-cartao">{t("Tudo pronto")}</h2>
                  <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
                    {t(
                      "A empresa já tem o que precisa para começar. Você pode rever qualquer passo na lista.",
                    )}
                  </p>
                </>
              )}
            </Card>

            <p className="px-1 text-xs text-muted-foreground">
              {t(
                "Quem implanta pelo assistente externo lê esta mesma lista, em Configurações › Assistente externo (MCP).",
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
