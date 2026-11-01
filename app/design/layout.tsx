import type { Metadata } from "next";

import { MarcadorDaInterfaceNova } from "@/components/nautilus/MarcadorDaInterfaceNova";
import { ProvedorDaInterfaceNova } from "@/lib/nautilus/contexto-da-interface-nova";

/**
 * NAUTILUS: a vitrine do design da interface nova (passo 1.4 do pós-virada).
 *
 * Mostra os tokens, a fonte, os ícones e os componentes base, no tema claro e
 * no escuro. Sempre na interface nova (o marcador vai fixo), pública e fora dos
 * buscadores, como era a vitrine antiga do Deskcomm que ela substitui.
 */
export const metadata: Metadata = {
  title: "Vitrine do design",
  robots: { index: false, follow: false },
};

export default function LayoutDaVitrine({ children }: { children: React.ReactNode }) {
  return (
    <ProvedorDaInterfaceNova ligada>
      <MarcadorDaInterfaceNova />
      {children}
    </ProvedorDaInterfaceNova>
  );
}
