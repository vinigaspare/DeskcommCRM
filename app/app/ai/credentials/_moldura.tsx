"use client";

/**
 * A fileira de links entre Chaves e Modelos (base E, Etapa 6).
 *
 * As duas são telas irmãs sem aba própria na casca: moram em "Mais", na aba IA.
 * O controle segmentado no alto do conteúdo troca entre elas com links, e cada
 * rota continua existindo. O título "IA" e o botão principal são da casca.
 *
 * As duas páginas pedem o mesmo papel (gestor ou acima, conferido em cada
 * `page.tsx`), então quem abriu uma pode abrir a outra: os dois links aparecem
 * sempre. Se um dia o papel de uma delas mudar, o link dela passa a depender
 * dele aqui.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

export type TelaDeChavesEModelos = "chaves" | "modelos";

const TELAS: readonly { id: TelaDeChavesEModelos; href: string }[] = [
  { id: "chaves", href: "/app/ai/credentials" },
  { id: "modelos", href: "/app/ai/providers" },
];
const ROTULO_DA_TELA = {
  chaves: "Chaves",
  modelos: "Modelos",
} as const;

export function FileiraDeChavesEModelos({ atual }: { atual: TelaDeChavesEModelos }) {
  const t = useT();
  return (
    <nav
      aria-label={t("Chaves e modelos")}
      data-testid="fileira-chaves-e-modelos"
      className={cn(trilhoSegmentado, "shrink-0 self-start max-md:flex max-md:self-stretch")}
    >
      {TELAS.map((tela) => (
        <Link
          key={tela.id}
          href={tela.href}
          aria-current={tela.id === atual ? "page" : undefined}
          className={cn(opcaoSegmentada(tela.id === atual), "max-md:flex-1 max-md:justify-center")}
        >
          {t(ROTULO_DA_TELA[tela.id])}
        </Link>
      ))}
    </nav>
  );
}
