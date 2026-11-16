"use client";

/**
 * FOLHA E GAVETA (base E, DESIGN.md 9 e regra 10).
 *
 * A folha que sobe de baixo no celular e a gaveta que entra pela direita no
 * computador. Por baixo é o diálogo do Radix (o mesmo do `Sheet`): prende o
 * foco dentro, Esc fecha, o foco volta a quem abriu e o leitor de tela anuncia
 * o título. Título é obrigatório: diálogo sem nome é diálogo mudo para o leitor.
 *
 * ─── A folha acompanha o dedo ──────────────────────────────────────────────
 *
 * No celular, arrastar a alça ou o cabeçalho para baixo leva a folha junto, na
 * hora, e ela pode ser largada no meio: passou de um terço da altura, ou veio
 * com velocidade, fecha de onde está; senão volta para o lugar. Só a alça e o
 * cabeçalho arrastam, de propósito: o corpo da folha rola, e arrasto no corpo
 * brigaria com a rolagem. É o que dispensou uma biblioteca (vaul) nesta etapa.
 *
 * ─── Painel paralelo ───────────────────────────────────────────────────────
 *
 * `paralela` tira a cortina no computador: a gaveta abre ao lado e a pessoa
 * continua na tela de trás. Use com `<Drawer modal={false}>`. No celular a
 * folha sempre escurece o fundo, porque cobre a tela.
 */
import * as React from "react";
import * as Primitivo from "@radix-ui/react-dialog";

import { useT } from "@/hooks/i18n/useT";
import { X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const Drawer = Primitivo.Root;
const DrawerTrigger = Primitivo.Trigger;
const DrawerClose = Primitivo.Close;

/** Fração da altura que, arrastada, fecha a folha ao soltar. */
const FRACAO_QUE_FECHA = 1 / 3;
/** Velocidade para baixo (px por ms) que fecha a folha mesmo com arrasto curto. */
const VELOCIDADE_QUE_FECHA = 0.5;

/**
 * O arrasto da folha. Devolve a referência do elemento que se move (`folha`) e
 * os manipuladores para a área que arrasta (alça e cabeçalho). `fechar` é
 * chamado quando o gesto decide fechar.
 */
function useArrastarParaFechar(fechar: () => void) {
  const folha = React.useRef<HTMLDivElement | null>(null);
  const gesto = React.useRef<{ y0: number; y: number; t: number; v: number } | null>(null);
  // Só no celular: a partir de `sm` a peça é gaveta lateral e não desce.
  const ehFolha = () => typeof window !== "undefined" && !window.matchMedia("(min-width: 40rem)").matches;

  const onPointerDown = (e: React.PointerEvent) => {
    if (!ehFolha() || (e.pointerType === "mouse" && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    gesto.current = { y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    // Enquanto o dedo manda, nada de transição: a folha tem de colar no dedo.
    if (folha.current) folha.current.style.transition = "none";
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesto.current;
    if (!g || !folha.current) return;
    const dt = e.timeStamp - g.t;
    if (dt > 0) g.v = (e.clientY - g.y) / dt;
    g.y = e.clientY;
    g.t = e.timeStamp;
    folha.current.style.translate = `0 ${Math.max(0, g.y - g.y0)}px`;
  };
  const soltar = () => {
    const g = gesto.current;
    const el = folha.current;
    gesto.current = null;
    if (!g || !el) return;
    const desceu = Math.max(0, g.y - g.y0);
    el.style.transition = "";
    if (desceu > el.offsetHeight * FRACAO_QUE_FECHA || g.v > VELOCIDADE_QUE_FECHA) {
      // A animação de saída parte de onde o dedo largou (`ds-gaveta-sai`).
      el.style.setProperty("--ds-gaveta-desde", `0 ${desceu}px`);
      el.style.translate = "";
      fechar();
      return;
    }
    // Volta para o lugar, curta e sem quique.
    el.style.transition = "translate var(--duration-base) var(--ease-out)";
    el.style.translate = "0 0";
  };
  return { folha, arrasto: { onPointerDown, onPointerMove, onPointerUp: soltar, onPointerCancel: soltar } };
}

function DrawerContent({
  titulo,
  descricao,
  rodape,
  paralela = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Primitivo.Content>, "title"> & {
  titulo: React.ReactNode;
  descricao?: React.ReactNode;
  rodape?: React.ReactNode;
  paralela?: boolean;
}) {
  const t = useT();
  const botaoFechar = React.useRef<HTMLButtonElement | null>(null);
  const { folha, arrasto } = useArrastarParaFechar(() => botaoFechar.current?.click());
  return (
    <Primitivo.Portal>
      {paralela ? (
        // Com `modal={false}` o Radix não desenha a cortina dele. No celular a
        // folha cobre a tela, então a cortina é nossa: escurece e fecha no toque.
        // No computador a gaveta paralela fica sem cortina nenhuma.
        <div
          aria-hidden
          data-state="open"
          onClick={() => botaoFechar.current?.click()}
          className="ds-cortina fixed inset-0 z-50 bg-overlay sm:hidden"
        />
      ) : (
        <Primitivo.Overlay className="ds-cortina fixed inset-0 z-50 bg-overlay" />
      )}
      <Primitivo.Content
        ref={folha}
        data-lado="bottom"
        {...(descricao ? {} : { "aria-describedby": undefined })}
        className={cn(
          "ds-gaveta fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl bg-surface shadow-lg",
          "sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-full sm:max-w-md sm:rounded-none sm:rounded-l-2xl",
          className,
        )}
        {...props}
      >
        {/* A área que arrasta: a alça e o cabeçalho. `touch-none` para o
            navegador não rolar a página enquanto o dedo leva a folha. */}
        <div {...arrasto} className="shrink-0 touch-none sm:touch-auto">
          <div aria-hidden className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-neutral-300 sm:hidden" />
          <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-2">
            <div className="min-w-0">
              <Primitivo.Title className="text-xl font-semibold tracking-[-0.01em] text-text">{titulo}</Primitivo.Title>
              {descricao ? (
                <Primitivo.Description className="mt-1 text-[13px] text-text-muted">{descricao}</Primitivo.Description>
              ) : null}
            </div>
            <Primitivo.Close
              ref={botaoFechar}
              className="-m-2.5 shrink-0 rounded-full p-2.5 text-text-muted transition-colors duration-fast hover:bg-surface-elevated hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <X aria-hidden className="size-4" />
              <span className="sr-only">{t("Fechar")}</span>
            </Primitivo.Close>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {rodape ? <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{rodape}</div> : null}
      </Primitivo.Content>
    </Primitivo.Portal>
  );
}

export { Drawer, DrawerClose, DrawerContent, DrawerTrigger };
