/**
 * A fileira de Conhecimento (base E): Materiais, Revisão e Memória são três
 * rotas que moram na mesma aba da casca. Revisão e Memória não têm aba própria,
 * então é esta fileira de links que leva de uma para a outra.
 *
 * Sem `"use client"` e sem hook de propósito: as quatro páginas que a desenham
 * são de servidor e passam o `t` delas (`traduzir` com o idioma de quem lê).
 *
 * Papel: as três páginas exigem o mesmo (gerente ou administrador, ou
 * administrador da plataforma fora do suporte) e nenhuma depende de módulo.
 * Quem chegou a uma delas já pode abrir as outras duas, por isso os três links
 * aparecem sempre. Se uma das páginas mudar de regra, a fileira muda junto.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { cn } from "@/lib/utils";

export type TelaDoConhecimento = "materiais" | "revisao" | "memoria";

export function FileiraDoConhecimento({
  atual,
  t,
  className,
}: {
  atual: TelaDoConhecimento;
  t: (texto: string) => string;
  className?: string;
}) {
  const telas: readonly { id: TelaDoConhecimento; href: string; rotulo: string }[] = [
    { id: "materiais", href: "/app/ai/knowledge/sources", rotulo: t("Materiais") },
    { id: "revisao", href: "/app/ai/knowledge/revisao", rotulo: t("Revisão") },
    { id: "memoria", href: "/app/ai/memory", rotulo: t("Memória") },
  ];
  return (
    <nav
      aria-label={t("Telas de Conhecimento")}
      data-testid="fileira-do-conhecimento"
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
