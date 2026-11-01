"use client";

/**
 * NAUTILUS: o índice de Configurações com busca (Etapa 11).
 *
 * Recebe do servidor só os endereços já filtrados pelo papel, nos grupos de
 * `lib/nautilus/indice-de-ajustes.ts`; nome, explicação e ícone vêm do mesmo
 * catálogo do menu. A busca procura no nome e na explicação, sem acento.
 */
import { useMemo, useState } from "react";
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { NAV_DESTINATIONS } from "@/lib/navigation/registry";
import { PALAVRAS_DO_AJUSTE, casaComABusca, type GrupoDeAjustes } from "@/lib/nautilus/indice-de-ajustes";
import { CaretRight, MagnifyingGlass } from "@/lib/ui/icons";

const POR_HREF = new Map(NAV_DESTINATIONS.map((d) => [d.href, d]));

export function IndiceDeAjustes({ grupos }: { grupos: GrupoDeAjustes[] }) {
  const t = useT();
  const [busca, setBusca] = useState("");
  const buscando = busca.trim() !== "";

  const visiveis = useMemo(
    () =>
      grupos
        .map((g) => ({
          ...g,
          itens: g.hrefs
            .map((h) => POR_HREF.get(h))
            .filter((d): d is NonNullable<typeof d> => d !== undefined)
            .filter((d) => casaComABusca(busca, t(d.label), t(d.description), PALAVRAS_DO_AJUSTE[d.href] ?? "")),
        }))
        .filter((g) => g.itens.length > 0),
    [grupos, busca, t],
  );

  return (
    <div className="flex flex-col gap-6" data-indice-de-ajustes="">
      <div className="relative max-w-xl">
        <MagnifyingGlass
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t("Procure um ajuste: WhatsApp, senha, equipe, marca…")}
          aria-label={t("Procurar nos ajustes")}
          className="min-h-11 pl-9"
        />
      </div>

      {visiveis.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Nenhum ajuste com esse nome.")}</p>
      ) : (
        visiveis.map((g) => {
          const grade = (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {g.itens.map((d) => {
                const Icone = d.icon;
                return (
                  <Link key={d.href} href={d.href} className="block">
                    <Card className="flex h-full min-h-11 gap-3 p-4 transition-colors hover:border-border-strong">
                      <Icone size={20} weight="regular" aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div>
                        <h3 className="text-sm font-semibold">{t(d.label)}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">{t(d.description)}</p>
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          );
          return g.recolhido ? (
            <details key={g.id} className="group space-y-3" open={buscando || undefined} data-grupo-de-ajustes={g.id}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <CaretRight size={12} className="transition-transform group-open:rotate-90" aria-hidden />
                {t(g.titulo)}
              </summary>
              {grade}
            </details>
          ) : (
            <section key={g.id} className="space-y-3" data-grupo-de-ajustes={g.id}>
              <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{t(g.titulo)}</h2>
              {grade}
            </section>
          );
        })
      )}
    </div>
  );
}
