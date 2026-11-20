"use client";

/**
 * O "não encontrada" DENTRO do app (lote 5, revisão no celular de 19/11/2026).
 *
 * Só existia `app/not-found.tsx`, fora do layout do app: uma tela de módulo
 * desligado (Empresas, Propostas, Comandas…) abria o cartão de 404 sem menu e
 * sem a barra de baixo, e no celular a única saída era "Voltar". Aqui o cartão
 * mora dentro da casca, então o menu, o topo e a barra continuam onde estão.
 * O de fora segue valendo para quem chega sem sessão (link quebrado, robô).
 */
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { MagnifyingGlass } from "@/lib/ui/icons";

export default function NaoEncontradaNoApp() {
  const t = useT();
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-xl bg-surface px-6 py-10 text-center shadow-sm">
        <div className="mx-auto mb-3 grid size-10 place-items-center rounded-lg bg-surface-elevated text-muted-foreground">
          <MagnifyingGlass size={20} aria-hidden />
        </div>
        <h1 className="text-base font-semibold text-foreground">
          {t("404 — Página não encontrada")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("Verifique o link ou volte para Conversas.")}
        </p>
        <div className="mt-5 flex justify-center">
          <Button asChild variant="outline">
            <Link href="/app/inbox">{t("Voltar para Conversas")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
