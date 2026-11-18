import type { Metadata } from "next";

/**
 * NAUTILUS: a vitrine do design da interface, na base E (DESIGN.md).
 *
 * Mostra os tokens, a fonte, os ícones e os componentes da fundação, no tema
 * claro. Pública e fora dos buscadores, como era a vitrine antiga do Deskcomm que ela substitui.
 */
export const metadata: Metadata = {
  title: "Vitrine do design",
  robots: { index: false, follow: false },
};

export default function LayoutDaVitrine({ children }: { children: React.ReactNode }) {
  return children;
}
