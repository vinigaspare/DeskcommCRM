"use client";

import { Button } from "@/components/ui/button";
import { useParadaDoSite } from "@/hooks/inbox/useParadaDoSite";
import { useT } from "@/hooks/i18n/useT";
import { Pause } from "@/lib/ui/icons";

interface Props {
  conversationId: string;
  /** `channel_sessions.provider` da conversa: só a do site para assim. */
  provider: string | null;
  /** Gerente ou admin: quem pode reabrir. A rota confere de novo no servidor. */
  podeReabrir: boolean;
}

/**
 * O visitante do chat do site pediu para parar (migration 9949): ele chegou a uma
 * ficha que já existia sem prova de posse, e o pedido dele para só o chat do site
 * deste contato. Enquanto a faixa aparece, nada sai por esta conversa. Quem
 * gerencia pode reabrir; os demais leem o motivo.
 */
export function ChatDoSiteParado({ conversationId, provider, podeReabrir }: Props) {
  const t = useT();
  const { paradoEm, reabrir } = useParadaDoSite(conversationId, provider === "site");
  if (provider !== "site" || !paradoEm) return null;

  return (
    <div
      role="status"
      data-testid="chat-do-site-parado"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-warning bg-warning-bg px-4 py-2 text-sm text-warning-fg"
    >
      <span className="flex items-center gap-2">
        <Pause size={16} weight="duotone" className="shrink-0" aria-hidden />
        {t("O visitante pediu para parar o chat do site. Nada sai por esta conversa.")}
      </span>
      {podeReabrir && (
        <Button size="sm" variant="outline" disabled={reabrir.isPending} onClick={() => reabrir.mutate()}>
          {t("Reabrir o chat do site")}
        </Button>
      )}
    </div>
  );
}
