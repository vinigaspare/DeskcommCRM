"use client";

/**
 * ESTADO DA BASE DE CONHECIMENTO — quantos materiais estão prontos, quantos
 * ainda preparando e quantos falharam. Sem isso, "está rodando?" só tinha
 * resposta no log do contêiner.
 *
 * Lê o que a tela do acervo JÁ tem: a lista de materiais (atualizada pelo
 * realtime de `ai_knowledge_sources`) e o estado da chave
 * (`GET /api/v1/ai/knowledge/chave`). Nenhuma rota nova só para contar.
 */

import { useT } from "@/hooks/i18n/useT";
import type { SourceRow } from "@/hooks/ai/useKnowledgeSources";
import { CheckCircle, CircleNotch, Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface ResumoDaBase {
  total: number;
  prontos: number;
  preparando: number;
  comErro: number;
}

/** Puro: a contagem que o cartão mostra, só dos materiais não arquivados. */
export function resumirBase(materiais: readonly Pick<SourceRow, "status" | "last_index_status">[]): ResumoDaBase {
  const ativos = materiais.filter((m) => m.status !== "archived");
  const contar = (...estados: Array<SourceRow["last_index_status"]>) =>
    ativos.filter((m) => estados.includes(m.last_index_status)).length;
  return {
    total: ativos.length,
    prontos: contar("success"),
    preparando: contar("indexando"),
    comErro: contar("failed", "partial"),
  };
}

export function StatusDaBase({
  materiais,
  podeIndexar,
}: {
  materiais: readonly SourceRow[];
  podeIndexar: boolean;
}) {
  const t = useT();
  const r = resumirBase(materiais);
  if (r.total === 0) return null;

  // Faixa da base E: a cor diz o estado antes da leitura. Verde quando tudo
  // está pronto, azul enquanto prepara, amarelo quando algo falhou.
  const tudoPronto = podeIndexar && r.comErro === 0 && r.preparando === 0 && r.prontos === r.total;
  const tom =
    r.comErro > 0
      ? "bg-warning-bg"
      : r.preparando > 0
        ? "bg-info-bg"
        : tudoPronto
          ? "bg-success-bg"
          : "bg-surface shadow-sm";

  return (
    <div className={cn("space-y-2 rounded-xl px-4 py-3", tom)} data-testid="status-da-base">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          {r.preparando > 0 ? (
            <CircleNotch className="size-5 shrink-0 animate-spin text-info-fg" aria-hidden />
          ) : r.comErro > 0 ? (
            <Warning className="size-5 shrink-0 text-warning-fg" aria-hidden />
          ) : (
            <CheckCircle
              className={cn("size-5 shrink-0", tudoPronto ? "text-success-fg" : "text-muted-foreground")}
              aria-hidden
            />
          )}
          <h3 className="sr-only">{t("Estado da base de conhecimento")}</h3>
          <p className="text-sm font-medium text-foreground" data-testid="status-da-base-resumo">
            {r.total} {t("materiais")} ·{" "}
            <span className="text-success-fg">
              {r.prontos} {t("prontos")}
            </span>
            {r.preparando > 0 ? (
              <>
                {" · "}
                <span className="text-foreground">
                  {r.preparando} {t("preparando")}
                </span>
              </>
            ) : null}
            {r.comErro > 0 ? (
              <>
                {" · "}
                <span className="text-warning-fg">
                  {r.comErro} {t("com erro")}
                </span>
              </>
            ) : null}
          </p>
        </div>
        {r.preparando > 0 ? (
          <span className="text-xs text-info-fg">{t("preparando o material…")}</span>
        ) : tudoPronto ? (
          <span className="text-xs font-medium text-success-fg">{t("tudo pronto")}</span>
        ) : null}
      </div>

      {r.comErro > 0 ? (
        <p className="text-xs text-warning-fg">
          {t(
            "Alguns materiais falharam ao preparar. O motivo está no cartão de cada um; depois de corrigir, clique em “Preparar tudo de novo”.",
          )}
        </p>
      ) : null}
    </div>
  );
}
