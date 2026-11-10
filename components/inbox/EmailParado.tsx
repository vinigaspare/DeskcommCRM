"use client";

import { Button } from "@/components/ui/button";
import { useParadaDoEmail } from "@/hooks/inbox/useParadaDoEmail";
import { useT } from "@/hooks/i18n/useT";
import { Pause } from "@/lib/ui/icons";

interface Props {
  conversationId: string;
  /** `channel_sessions.provider` da conversa: só a de e-mail para assim. */
  provider: string | null;
  /** Gerente ou admin: quem pode reabrir. A rota confere de novo no servidor. */
  podeReabrir: boolean;
}

/**
 * O remetente de um e-mail sem prova de domínio pediu para parar (migration 9952):
 * o pedido dele para só o e-mail desta conversa, sem bloquear a ficha. Enquanto a
 * faixa aparece, nada sai por esta conversa. Quem gerencia pode reabrir; os
 * demais leem o motivo. Mesmo desenho de `ChatDoSiteParado`.
 */
export function EmailParado({ conversationId, provider, podeReabrir }: Props) {
  const t = useT();
  const { paradoEm, reabrir } = useParadaDoEmail(conversationId, provider === "email");
  if (provider !== "email" || !paradoEm) return null;

  return (
    <div
      role="status"
      data-testid="email-parado"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-warning bg-warning-bg px-4 py-2 text-sm text-warning-fg"
    >
      <span className="flex items-center gap-2">
        <Pause size={16} weight="duotone" className="shrink-0" aria-hidden />
        {t("O remetente pediu para parar e o domínio dele não foi verificado. Nada sai por esta conversa de e-mail.")}
      </span>
      {podeReabrir && (
        <Button size="sm" variant="outline" disabled={reabrir.isPending} onClick={() => reabrir.mutate()}>
          {t("Reabrir o e-mail")}
        </Button>
      )}
    </div>
  );
}
