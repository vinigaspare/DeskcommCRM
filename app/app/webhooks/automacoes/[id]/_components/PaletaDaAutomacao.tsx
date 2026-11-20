"use client";

import { Button } from "@/components/ui/button";
import { acoesQueFechamLaco, MENSAGEM_DO_LACO_DE_LEAD } from "@/lib/schemas/webhooks";
import { cn } from "@/lib/utils";
import { useT } from "@/hooks/i18n/useT";
import {
  ACTION_LABELS,
  MENSAGEM_SO_NO_COMENTARIO,
  MENSAGEM_SO_NO_INSTAGRAM,
  travaDaAcaoDoInstagram,
  type ActionType,
} from "@/app/app/webhooks/_components/labels";

import type { PassoDeFluxo } from "@/lib/automation/passos";

import {
  ACOES_DA_PALETA,
  VISUAL_DAS_CONDICOES,
  VISUAL_DA_ACAO,
  VISUAL_DA_ESPERA,
  VISUAL_DO_SE,
  type VisualDaCaixa,
} from "./visual";

export const DND_DA_AUTOMACAO = "application/x-automacao-caixa";
export type ItemDaPaleta = ActionType | "condicoes" | PassoDeFluxo;

interface Props {
  evento: string;
  temCondicoes: boolean;
  onAdd: (tipo: ItemDaPaleta) => void;
  variant?: "desktop" | "mobile";
}

/**
 * A paleta do designer — o mesmo formato da do construtor de follow-up. As
 * ações são as MESMAS do seletor "Adicionar ação" do editor em lista, e com a
 * mesma trava: nos gatilhos de encerramento e responsável, mover o lead e
 * atribuir responsável ficam desabilitados (fechariam laço, #1528).
 */
export function PaletaDaAutomacao({ evento, temCondicoes, onAdd, variant = "desktop" }: Props) {
  const t = useT();
  const mobile = variant === "mobile";
  const item = (
    tipo: ItemDaPaleta,
    visual: VisualDaCaixa,
    titulo: string,
    travado: string | null,
  ) => {
    const Icone = visual.icon;
    return (
      <Button
        key={tipo}
        type="button"
        variant="ghost"
        size="sm"
        className="h-auto min-h-11 justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium lg:h-auto lg:min-h-9"
        draggable={!travado}
        disabled={!!travado}
        title={travado ?? titulo}
        onDragStart={(e) => {
          e.dataTransfer.setData(DND_DA_AUTOMACAO, tipo);
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={() => onAdd(tipo)}
        data-testid={`paleta-${tipo}`}
      >
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
            visual.chipClassName,
          )}
        >
          <Icone size={16} aria-hidden />
        </span>
        <span className="whitespace-normal">{t(visual.paleta)}</span>
      </Button>
    );
  };
  return (
    <aside
      className={cn(
        "flex flex-col gap-0.5 overflow-y-auto p-3",
        // Cartão branco, sem vidro: os itens daqui são arrastados para o canvas.
        mobile ? "h-full w-full" : "hidden w-60 shrink-0 rounded-xl bg-surface shadow-sm lg:flex",
      )}
      data-testid="paleta-da-automacao"
    >
      <h2 className="px-1 pb-1 text-[13px] font-medium text-text-muted">{t("Filtro")}</h2>
      {item(
        "condicoes",
        VISUAL_DAS_CONDICOES,
        t("Condições"),
        temCondicoes ? t("As condições ficam numa caixa só, e ela já está no desenho.") : null,
      )}
      {/* Nautilus: os dois passos que mudam o caminho, e não o cliente. */}
      <h2 className="px-1 pt-3 pb-1 text-[13px] font-medium text-text-muted">{t("Fluxo")}</h2>
      {item("esperar", VISUAL_DA_ESPERA, t("Esperar um tempo antes do próximo passo"), null)}
      {item(
        "se",
        VISUAL_DO_SE,
        t("Seguir por um caminho se as condições valerem, e por outro se não"),
        null,
      )}
      <h2 className="px-1 pt-3 pb-1 text-[13px] font-medium text-text-muted">{t("Ações")}</h2>
      {ACOES_DA_PALETA.map((tipo) => {
        // Nautilus (9915): a ação do Instagram fora do gatilho que a sustenta
        // fica travada, com a frase de por quê, como a trava de laço.
        const travaDoInstagram = travaDaAcaoDoInstagram(evento, tipo);
        const trava =
          acoesQueFechamLaco(evento, [{ type: tipo }]).length > 0
            ? t(MENSAGEM_DO_LACO_DE_LEAD)
            : travaDoInstagram === MENSAGEM_SO_NO_COMENTARIO
              ? t(MENSAGEM_SO_NO_COMENTARIO)
              : travaDoInstagram
                ? t(MENSAGEM_SO_NO_INSTAGRAM)
                : null;
        return item(tipo, VISUAL_DA_ACAO[tipo], t(ACTION_LABELS[tipo]), trava);
      })}
      <p className="px-1 pt-3 text-xs text-text-muted">
        {t(
          "Clique para pôr logo depois da caixa selecionada. Arraste para soltar onde quiser e ligar à mão.",
        )}
      </p>
    </aside>
  );
}
