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
import { ArrowRight, Check } from "@/lib/ui/icons";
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
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/403");
  const t = (texto: string) => traduzir(texto, user.idioma);

  const c = await carregarConfiguracaoGuiada(createAdminClient(), org.orgId);

  const proximo = c?.itens.find((i) => !i.feito) ?? null;
  const posicaoDoProximo = c && proximo ? c.itens.indexOf(proximo) + 1 : 0;
  const prontos = c
    ? t("{feitos} de {total} prontos").replace("{feitos}", String(c.feitos)).replace("{total}", String(c.total))
    : "";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      {/* O título visível é da casca (a aba "Configuração guiada"). */}
      <h2 className="sr-only">{t("Configuração guiada")}</h2>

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
                <span className="ds-numero-medio" aria-hidden>
                  {c.feitos}/{c.total}
                </span>
              </AnelDeProgresso>
              <h2 id="progresso-da-configuracao" className="ds-titulo-de-cartao">
                {prontos}
              </h2>
              <p className="text-[13px] leading-snug text-muted-foreground">
                {t("O que a empresa precisa ter para começar. Cada item fica marcado sozinho quando está pronto.")}
              </p>
            </section>

            <ol className="flex flex-col px-2 pb-2" data-configuracao-guiada="">
              {c.itens.map((i) => (
                <li
                  key={i.id}
                  data-item={i.id}
                  data-feito={i.feito ? "" : undefined}
                  className="border-t border-border"
                >
                  <Link
                    href={i.onde}
                    className="flex min-h-11 items-start gap-3 rounded-lg px-3 py-3 transition-colors duration-fast hover:bg-surface-elevated/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset"
                  >
                    <span
                      className={
                        i.feito
                          ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-500 text-white"
                          : "mt-0.5 size-5 shrink-0 rounded-full border-2 border-accent-500"
                      }
                      aria-hidden
                    >
                      {i.feito ? <Check size={12} weight="bold" /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={
                          i.feito
                            ? "block text-sm text-muted-foreground"
                            : "flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-foreground"
                        }
                      >
                        {t(i.titulo)}
                        {i.essencial && !i.feito ? (
                          <Badge variant="warning" className="whitespace-nowrap font-normal">
                            {t("Essencial")}
                          </Badge>
                        ) : null}
                      </span>
                      {!i.feito && (
                        <span className="block text-[13px] leading-snug text-muted-foreground">{t(i.detalhe)}</span>
                      )}
                    </span>
                    <span className="sr-only">{i.feito ? t("Feito") : t("A fazer")}</span>
                    {!i.feito && <ArrowRight size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />}
                  </Link>
                </li>
              ))}
            </ol>
          </Card>

          {/* Direita: o passo que falta agora, com a porta da tela que resolve. */}
          <div className="flex min-w-0 flex-col gap-4">
            <Card className="flex flex-col gap-3 p-5" data-proximo-passo="">
              {proximo ? (
                <>
                  <p className="text-[13px] font-medium text-muted-foreground">{t("Próximo passo")}</p>
                  <h2 className="ds-titulo-de-cartao">
                    {posicaoDoProximo} · {t(proximo.titulo)}
                  </h2>
                  <p className="text-[15px] leading-snug text-muted-foreground">{t(proximo.detalhe)}</p>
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
                  <p className="text-[15px] leading-snug text-muted-foreground">
                    {t("A empresa já tem o que precisa para começar. Você pode rever qualquer passo na lista.")}
                  </p>
                </>
              )}
            </Card>

            <p className="px-1 text-xs text-muted-foreground">
              {t("Quem implanta pelo assistente externo lê esta mesma lista, em Configurações › Assistente externo (MCP).")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
