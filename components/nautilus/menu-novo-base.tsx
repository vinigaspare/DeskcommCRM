"use client";

/**
 * NAUTILUS: a parte do menu novo que a folha do "Mais" do celular também usa (sem
 * depender de `MobileSidebar`, para não fechar um ciclo de importação).
 * Ver `MenuNovo.tsx`.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, type ComponentType } from "react";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import {
  abaDaPagina,
  grupoDaPagina,
  montarMenuNovo,
  type GrupoNovo,
  type IdDoGrupoNovo,
} from "@/lib/nautilus/menu-novo";
import { destinosDaInterface } from "@/lib/navigation/interface";
import { NAV_DESTINATIONS } from "@/lib/navigation/registry";
import {
  CalendarBlank,
  ChartBar,
  ChatsCircle,
  Gear,
  House,
  Megaphone,
  Sparkle,
  UsersThree,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

type Icone = ComponentType<{
  size?: number;
  weight?: "regular" | "fill";
  "aria-hidden"?: boolean;
  className?: string;
}>;

export const ICONE_DO_GRUPO: Record<IdDoGrupoNovo, Icone> = {
  inicio: House,
  conversas: ChatsCircle,
  clientes: UsersThree,
  divulgar: Megaphone,
  ia: Sparkle,
  agenda: CalendarBlank,
  resultados: ChartBar,
  ajustes: Gear,
};

export function useMenuNovo(): GrupoNovo[] {
  const { user, activeOrg } = useAuth();
  const plataforma = user.is_platform_admin && !user.support;
  const papel = activeOrg?.role ?? null;
  const interfaceSettings = activeOrg?.interface_settings;
  const modulos = activeOrg?.modulos_ligados;
  const capacidades = activeOrg?.capacidades_ligadas;
  return useMemo(() => {
    const permitidos = new Set(
      destinosDaInterface(
        interfaceSettings,
        plataforma,
        papel,
        modulos ?? [],
        capacidades ?? [],
      ).map((d) => d.href),
    );
    return montarMenuNovo(NAV_DESTINATIONS.filter((d) => permitidos.has(d.href)));
  }, [plataforma, papel, interfaceSettings, modulos, capacidades]);
}

/** O menu inteiro na gaveta do celular, agrupado do jeito novo. */
export function MenuNovoNaGaveta({ onNavigate }: { onNavigate: () => void }) {
  const t = useT();
  const pathname = usePathname();
  const menu = useMenuNovo();
  const aqui = grupoDaPagina(pathname, menu);
  const aba = abaDaPagina(pathname, aqui);
  return (
    <nav aria-label={t("Menu principal")} className="min-h-0 flex-1 overflow-y-auto px-3 pt-2 pb-4">
      {menu.map((g) => {
        const Icone = ICONE_DO_GRUPO[g.id];
        return (
          <section key={g.id} className="mb-3">
            {/* Rótulo em caixa normal (DESIGN.md, regra 11). */}
            <h2 className="mb-1 flex items-center gap-2 px-3 text-[13px] font-semibold text-muted-foreground">
              <Icone size={16} aria-hidden />
              {t(g.label)}
            </h2>
            <ul>
              {g.itens.map((d) => (
                <li key={d.href}>
                  <Link
                    href={d.href}
                    onClick={onNavigate}
                    aria-current={aba === d.href ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center rounded-md px-3 text-[15px] lg:text-sm",
                      "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
                      aba === d.href
                        ? "bg-accent-soft font-semibold text-accent-700"
                        : "text-foreground hover:bg-surface-elevated",
                    )}
                  >
                    {t(d.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </nav>
  );
}
