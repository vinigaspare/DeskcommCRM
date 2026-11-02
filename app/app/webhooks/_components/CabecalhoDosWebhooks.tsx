"use client";
import { useT } from "@/hooks/i18n/useT";

/**
 * O título da tela: "Automações" (é o que o menu diz e o que a pessoa veio
 * fazer). Até o passo 2.2 do pós-virada a interface antiga dizia "Webhooks".
 */
export function CabecalhoDosWebhooks() {
  const t = useT();
  return (
    <header>
      <h1 className="text-2xl font-semibold tracking-tight">{t("Automações")}</h1>
      <p className="text-sm text-muted-foreground">
        {t("O que o sistema faz sozinho quando algo acontece, e os formulários de fora que trazem contatos.")}
      </p>
    </header>
  );
}
