"use client";

import { useT } from "@/hooks/i18n/useT";
import { ROTULO_DO_MOTIVO_CANONICO } from "@/lib/schemas/leads";
import { cn } from "@/lib/utils";

/**
 * O motivo da perda, no card e no dossiê (Nautilus 6.3).
 *
 * A recuperação de negócio perdido escreve ao cliente citando o momento; quem
 * olha o quadro precisa saber POR QUE aquele negócio se perdeu sem abrir a
 * linha do tempo. O código canônico ("price") ganha o rótulo traduzido; o
 * motivo que o funil cadastrou é dado e sai como foi escrito (mesma régua do
 * `FilterBar`). Sem perda ou sem motivo, não desenha nada.
 */
export function MotivoDaPerda({
  status,
  motivo,
  className,
}: {
  status: string;
  motivo: string | null;
  className?: string;
}) {
  const t = useT();
  if (status !== "lost" || !motivo) return null;
  // A tabela é lida direto (e não por `rotuloDoMotivoDePerda`) para o guarda de
  // i18n enxergar os rótulos que este `t()` pode receber.
  const canonico = Object.hasOwn(ROTULO_DO_MOTIVO_CANONICO, motivo)
    ? (motivo as keyof typeof ROTULO_DO_MOTIVO_CANONICO)
    : null;
  const texto = canonico ? t(ROTULO_DO_MOTIVO_CANONICO[canonico]) : motivo;
  return (
    <span
      data-testid="motivo-da-perda"
      className={cn("min-w-0 truncate text-text-muted", className)}
      title={`${t("Motivo da perda")}: ${texto}`}
    >
      {t("Perdido")}: {texto}
    </span>
  );
}
