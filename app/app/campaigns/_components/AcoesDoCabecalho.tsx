"use client";
/**
 * Os botões de Campanhas no cabeçalho da casca: "Nova campanha" (o principal) e
 * "Configuração" ao lado. No celular ficam só com o ícone; o nome acessível é o
 * mesmo de sempre.
 */
import Link from "next/link";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { Gear, Plus } from "@/lib/ui/icons";

export function AcoesDoCabecalho({ semConfiguracao = false }: { semConfiguracao?: boolean }) {
  const t = useT();
  return (
    <NoCabecalho>
      {semConfiguracao ? null : (
        <Button variant="secondary" asChild className="max-md:w-11 max-md:px-0">
          <Link href="/app/campaigns/settings" aria-label={t("Configuração")}>
            <Gear aria-hidden />
            <span className="max-md:sr-only">{t("Configuração")}</span>
          </Link>
        </Button>
      )}
      <Button asChild className="max-md:w-11 max-md:px-0">
        <Link href="/app/campaigns/new" aria-label={t("Nova campanha")}>
          <Plus weight="bold" aria-hidden />
          <span className="max-md:sr-only">{t("Nova campanha")}</span>
        </Link>
      </Button>
    </NoCabecalho>
  );
}
