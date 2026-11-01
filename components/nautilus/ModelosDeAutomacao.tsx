"use client";

/**
 * NAUTILUS: a galeria "Nova automação" da interface nova (Etapa 8).
 *
 * Cada modelo abre o desenho já montado (`/app/webhooks/automacoes/nova?modelo=`);
 * "Em branco" abre o desenho vazio, e quem prefere a lista antiga ainda chega
 * nela pelo link do rodapé. Nada é gravado aqui: o modelo vira automação só
 * quando a pessoa salva no desenho, e nasce pausada.
 */
import Link from "next/link";

import { TRIGGER_LABELS, type TriggerEvent } from "@/app/app/webhooks/_components/labels";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/hooks/i18n/useT";
import { MODELOS_DE_AUTOMACAO } from "@/lib/nautilus/modelos-de-automacao";
import { ArrowRight, Plus } from "@/lib/ui/icons";

const CARTAO =
  "group flex min-h-11 flex-col gap-1 rounded-lg border border-border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

export function ModelosDeAutomacao({
  open,
  onOpenChange,
  onMontarEmLista,
}: {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  onMontarEmLista: () => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Nova automação")}</DialogTitle>
          <DialogDescription>
            {t("Comece de um modelo pronto. O desenho abre montado, você ajusta o que quiser e liga quando estiver pronta.")}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3 sm:grid-cols-2" data-modelos-de-automacao="">
          {MODELOS_DE_AUTOMACAO.map((m) => (
            <li key={m.id}>
              <Link href={`/app/webhooks/automacoes/nova?modelo=${m.id}`} className={CARTAO} data-modelo={m.id}>
                <span className="text-xs text-muted-foreground">
                  {t(TRIGGER_LABELS[m.regra.trigger_event as TriggerEvent] ?? m.regra.trigger_event)}
                </span>
                <span className="flex items-center gap-2 text-sm font-semibold">
                  {t(m.nome)}
                  <ArrowRight
                    size={14}
                    className="text-muted-foreground transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </span>
                <span className="text-sm text-muted-foreground">{t(m.descricao)}</span>
                {m.falta && <span className="mt-1 text-xs text-muted-foreground">{t(m.falta)}</span>}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/app/webhooks/automacoes/nova" className={CARTAO} data-modelo="em-branco">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Plus size={16} aria-hidden />
                {t("Em branco")}
              </span>
              <span className="text-sm text-muted-foreground">
                {t("Escolha o gatilho e monte as caixas do zero.")}
              </span>
            </Link>
          </li>
        </ul>
        <button
          type="button"
          onClick={onMontarEmLista}
          className="min-h-11 self-start text-sm font-medium text-primary hover:underline"
        >
          {t("Prefiro montar em lista")}
        </button>
      </DialogContent>
    </Dialog>
  );
}
