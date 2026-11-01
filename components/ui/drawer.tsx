"use client";

/**
 * Gaveta (passo 1.4 do pós-virada).
 *
 * A folha que sobe de baixo no celular e entra pela direita no computador.
 * Por baixo é o diálogo do Radix (o mesmo do `Sheet`): prende o foco dentro,
 * Esc fecha, o foco volta a quem abriu e o leitor de tela anuncia o título.
 * Título é obrigatório: diálogo sem nome é diálogo mudo para o leitor.
 */
import * as React from "react";
import * as Primitivo from "@radix-ui/react-dialog";

import { useT } from "@/hooks/i18n/useT";
import { X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const Drawer = Primitivo.Root;
const DrawerTrigger = Primitivo.Trigger;
const DrawerClose = Primitivo.Close;

function DrawerContent({
  titulo,
  descricao,
  rodape,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Primitivo.Content>, "title"> & {
  titulo: React.ReactNode;
  descricao?: React.ReactNode;
  rodape?: React.ReactNode;
}) {
  const t = useT();
  return (
    <Primitivo.Portal>
      <Primitivo.Overlay className="ds-cortina fixed inset-0 z-50 bg-black/60" />
      <Primitivo.Content
        data-lado="bottom"
        {...(descricao ? {} : { "aria-describedby": undefined })}
        className={cn(
          "ds-gaveta fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-border bg-surface shadow-lg",
          "sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-full sm:max-w-md sm:rounded-none sm:rounded-l-2xl sm:border-t-0 sm:border-l",
          className,
        )}
        {...props}
      >
        <div aria-hidden className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-border-strong sm:hidden" />
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-2">
          <div className="min-w-0">
            <Primitivo.Title className="text-base font-semibold text-text">{titulo}</Primitivo.Title>
            {descricao ? (
              <Primitivo.Description className="mt-1 text-sm text-text-muted">{descricao}</Primitivo.Description>
            ) : null}
          </div>
          <Primitivo.Close className="-m-2.5 shrink-0 rounded-sm p-2.5 text-text-muted hover:text-text focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden">
            <X aria-hidden className="size-4" />
            <span className="sr-only">{t("Fechar")}</span>
          </Primitivo.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {rodape ? <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{rodape}</div> : null}
      </Primitivo.Content>
    </Primitivo.Portal>
  );
}

export { Drawer, DrawerClose, DrawerContent, DrawerTrigger };
