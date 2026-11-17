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

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { useT } from "@/hooks/i18n/useT";
import { NAV_DESTINATIONS } from "@/lib/navigation/registry";
import { PALAVRAS_DO_AJUSTE, casaComABusca, type GrupoDeAjustes } from "@/lib/nautilus/indice-de-ajustes";
import { CaretRight, ListChecks, MagnifyingGlass } from "@/lib/ui/icons";

/** A tela que ensina o caminho: vai para o cabeçalho quando a pessoa pode abri-la. */
const GUIADA = "/app/settings/configuracao-guiada";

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

  const temGuiada = grupos.some((g) => g.hrefs.includes(GUIADA));
  const comuns = visiveis.filter((g) => !g.recolhido);
  const recolhidos = visiveis.filter((g) => g.recolhido);

  // Base E: cada grupo é uma lista agrupada, com ícone em quadro azul claro,
  // nome, explicação e seta.
  const lista = (g: (typeof visiveis)[number]) => (
    <ListaAgrupada>
      {g.itens.map((d) => {
        const Icone = d.icon;
        return (
          <LinhaDaLista
            key={d.href}
            href={d.href}
            inicio={
              <span className="grid size-10 place-items-center rounded-lg bg-accent-soft text-accent-500" aria-hidden>
                <Icone size={20} weight="regular" />
              </span>
            }
            titulo={t(d.label)}
            descricao={t(d.description)}
          />
        );
      })}
    </ListaAgrupada>
  );

  return (
    <div className="flex flex-col gap-6" data-indice-de-ajustes="">
      {temGuiada ? (
        <NoCabecalho>
          <Button asChild variant="outline" aria-label={t("Configuração guiada")} className="max-md:w-11 max-md:px-0">
            <Link href={GUIADA}>
              <ListChecks size={18} aria-hidden />
              <span className="max-md:hidden">{t("Configuração guiada")}</span>
            </Link>
          </Button>
        </NoCabecalho>
      ) : null}
      <div className="relative mx-auto w-full max-w-2xl">
        <MagnifyingGlass
          size={18}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t("Procure um ajuste: WhatsApp, senha, equipe, marca…")}
          aria-label={t("Procurar nos ajustes")}
          className="h-12 rounded-full border-transparent bg-surface pl-11 shadow-xs"
        />
      </div>

      {visiveis.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("Nenhum ajuste com esse nome.")}</p>
      ) : (
        <>
          {/* Duas colunas que enchem de cima para baixo: grupo curto não deixa buraco ao lado de grupo comprido. */}
          <div className="gap-x-6 lg:columns-2">
            {comuns.map((g) => (
              <section key={g.id} className="mb-6 break-inside-avoid space-y-2" data-grupo-de-ajustes={g.id}>
                <h2 className="px-1 text-[13px] font-semibold text-muted-foreground">{t(g.titulo)}</h2>
                {lista(g)}
              </section>
            ))}
          </div>
          {recolhidos.map((g) => (
            <details key={g.id} className="group space-y-2" open={buscando || undefined} data-grupo-de-ajustes={g.id}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-1 text-[13px] font-semibold text-muted-foreground">
                <CaretRight size={12} className="transition-transform group-open:rotate-90" aria-hidden />
                {t(g.titulo)}
              </summary>
              <div className="lg:max-w-[calc(50%-0.75rem)]">{lista(g)}</div>
            </details>
          ))}
        </>
      )}
    </div>
  );
}
