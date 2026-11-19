"use client";

/**
 * NAUTILUS: a origem do cliente na ficha única (Bloco 5.2 do pós-virada).
 *
 * Cada chegada (anúncio de WhatsApp, site, formulário, página de captura, link
 * rastreável, Lead Ads, cadastro manual) é uma linha, da mais recente para a
 * mais antiga. A mais antiga é o primeiro toque e a mais recente, o último; o
 * negócio que cada toque originou aparece embaixo dele.
 */
import Link from "next/link";
import { format } from "date-fns";
import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { CanalDoToque, PlataformaDoToque, ToqueDaFicha } from "@/lib/leads/toques";
import { Kanban } from "@/lib/ui/icons";

export function useToquesDoCliente(contactId: string) {
  return useQuery({
    queryKey: ["ficha", "toques", contactId],
    queryFn: async () =>
      (
        await apiClient.get<{ data: { toques: ToqueDaFicha[] } }>(
          `/api/v1/contacts/${contactId}/toques`,
        )
      ).data.toques,
  });
}

/** O nome da plataforma é marca: não se traduz. */
const NOME_DA_PLATAFORMA: Record<PlataformaDoToque, string> = {
  meta_ads: "Meta",
  google_ads: "Google",
  tiktok_ads: "TikTok",
  microsoft_ads: "Microsoft",
  linkedin_ads: "LinkedIn",
};

function useRotuloDoCanal() {
  const t = useT();
  return (canal: CanalDoToque): string => {
    switch (canal) {
      case "anuncio_whatsapp":
        return t("Anúncio de WhatsApp");
      case "site":
        return t("Visita ao site");
      case "formulario":
        return t("Formulário");
      case "pagina_de_captura":
        return t("Página de captura");
      case "link_rastreavel":
        return t("Link rastreável");
      case "lead_ads":
        return t("Formulário da Meta (Lead Ads)");
      case "manual":
        return t("Cadastro manual");
    }
  };
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  if (!valor) return null;
  return (
    <div className="flex min-w-0 gap-2 text-xs">
      <dt className="shrink-0 text-muted-foreground">{rotulo}</dt>
      <dd className="min-w-0 break-words">{valor}</dd>
    </div>
  );
}

export function OrigemDaFicha({ contactId }: { contactId: string }) {
  const t = useT();
  const locale = useLocaleDeData();
  const rotuloDoCanal = useRotuloDoCanal();
  const toques = useToquesDoCliente(contactId);

  if (toques.isLoading)
    return (
      <div className="space-y-2" aria-hidden>
        <div className="ds-esqueleto h-14 w-full rounded-lg" />
        <div className="ds-esqueleto h-14 w-full rounded-lg" />
      </div>
    );
  if (toques.isError)
    return (
      <p className="text-sm text-error-fg">{t("Não foi possível carregar. Atualize a página.")}</p>
    );
  const lista = toques.data ?? [];
  if (lista.length === 0)
    return (
      <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
        {t(
          "Nenhuma chegada registrada ainda. Ela aparece quando o cliente chega por anúncio, site, formulário ou cadastro.",
        )}
      </p>
    );

  return (
    // O fio que liga os toques é o `before` da lista, como na linha do tempo da fundação.
    <ol
      className="relative space-y-4 pl-5 before:absolute before:top-2 before:bottom-2 before:left-[4px] before:w-0.5 before:rounded-full before:bg-border"
      data-origem-da-ficha=""
    >
      {lista.map((toque, i) => {
        const ultimo = i === 0;
        const primeiro = i === lista.length - 1;
        const campanha = toque.campanha_nome ?? toque.utm_campaign;
        const fonte = [toque.utm_source, toque.utm_medium].filter(Boolean).join(" / ") || null;
        return (
          <li key={toque.id} className="relative">
            <span
              className="absolute top-1.5 -left-5 size-2.5 rounded-full bg-accent-500"
              aria-hidden
            />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[15px] font-medium lg:text-sm">
                {rotuloDoCanal(toque.canal)}
              </span>
              {toque.plataforma && (
                <Badge variant="outline">{NOME_DA_PLATAFORMA[toque.plataforma]}</Badge>
              )}
              {primeiro && <Badge variant="secondary">{t("Primeiro toque")}</Badge>}
              {ultimo && !primeiro && <Badge variant="secondary">{t("Último toque")}</Badge>}
              <time
                className="ml-auto text-xs text-muted-foreground tabular-nums"
                dateTime={toque.ocorrido_em}
              >
                {format(new Date(toque.ocorrido_em), "dd/MM/yyyy HH:mm", { locale })}
              </time>
            </div>
            <dl className="mt-1 space-y-0.5">
              <Linha rotulo={t("Campanha")} valor={campanha} />
              <Linha rotulo={t("Conjunto")} valor={toque.conjunto_nome} />
              <Linha rotulo={t("Anúncio")} valor={toque.anuncio_nome ?? toque.utm_content} />
              <Linha rotulo={t("Fonte")} valor={fonte} />
              <Linha rotulo={t("Veio de")} valor={toque.site_de_origem} />
              <Linha rotulo={t("Página de entrada")} valor={toque.pagina_de_entrada} />
            </dl>
            {toque.negocios.length > 0 && (
              <ul className="mt-1.5 flex flex-wrap gap-2">
                {toque.negocios.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={`/app/leads/${n.id}`}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface-elevated px-3 text-xs transition-colors duration-fast hover:bg-neutral-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-lg:min-h-11"
                    >
                      <Kanban size={14} aria-hidden />
                      <span>
                        {t("Originou o negócio")} {n.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
