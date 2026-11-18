"use client";

/**
 * O botão principal da Equipe, no cabeçalho da casca (base E, Etapa 9).
 *
 * É o mesmo link de sempre para `/app/team/invite`: abrir o formulário não manda
 * convite nenhum. No celular fica só o ícone, e o nome acessível continua
 * "Convidar membros" nas duas larguras.
 */
import { BotaoDoCabecalho, NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { useT } from "@/hooks/i18n/useT";
import { Plus } from "@/lib/ui/icons";

export function BotaoConvidar() {
  const t = useT();
  return (
    <NoCabecalho>
      <BotaoDoCabecalho
        href="/app/team/invite"
        icone={Plus}
        rotulo={t("Convidar membros")}
        rotuloVisivel={t("Convidar")}
        data-testid="convidar-membros"
      />
    </NoCabecalho>
  );
}
