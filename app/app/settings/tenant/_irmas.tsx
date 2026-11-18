"use client";

/**
 * A fileira de telas irmãs dos Ajustes da empresa (base E, Etapa 9).
 *
 * Seis telas andam em pares: Organização e Marca, Financeiro e Plano e cobrança,
 * Metas e Recuperação. Cada rota continua existindo e sendo destino do catálogo;
 * aqui só mora o controle segmentado de links que as duas do par repetem no alto,
 * no mesmo desenho de `app/app/companies/_moldura.tsx`.
 *
 * Quem decide se a irmã aparece é a página (servidor), com a MESMA régua de papel
 * da rota de lá: a fileira só desenha o que recebeu. Sem irmã para mostrar, ela
 * não desenha nada, porque um controle de uma opção só não troca coisa nenhuma.
 */
import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

export type TelaIrma =
  "organizacao" | "marca" | "financeiro" | "cobranca" | "metas" | "recuperacao";

type Par = "empresa" | "dinheiro" | "vendas";

const PAR_DA_TELA: Record<TelaIrma, Par> = {
  organizacao: "empresa",
  marca: "empresa",
  financeiro: "dinheiro",
  cobranca: "dinheiro",
  metas: "vendas",
  recuperacao: "vendas",
};

const TELAS_DO_PAR: Record<Par, readonly { id: TelaIrma; href: string }[]> = {
  empresa: [
    { id: "organizacao", href: "/app/settings/tenant" },
    { id: "marca", href: "/app/settings/marca" },
  ],
  dinheiro: [
    { id: "financeiro", href: "/app/settings/tenant/financeiro" },
    { id: "cobranca", href: "/app/settings/billing" },
  ],
  vendas: [
    { id: "metas", href: "/app/settings/metas" },
    { id: "recuperacao", href: "/app/settings/recuperacao" },
  ],
};

const ROTULO_DA_TELA = {
  organizacao: "Organização",
  marca: "Marca",
  financeiro: "Financeiro",
  cobranca: "Plano e cobrança",
  metas: "Metas",
  recuperacao: "Recuperação",
} as const;

const NOME_DO_PAR = {
  empresa: "Organização e marca",
  dinheiro: "Financeiro e plano",
  vendas: "Metas e recuperação",
} as const;

export function TelasIrmas({
  atual,
  esconder = [],
  className,
}: {
  atual: TelaIrma;
  /** As irmãs que esta pessoa não pode abrir (a rota de lá a mandaria para o 403). */
  esconder?: readonly TelaIrma[];
  className?: string;
}) {
  const t = useT();
  const par = PAR_DA_TELA[atual];
  const telas = TELAS_DO_PAR[par].filter(
    (tela) => tela.id === atual || !esconder.includes(tela.id),
  );
  if (telas.length < 2) return null;
  return (
    <nav
      aria-label={t(NOME_DO_PAR[par])}
      data-telas-irmas={par}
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
          {t(ROTULO_DA_TELA[tela.id])}
        </Link>
      ))}
    </nav>
  );
}
