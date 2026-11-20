"use client";
/**
 * A tela de Campanhas em mestre e detalhe (base E).
 *
 * No computador: a lista em cartão à esquerda e a campanha escolhida à direita.
 * Em `/app/campaigns` a escolhida é a primeira da lista (a tela nunca abre com
 * o lado direito vazio); em `/app/campaigns/[id]` é a da URL.
 *
 * No celular são duas telas: `/app/campaigns` mostra só a lista, e
 * `/app/campaigns/[id]` só a campanha, com "‹ Campanhas" para voltar. O lado
 * que não aparece não é montado, para não buscar o que ninguém vê.
 *
 * O painel da campanha vem por `painel`, e não por import: ele mora em
 * `[id]/_client.tsx`, que por sua vez usa esta moldura.
 */
import { useSearchParams } from "next/navigation";
import { useCallback, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/empty";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { Megaphone } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { AcoesDoCabecalho } from "./AcoesDoCabecalho";
import {
  EsqueletoDaLista,
  ListaLateralDeCampanhas,
  type EstadoDaLista,
} from "./ListaLateralDeCampanhas";
import { useTelaLarga } from "./useTelaLarga";

export function MolduraDeCampanhas({
  abertaId,
  painel,
  esqueletoDoPainel,
}: {
  /** A campanha da URL, ou `null` na lista. */
  abertaId: string | null;
  painel: (id: string) => ReactNode;
  esqueletoDoPainel: ReactNode;
}) {
  const t = useT();
  const largo = useTelaLarga();
  const situacao = useSearchParams()?.get("situacao") ?? null;
  const [primeiraId, setPrimeiraId] = useState<string | null>(null);
  const [estado, setEstado] = useState<EstadoDaLista>("carregando");
  const onLista = useCallback((id: string | null, e: EstadoDaLista) => {
    setPrimeiraId(id);
    setEstado(e);
  }, []);

  const naLista = abertaId === null;
  // Sem campanha nenhuma, o convite ocupa a largura toda: não há detalhe a mostrar.
  const soConvite = naLista && estado === "vazia";
  const escolhida = abertaId ?? (largo ? primeiraId : null);

  return (
    <div className="mx-auto w-full max-w-[1600px]" data-testid="campanhas">
      <h2 className="sr-only">{t("Campanhas")}</h2>
      <AcoesDoCabecalho />
      <div
        className={cn(
          "grid items-start gap-4",
          // A lista desce até a altura da campanha aberta, como no desenho, em
          // vez de encolher ao conteúdo e deixar a coluna vazia embaixo.
          !soConvite && "lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-stretch",
        )}
      >
        <aside className={cn("min-w-0", !naLista && "max-lg:hidden")}>
          {naLista || largo ? (
            <ListaLateralDeCampanhas
              abertaId={escolhida}
              situacaoInicial={situacao}
              onLista={onLista}
            />
          ) : (
            <EsqueletoDaLista />
          )}
        </aside>
        {soConvite ? null : (
          <section
            className={cn("min-w-0", naLista && "max-lg:hidden")}
            aria-label={t("Campanha aberta")}
          >
            {abertaId ? (
              painel(abertaId)
            ) : !largo || estado === "carregando" ? (
              esqueletoDoPainel
            ) : primeiraId ? (
              painel(primeiraId)
            ) : (
              <Card className="p-2">
                <EmptyState icon={Megaphone} headline={t("Nenhuma campanha para mostrar.")} />
              </Card>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
