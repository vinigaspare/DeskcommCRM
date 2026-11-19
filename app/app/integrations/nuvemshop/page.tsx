/**
 * Nuvemshop integration status page.
 *
 * Three states:
 *   1. not_configured — env vars empty: shows "configure env" card.
 *   2. not_connected  — env ok, no tenant_integrations row: shows Connect button.
 *   3. connected      — row exists with status=healthy: shows store info + Disconnect.
 *
 * The Connect Server Action redirects to Nuvemshop's authorize URL. Callback
 * lives at /api/v1/integrations/nuvemshop/callback.
 *
 * Base E, Etapa 3: a loja mora dentro de Conexões, no grupo E-commerce. Esta
 * rota continua existindo (é destino do catálogo e a volta do OAuth) e desenha
 * a MESMA moldura de Conexões, com a linha da loja aberta e o detalhe à direita.
 * Quem não administra a empresa não entra em Conexões: vê só o detalhe, como
 * sempre viu, sem a lista de canais.
 */

import { Suspense, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { MolduraDaLoja } from "@/components/connections/MolduraDaLoja";
import {
  CabecalhoDoDetalhe,
  LinhaDoDetalhe,
  SecaoDoDetalhe,
} from "@/components/connections/PecasDoDetalhe";
import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import {
  canalGraphParceiroLigado,
  GRAPH_PARTNER_LABEL,
} from "@/lib/channels/graph-parceiro/credentials";
import { lerTransporteDeWhatsapp } from "@/lib/channels/transporte";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { isConfigured } from "@/lib/nuvemshop/config";

import { ConnectButton, DisconnectButton } from "./_components/ConnectButton";
import { estadoDaLoja, loadIntegration, lojaConectada } from "./_components/integracao";
import { StatusToast } from "./_components/StatusToast";

export default async function NuvemshopIntegrationPage() {
  const user = await loadAuthUser();
  const activeOrg = user ? await resolveActiveOrg(user) : null;
  const configured = isConfigured();
  const idioma = normalizarIdioma(user?.locale ?? null);
  const t = (texto: string) => traduzir(texto, idioma);

  const integration = activeOrg && configured ? await loadIntegration(activeOrg.orgId) : null;

  const isAdmin =
    activeOrg?.role === "admin" || (user?.is_platform_admin === true && !user.support);
  const conectada = lojaConectada(integration);
  const saudavel = conectada && integration.status === "healthy";
  const webhooks = integration?.webhook_subscriptions
    ? Object.entries(integration.webhook_subscriptions).filter(([, v]) => v.id !== null).length
    : 0;

  // O serviço do WhatsApp por QR está ligado? Quem responde é a fronteira dos
  // canais: esta página não lê o nome de provedor nenhum.
  const transporte = lerTransporteDeWhatsapp(process.env);

  const detalhe: ReactNode = (
    <div className="flex flex-col gap-5" data-testid="detalhe-da-loja">
      <CabecalhoDoDetalhe
        icone="loja"
        titulo="Nuvemshop"
        subtitulo={
          conectada ? `${t("Loja")} #${integration.store_metadata?.store_id ?? "—"}` : undefined
        }
        selos={
          !configured ? (
            <Badge variant="neutral">{t("Não configurado")}</Badge>
          ) : conectada ? (
            <>
              <Badge variant="success">{t("Conectado")}</Badge>
              {/* Fora do estado saudável o selo cru é o que quem dá suporte pede. */}
              {saudavel ? null : <Badge variant="warning">{integration.status}</Badge>}
            </>
          ) : (
            <Badge variant="neutral">{t("Não conectado")}</Badge>
          )
        }
        meta={
          conectada ? (
            <span>
              {t("última sync:")}{" "}
              {integration.last_sync_at
                ? new Date(integration.last_sync_at).toLocaleString(tagDeIdioma(idioma))
                : "—"}
            </span>
          ) : undefined
        }
      />

      {!configured ? (
        // Falta de configuração dita sem jargão, como a do WhatsApp por QR em
        // Conexões: o nome das variáveis e o endereço do portal da Nuvemshop
        // ficam recolhidos, para quem instalou o sistema.
        // A mesma caixa amarela do WhatsApp por QR (`ConnectionsClient`): o
        // mesmo estado, "não ligado nesta instalação", desenhado de um jeito só.
        <div className="rounded-lg bg-warning-bg p-4 text-sm text-warning-fg">
          <h3 className="font-medium">{t("Integração não configurada")}</h3>
          <p className="mt-1">
            {t(
              "A Nuvemshop ainda não está ligada nesta instalação. Quem instalou o sistema precisa cadastrar o aplicativo da loja e guardar as credenciais dele.",
            )}
          </p>
          <details className="mt-2">
            <summary className="cursor-pointer list-none font-medium max-md:inline-flex max-md:min-h-11 max-md:items-center [&::-webkit-details-marker]:hidden">
              {t("Detalhes para quem instalou o sistema")} ›
            </summary>
            <p className="mt-2">
              {t("Configure")}{" "}
              <code className="rounded-md bg-muted px-1 py-0.5 text-xs">NUVEMSHOP_APP_ID</code>,{" "}
              <code className="rounded-md bg-muted px-1 py-0.5 text-xs">NUVEMSHOP_CLIENT_ID</code>{" "}
              {t("e")}{" "}
              <code className="rounded-md bg-muted px-1 py-0.5 text-xs">
                NUVEMSHOP_CLIENT_SECRET
              </code>{" "}
              {t("em")} <code className="rounded-md bg-muted px-1 py-0.5 text-xs">.env.local</code>{" "}
              {t("para ativar a integração.")}
            </p>
            <p className="mt-1">
              {t("Obtenha as credenciais em")}{" "}
              <a
                className="underline"
                href="https://partners.tiendanube.com/"
                target="_blank"
                rel="noreferrer"
              >
                partners.tiendanube.com
              </a>
              .
            </p>
          </details>
        </div>
      ) : !conectada ? (
        <div className="flex flex-col items-start gap-3">
          <div>
            <h3 className="ds-titulo-de-cartao">{t("Conectar Nuvemshop")}</h3>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
              {t("Sincroniza pedidos, produtos e clientes via OAuth + webhooks.")}{" "}
              {t("Você será redirecionado para autorizar o app na sua loja.")}
            </p>
          </div>
          <ConnectButton disabled={!isAdmin} />
          {!isAdmin ? (
            <p className="text-xs text-muted-foreground">
              {t("Somente administradores podem conectar integrações.")}
            </p>
          ) : null}
        </div>
      ) : (
        <>
          <SecaoDoDetalhe titulo={t("O que sincroniza")}>
            <LinhaDoDetalhe
              titulo={t("Sincroniza pedidos, produtos e clientes via OAuth + webhooks.")}
            />
            <LinhaDoDetalhe titulo={t("Escopos:")}>
              <span className="text-[13px] text-muted-foreground">
                {integration.scopes.length > 0 ? integration.scopes.join(", ") : "—"}
              </span>
            </LinhaDoDetalhe>
            <LinhaDoDetalhe titulo={t("Webhooks registrados:")}>
              <span className="text-[15px] font-semibold text-foreground tabular-nums lg:text-sm">
                {webhooks} / 8
              </span>
            </LinhaDoDetalhe>
          </SecaoDoDetalhe>
          {isAdmin ? (
            <div className="flex justify-end">
              <DisconnectButton />
            </div>
          ) : null}
        </>
      )}
    </div>
  );

  // Base E: o título "Conversas" e as abas da área vêm do cabeçalho da casca.
  return (
    <div className="mx-auto flex h-full w-full max-w-[1400px] flex-col gap-4">
      <h2 className="sr-only">{t("Conexões")}</h2>
      <Suspense fallback={null}>
        <StatusToast />
      </Suspense>

      {isAdmin ? (
        <MolduraDaLoja
          transporteNoAr={transporte.apontado && transporte.comChave}
          vozConfigurada={Boolean(process.env.WACALLS_API_BASE_URL)}
          graphParceiro={canalGraphParceiroLigado() ? { label: GRAPH_PARTNER_LABEL } : null}
          estado={estadoDaLoja(integration)}
        >
          {detalhe}
        </MolduraDaLoja>
      ) : (
        <Card className="mx-auto w-full max-w-3xl p-4 sm:p-5">{detalhe}</Card>
      )}
    </div>
  );
}
