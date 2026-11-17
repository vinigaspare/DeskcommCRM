/**
 * A fileira de Anúncios (base E): Meta, Google e Por campanha são três rotas
 * que moram na mesma aba da casca ("Anúncios", cujo endereço é `/app/ads/meta`).
 * Google e Por campanha não têm aba própria, então é esta fileira de links que
 * leva de uma para a outra.
 *
 * Sem `"use client"` e sem hook de propósito: as três páginas que a desenham
 * são de servidor e passam o `t` delas (`traduzir` com o idioma de quem lê).
 *
 * Papel: as três páginas exigem o mesmo (gerente ou administrador, ou
 * administrador da plataforma fora do suporte) e nenhuma depende de módulo
 * (`lib/navigation/catalogo.ts`: as três são `minRole: "manager"`). Quem chegou
 * a uma delas já pode abrir as outras duas, por isso os três links aparecem
 * sempre. Se uma das páginas mudar de regra, a fileira muda junto.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export type TelaDeAnuncios = "meta" | "google" | "campanhas";

export function FileiraDeAnuncios({
  atual,
  t,
  className,
}: {
  atual: TelaDeAnuncios;
  t: (texto: string) => string;
  className?: string;
}) {
  const telas: readonly { id: TelaDeAnuncios; href: string; rotulo: string }[] = [
    { id: "meta", href: "/app/ads/meta", rotulo: t("Meta") },
    { id: "google", href: "/app/ads/google", rotulo: t("Google") },
    { id: "campanhas", href: "/app/ads/campanhas", rotulo: t("Por campanha") },
  ];
  return (
    <nav
      aria-label={t("Telas de Anúncios")}
      data-testid="fileira-de-anuncios"
      className={cn(
        trilhoSegmentado,
        "shrink-0 self-start max-md:flex max-md:self-stretch",
        className,
      )}
    >
      {telas.map((tela) => (
        <Link
          key={tela.id}
          href={tela.href}
          aria-current={tela.id === atual ? "page" : undefined}
          className={cn(opcaoSegmentada(tela.id === atual), "max-md:flex-1 max-md:justify-center")}
        >
          {tela.rotulo}
        </Link>
      ))}
    </nav>
  );
}
