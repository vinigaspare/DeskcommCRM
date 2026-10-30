"use client";
/**
 * NAUTILUS: A FAIXA DAS MENSAGENS AGENDADAS — logo acima do campo de mensagem.
 *
 * Mostra o que vai sair, o que está saindo e o que não saiu, com o motivo. O
 * atendente cancela a que vai sair e dispensa a que falhou pelo mesmo botão.
 * Sem nada agendado, a faixa não ocupa espaço.
 */
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import {
  useCancelarMensagemAgendada,
  useMensagensAgendadas,
} from "@/hooks/inbox/useMensagensAgendadas";
import { Clock, Warning, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function MensagensAgendadas({ conversationId }: { conversationId: string }) {
  const t = useT();
  const tag = useTagDeIdioma();
  const { data } = useMensagensAgendadas(conversationId);
  const cancelar = useCancelarMensagemAgendada(conversationId);
  if (!data || data.length === 0) return null;

  return (
    <ul className="space-y-1" aria-label={t("Mensagens agendadas")}>
      {data.map((m) => {
        const quando = new Date(m.send_at).toLocaleString(tag, {
          weekday: "short",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
        const falhou = m.status === "failed";
        return (
          <li
            key={m.id}
            className={cn(
              "flex items-start gap-2 rounded-md border px-2 py-1.5 text-xs",
              falhou ? "border-destructive/40 bg-destructive/5" : "border-border bg-muted/40",
            )}
          >
            {falhou ? (
              <Warning size={14} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
            ) : (
              <Clock size={14} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {falhou
                  ? `${t("Não saiu")} (${quando})`
                  : m.status === "sending"
                    ? t("Saindo agora")
                    : `${t("Agendada para")} ${quando}`}
                {!falhou && m.repeticao === "semanal" && (
                  <span className="font-normal text-muted-foreground"> · {t("toda semana")}</span>
                )}
              </p>
              <p className="truncate text-muted-foreground" title={m.body}>
                {m.body}
              </p>
              {falhou && m.error_message && <p className="text-destructive">{m.error_message}</p>}
              {!falhou && m.cancel_if_replied && m.status === "pending" && (
                <p className="text-muted-foreground">{t("Não sai se o cliente responder antes")}</p>
              )}
            </div>
            {m.status !== "sending" && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-6 shrink-0"
                disabled={cancelar.isPending}
                onClick={() => cancelar.mutate(m.id)}
                aria-label={falhou ? t("Dispensar") : t("Cancelar envio agendado")}
                title={falhou ? t("Dispensar") : t("Cancelar envio agendado")}
              >
                <X size={14} aria-hidden />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
