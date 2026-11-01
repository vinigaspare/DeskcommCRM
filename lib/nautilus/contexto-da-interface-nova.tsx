"use client";

/**
 * NAUTILUS: o contexto que diz se a tela está na interface nova.
 *
 * Mora em `lib` (e não em `components`) porque quem o lê também é o `useT`, de
 * `lib/i18n`: com a chave ligada, ele troca as frases pelo vocabulário novo
 * (`lib/nautilus/vocabulario.ts`). `components/nautilus/menu-novo-base.tsx`
 * reexporta o provedor e o hook com os nomes de sempre.
 */
import { createContext, useContext } from "react";

export const InterfaceNovaCtx = createContext(false);

export function ProvedorDaInterfaceNova({ ligada, children }: { ligada: boolean; children: React.ReactNode }) {
  return <InterfaceNovaCtx.Provider value={ligada}>{children}</InterfaceNovaCtx.Provider>;
}

export function useInterfaceNova(): boolean {
  return useContext(InterfaceNovaCtx);
}
