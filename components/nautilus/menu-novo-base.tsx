"use client";

/**
 * NAUTILUS: a parte do menu novo que a gaveta do celular também usa (sem
 * depender de `MobileSidebar`, para não fechar um ciclo de importação).
 * Ver `MenuNovo.tsx`.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useMemo, type ComponentType } from "react";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { abaDaPagina, grupoDaPagina, montarMenuNovo, type GrupoNovo, type IdDoGrupoNovo } from "@/lib/nautilus/menu-novo";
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

const InterfaceNovaCtx = createContext(false);

export function ProvedorDaInterfaceNova({ ligada, children }: { ligada: boolean; children: React.ReactNode }) {
  return <InterfaceNovaCtx.Provider value={ligada}>{children}</InterfaceNovaCtx.Provider>;
}

export function useInterfaceNova(): boolean {
  return useContext(InterfaceNovaCtx);
}

type Icone = ComponentType<{ size?: number; weight?: "regular"; "aria-hidden"?: boolean; className?: string }>;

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
      destinosDaInterface(interfaceSettings, plataforma, papel, modulos ?? [], capacidades ?? []).map((d) => d.href),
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
    <nav aria-label={t("Menu principal")} className="flex-1 overflow-y-auto px-3 py-4">
      {menu.map((g) => {
        const Icone = ICONE_DO_GRUPO[g.id];
        return (
          <section key={g.id} className="mb-4">
            <h2 className="mb-1 flex items-center gap-2 px-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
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
                      "flex min-h-11 items-center rounded-lg px-3 text-sm",
                      aba === d.href ? "bg-accent-soft font-bold text-accent" : "text-foreground hover:bg-surface-elevated",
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
