"use client";
import { QueryClientContext } from "@tanstack/react-query";
import { useContext } from "react";

import { useNaoLidasDoChat } from "@/hooks/chat-da-equipe/useChatDaEquipe";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

/**
 * Nautilus: as mensagens do chat da equipe que a pessoa ainda não leu — o
 * número ao lado de "Chat da equipe" no menu. Mesmo desenho do contador da
 * fila; zero não desenha nada. Acima de 99, "99+".
 */
export function ContadorDoChat({ compacto }: { compacto: boolean }) {
  // O menu também é montado sem React Query (testes da casca): ali não há o que contar.
  if (!useContext(QueryClientContext)) return null;
  return <Contador compacto={compacto} />;
}

function Contador({ compacto }: { compacto: boolean }) {
  const t = useT();
  const { data } = useNaoLidasDoChat(true);
  const total = data?.total ?? 0;
  if (!total) return null;
  const rotulo = total === 1 ? t("1 mensagem não lida da equipe") : `${total} ${t("mensagens não lidas da equipe")}`;
  return (
    <span
      data-testid="contador-do-chat"
      aria-label={rotulo}
      title={rotulo}
      className={cn(
        "rounded-full bg-red-600 text-[10px] font-semibold leading-none text-white tabular-nums",
        compacto ? "absolute top-1 right-1 h-2 w-2" : "ml-auto px-1.5 py-0.5",
      )}
    >
      {compacto ? null : total > 99 ? "99+" : total}
    </span>
  );
}
