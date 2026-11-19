"use client";

/**
 * O painel "Campos do cartão" do desenho aprovado do funil (base E, lote 5):
 * uma chave por campo, e o cartão do quadro inteiro muda na hora. A escolha é
 * de quem olha e mora no navegador, por funil (`lib/kanban/campos-do-cartao.ts`).
 */
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/hooks/i18n/useT";
import { useCamposDoCartao } from "@/hooks/kanban/useCamposDoCartao";
import { CAMPOS_DO_CARTAO, ROTULO_DO_CAMPO, quantasMudaram } from "@/lib/kanban/campos-do-cartao";
import { Stack } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export function CamposDoCartao({
  pipelineId,
  className,
}: {
  pipelineId: string;
  className?: string;
}) {
  const t = useT();
  const prefixo = useId();
  const { escolha, alternar, restaurar } = useCamposDoCartao(pipelineId);
  const mudadas = quantasMudaram(escolha);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="abrir-campos-do-cartao"
          aria-label={mudadas > 0 ? `${t("Campos do cartão")} (${mudadas})` : t("Campos do cartão")}
          className={cn(
            "h-11 shrink-0 gap-1.5 border-transparent px-3.5 text-sm shadow-xs max-sm:w-11 max-sm:px-0 lg:h-9",
            className,
          )}
        >
          <Stack aria-hidden />
          <span className="max-lg:sr-only">{t("Campos do cartão")}</span>
          {mudadas > 0 ? (
            <span className="text-accent-700 tabular-nums max-lg:sr-only">{mudadas}</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(18rem,calc(100vw-2rem))] p-0"
        aria-label={t("Campos do cartão")}
      >
        <div className="px-4 pt-3.5 pb-2">
          <p className="text-[15px] leading-tight font-semibold text-text lg:text-sm">
            {t("Campos do cartão")}
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-text-muted">
            {t("Escolha o que aparece em cada negócio. Vale só para você, neste funil.")}
          </p>
        </div>
        <ul className="divide-y divide-border px-4">
          {CAMPOS_DO_CARTAO.map((campo) => {
            const id = `${prefixo}-${campo}`;
            return (
              <li key={campo} className="flex min-h-11 items-center justify-between gap-3">
                <label htmlFor={id} className="flex-1 cursor-pointer py-2 text-[15px] text-text lg:text-sm">
                  {t(ROTULO_DO_CAMPO[campo])}
                </label>
                <Switch
                  id={id}
                  checked={escolha[campo]}
                  onCheckedChange={(v) => alternar(campo, v)}
                  data-testid={`campo-do-cartao-${campo}`}
                />
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end border-t border-border px-2 py-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={mudadas === 0}
            onClick={restaurar}
          >
            {t("Voltar ao padrão")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
