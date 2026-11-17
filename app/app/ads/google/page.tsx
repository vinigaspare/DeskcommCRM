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

import { Card } from "@/components/ui/card";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { traduzir } from "@/lib/i18n/dicionario";
import { faltaParaConectarOGoogleAds } from "@/lib/plataformas-de-anuncio/google/config";
import { lerEstadoDaConexaoGoogle } from "@/lib/plataformas-de-anuncio/google/estado-da-conexao";
import { createAdminClient } from "@/lib/supabase/admin";

import { FileiraDeAnuncios } from "../_fileira";
import { SemContaDeAnuncios } from "../_vazios";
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
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-4">
      <h2 className="sr-only">{t("Anúncios do Google")}</h2>
      <FileiraDeAnuncios atual="google" t={t} />

      {faltaNaInstalacao.length > 0 ? (
        // Falta do servidor, sem ação para quem está na tela: diz o que falta pelo nome.
        <Card className="p-4 text-sm sm:p-5">
          <p className="font-medium">{t("Esta instalação ainda não lê o Google Ads.")}</p>
          <p className="mt-1 text-muted-foreground">
            {t(
              "Quem mantém o servidor precisa preencher as credenciais do Google Ads no arquivo de configuração e reiniciar o sistema. Falta:",
            )}{" "}
            <span className="break-all font-mono text-xs">{faltaNaInstalacao.join(", ")}</span>
          </p>
        </Card>
      ) : conectada ? (
        <GoogleAdsClient />
      ) : (
        <SemContaDeAnuncios plataforma="google" podeConectar={podeConectar} />
      )}
    </div>
  );
}
