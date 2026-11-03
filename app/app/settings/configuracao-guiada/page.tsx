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

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Configuração guiada" };

export default async function ConfiguracaoGuiadaPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/403");
  const t = (texto: string) => traduzir(texto, user.idioma);

  const c = await carregarConfiguracaoGuiada(createAdminClient(), org.orgId);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6 max-md:px-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text">{t("Configuração guiada")}</h1>
        <p className="text-sm text-text-muted">
          {t("O que a empresa precisa ter para começar. Cada item fica marcado sozinho quando está pronto.")}
        </p>
      </header>

      {!c ? (
        <p role="alert" className="rounded-md border border-error/40 p-4 text-sm text-error-fg">
          {t("Não foi possível carregar agora.")}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-2" aria-labelledby="progresso-da-configuracao">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="progresso-da-configuracao" className="text-sm font-semibold text-text">
                {t("{feitos} de {total} prontos").replace("{feitos}", String(c.feitos)).replace("{total}", String(c.total))}
              </h2>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-labelledby="progresso-da-configuracao"
              aria-valuemin={0}
              aria-valuemax={c.total}
              aria-valuenow={c.feitos}
            >
              <div className="h-full rounded-full bg-primary" style={{ width: `${(c.feitos / c.total) * 100}%` }} />
            </div>
          </section>

          <ol className="flex flex-col gap-2" data-configuracao-guiada="">
            {c.itens.map((i) => (
              <li key={i.id} data-item={i.id} data-feito={i.feito ? "" : undefined}>
                <Link
                  href={i.onde}
                  className="flex min-h-11 items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3 transition-colors hover:bg-surface-elevated"
                >
                  <span
                    className={
                      i.feito
                        ? "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
                        : "mt-0.5 size-5 shrink-0 rounded-full border-2 border-border"
                    }
                    aria-hidden
                  >
                    {i.feito ? <Check size={12} weight="bold" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={i.feito ? "block text-sm text-text-muted line-through" : "block text-sm font-medium text-text"}>
                      {t(i.titulo)}
                      {i.essencial && !i.feito ? (
                        <span className="ml-2 rounded-full bg-warning-bg px-2 py-0.5 text-xs font-normal text-warning-fg no-underline">
                          {t("Essencial")}
                        </span>
                      ) : null}
                    </span>
                    {!i.feito && <span className="block text-xs text-text-muted">{t(i.detalhe)}</span>}
                  </span>
                  <span className="sr-only">{i.feito ? t("Feito") : t("A fazer")}</span>
                  {!i.feito && <ArrowRight size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />}
                </Link>
              </li>
            ))}
          </ol>

          <p className="text-xs text-text-muted">
            {t("Quem implanta pelo assistente externo lê esta mesma lista, em Configurações › Assistente externo (MCP).")}
          </p>
        </>
      )}
    </div>
  );
}
