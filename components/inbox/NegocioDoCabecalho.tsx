"use client";

/**
 * NAUTILUS, base E (Etapa 3): O NEGÓCIO PRESO AO CABEÇALHO DA CONVERSA.
 *
 * Quem atende precisa saber, sem abrir a ficha, em que pé está a venda de quem
 * escreveu: o que é, quanto vale e em que etapa está. A faixa mostra o negócio
 * ABERTO mais recente do contato e leva a ele. Sem negócio aberto ela não
 * existe: não há o que mostrar, e uma faixa vazia só gastaria altura da conversa.
 *
 * Lê a rota leve `contacts/[id]/negocios` (a mesma da ficha única), e não a
 * `crm-summary` do painel: aquela traz pedidos, atividades e enriquecimento, e o
 * painel nem está montado no celular e nas telas médias.
 *
 * Mudar a etapa continua no bloco "Negócio" do painel da direita; aqui é leitura.
 */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { formatCents, MOEDA_PADRAO } from "@/lib/money";
import { ordenarNegocios, type NegocioDaFicha } from "@/lib/nautilus/ficha";
import { CaretRight, Stack } from "@/lib/ui/icons";

/** O negócio que a faixa mostra: o aberto e próprio do contato mexido por último. */
export function negocioDoCabecalho(negocios: readonly NegocioDaFicha[]): NegocioDaFicha | null {
  return ordenarNegocios(negocios.filter((n) => n.status === "open" && !n.relacionado))[0] ?? null;
}

export function NegocioDoCabecalho({ contactId }: { contactId: string | null | undefined }) {
  const t = useT();
  const { data } = useQuery({
    queryKey: ["negocios-do-contato", contactId],
    enabled: Boolean(contactId),
    staleTime: 30_000,
    queryFn: () =>
      apiClient.get<{ data: { negocios: NegocioDaFicha[] } }>(`/api/v1/contacts/${contactId}/negocios`),
  });
  const negocio = negocioDoCabecalho(data?.data.negocios ?? []);
  if (!negocio) return null;
  return (
    <Link
      href={`/app/leads/${negocio.id}`}
      data-testid="negocio-do-cabecalho"
      aria-label={`${t("Abrir o negócio")} ${negocio.title}`}
      className="group/negocio flex min-w-0 items-center gap-2 border-b border-border/60 px-3 py-2 text-[13px] transition-colors hover:bg-surface-elevated focus-visible:bg-surface-elevated focus-visible:outline-hidden md:px-4 max-md:group-data-[teclado-aberto]/conversa:hidden"
    >
      <Stack size={16} className="shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 truncate font-semibold text-foreground">{negocio.title}</span>
      {negocio.value_cents != null ? (
        <span className="shrink-0 tabular-nums text-foreground">
          {formatCents(negocio.value_cents, negocio.currency ?? MOEDA_PADRAO)}
        </span>
      ) : null}
      {negocio.etapa ? (
        <Badge variant="warning" className="shrink-0">
          {negocio.etapa}
        </Badge>
      ) : null}
      {negocio.funil ? (
        <span className="min-w-0 truncate text-muted-foreground max-sm:hidden">{negocio.funil}</span>
      ) : null}
      <CaretRight size={14} className="ml-auto shrink-0 text-muted-foreground transition-transform group-hover/negocio:translate-x-0.5" aria-hidden />
    </Link>
  );
}
