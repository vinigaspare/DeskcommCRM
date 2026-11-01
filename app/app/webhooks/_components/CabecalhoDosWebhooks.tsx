"use client";
import { useInterfaceNova } from "@/components/nautilus/menu-novo-base";
import { useT } from "@/hooks/i18n/useT";

/**
 * O título da tela. Na interface nova ela se chama "Automações" (é o que o menu
 * diz e o que a pessoa veio fazer); "Webhooks" fica para a interface antiga.
 */
export function CabecalhoDosWebhooks() {
  const t = useT();
  const interfaceNova = useInterfaceNova();
  return (
    <header>
      <h1 className="text-2xl font-semibold tracking-tight">{interfaceNova ? t("Automações") : "Webhooks"}</h1>
      <p className="text-sm text-muted-foreground">
        {interfaceNova
          ? t("O que o sistema faz sozinho quando algo acontece, e os formulários de fora que trazem contatos.")
          : t("Receba contatos de fora (landing pages, formulários) e crie automações que agem sozinhas.")}
      </p>
    </header>
  );
}
