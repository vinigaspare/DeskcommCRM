"use client";

/**
 * O SELO DA ORIGEM do contato (base E): de onde a pessoa chegou, em azul claro,
 * na lista, no resumo e no cabeçalho da ficha.
 *
 * Lê a coluna `contacts.source`. Os valores que o sistema grava têm nome em
 * português na tabela abaixo; valor que não está nela (origem de integração,
 * `utm_source` de campanha) aparece como foi gravado, porque é dado, e não
 * frase de tela.
 */
import { Badge } from "@/components/ui/badge";
import { useT } from "@/hooks/i18n/useT";
import { ORIGEM_AGENDA_DO_CELULAR } from "@/lib/leads/origem-do-contato";
import { cn } from "@/lib/utils";

const ROTULO_DA_ORIGEM = {
  manual: "Manual",
  whatsapp: "WhatsApp",
  site: "Site (landing page)",
  nuvemshop: "Nuvemshop",
  import_csv: "Importado (CSV)",
  [ORIGEM_AGENDA_DO_CELULAR]: "Agenda do celular",
  meta_ads: "Anúncio da Meta",
  google_ads: "Anúncio do Google",
} as const;

type OrigemConhecida = keyof typeof ROTULO_DA_ORIGEM;

function ehConhecida(origem: string): origem is OrigemConhecida {
  return Object.prototype.hasOwnProperty.call(ROTULO_DA_ORIGEM, origem);
}

export function SeloDaOrigem({
  origem,
  comRotulo = false,
  className,
}: {
  origem: string | null | undefined;
  /** No cabeçalho da ficha e no resumo: "Origem: Site". Na lista, só o valor. */
  comRotulo?: boolean;
  className?: string;
}) {
  const t = useT();
  const cru = (origem ?? "").trim();
  if (!cru) return null;
  const nome = ehConhecida(cru) ? t(ROTULO_DA_ORIGEM[cru]) : cru;
  return (
    <Badge
      className={cn("max-w-full truncate whitespace-nowrap", className)}
      data-origem-do-contato={cru}
    >
      {comRotulo ? `${t("Origem")}: ${nome}` : nome}
    </Badge>
  );
}
