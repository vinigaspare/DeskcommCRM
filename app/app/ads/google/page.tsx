/**
 * Análise › Google Ads (Nautilus 6.9). Irmã de `../meta/page.tsx`: o
 * desempenho das campanhas do Google da empresa, lido na hora do Atualizar e
 * sem nada guardado aqui.
 *
 * A conta é a da conexão do Google em Configurações › Conversões. Quem lê e
 * quem manda conversão de volta usam a mesma autorização, então não existe
 * uma segunda tela de conexão.
 *
 * O servidor só pergunta SE dá para ler (variáveis da instalação e conexão
 * gravada). O refresh token nunca entra neste componente; a leitura de verdade
 * acontece na rota `/api/v1/ads/google/campaigns`.
 */
import { redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { faltaParaConectarOGoogleAds } from "@/lib/plataformas-de-anuncio/google/config";
import { lerEstadoDaConexaoGoogle } from "@/lib/plataformas-de-anuncio/google/estado-da-conexao";
import { createAdminClient } from "@/lib/supabase/admin";

import { GoogleAdsClient } from "./_components/GoogleAdsClient";

export const metadata = { title: "Google Ads" };
export const dynamic = "force-dynamic";

export default async function GoogleAdsPage() {
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (!(user.is_platform_admin && !user.support) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) {
    redirect("/403");
  }

  const t = (texto: string) => traduzir(texto, user.idioma);
  const podeConectar = (user.is_platform_admin && !user.support) || ROLE_RANK[activeOrg.role] >= ROLE_RANK.admin;

  // Ler campanha exige o developer token, que a conversão pelo Data Manager
  // dispensa: por isso a pergunta é feita para a API do Google Ads.
  const faltaNaInstalacao = faltaParaConectarOGoogleAds("google_ads");
  const estado = faltaNaInstalacao.length
    ? null
    : await lerEstadoDaConexaoGoogle(createAdminClient(), activeOrg.orgId);
  const conectada = Boolean(estado?.temRefreshToken && estado.customerId);

  return (
    <div
      data-superficie="clara"
      className="-m-4 flex min-h-[calc(100%+2rem)] flex-col gap-6 bg-bg p-4 text-text sm:-m-6 sm:min-h-[calc(100%+3rem)] sm:p-6"
    >
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t("Google Ads")}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {t(
            "O desempenho das campanhas do Google que trazem gente para cá. Os números vêm do Google no momento em que você clica em Atualizar, e nada fica guardado aqui.",
          )}
        </p>
      </header>

      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <a href="/app/ads/campanhas" className="font-medium text-accent underline underline-offset-2">
          {t("Ver o resultado por campanha")}
        </a>
        <a href="/app/ads/meta" className="font-medium text-accent underline underline-offset-2">
          {t("Ver as campanhas da Meta")}
        </a>
      </p>

      {faltaNaInstalacao.length > 0 ? (
        <div className="rounded-md border p-6 text-sm">
          <p className="font-medium">{t("Esta instalação ainda não lê o Google Ads.")}</p>
          <p className="mt-1 text-muted-foreground">
            {t(
              "Quem mantém o servidor precisa preencher as credenciais do Google Ads no arquivo de configuração e reiniciar o sistema. Falta:",
            )}{" "}
            <span className="break-all font-mono text-xs">{faltaNaInstalacao.join(", ")}</span>
          </p>
        </div>
      ) : conectada ? (
        <GoogleAdsClient />
      ) : (
        <div className="rounded-md border p-6 text-sm">
          <p className="font-medium">{t("Nenhuma conta do Google Ads conectada.")}</p>
          <p className="mt-1 text-muted-foreground">
            {podeConectar
              ? t(
                  "Conecte o Google e informe o Customer ID em Configurações › Conversões. A mesma autorização serve para ler as campanhas e para mandar as conversões.",
                )
              : t("Peça a quem administra a organização para conectar o Google em Configurações › Conversões.")}
          </p>
          {podeConectar && (
            <a
              className="mt-4 inline-block rounded-md border px-4 py-2 font-medium underline-offset-2 hover:bg-muted"
              href="/app/settings/conversoes"
            >
              {t("Conectar o Google")}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
