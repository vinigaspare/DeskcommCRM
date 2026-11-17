"use client";

/**
 * O botão principal da Equipe, no cabeçalho da casca (base E, Etapa 9).
 *
 * É o mesmo link de sempre para `/app/team/invite`: abrir o formulário não manda
 * convite nenhum. No celular fica só o ícone, e o nome acessível continua
 * "Convidar membros" nas duas larguras.
 */
import Link from "next/link";

import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { Plus } from "@/lib/ui/icons";

export function BotaoConvidar() {
  const t = useT();
  return (
    <NoCabecalho>
      <Button asChild className="shrink-0 max-md:px-3" data-testid="convidar-membros">
        <Link href="/app/team/invite" aria-label={t("Convidar membros")}>
          <Plus size={18} aria-hidden />
          <span className="max-md:hidden">{t("Convidar")}</span>
        </Link>
      </Button>
    </NoCabecalho>
  );
}
