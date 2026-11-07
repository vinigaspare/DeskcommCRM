"use client";
import { AlertsBell } from "./AlertsBell";
import { AvisoDePropostaEmDestaque } from "./AvisoDePropostaEmDestaque";
import { MobileSidebar } from "./MobileSidebar";
import { TenantSwitcher } from "./TenantSwitcher";
import { UserMenu } from "./UserMenu";
import { BarraDePedido } from "@/components/nautilus/BarraDePedido";
import { BotaoCriar } from "@/components/nautilus/BotaoCriar";

export function TopBar() {
  // Nautilus: o meio do topo é a barra "Peça ou procure" e o botão "Criar"
  // entra antes do sino.
  return (
    <header className="sticky top-[var(--faixas-de-cima,0px)] z-20 flex h-14 items-center justify-between gap-2 border-b bg-background/95 px-3 backdrop-blur md:gap-4 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileSidebar />
        <TenantSwitcher />
      </div>
      <div className="flex shrink-0 justify-end md:min-w-0 md:flex-1 md:shrink md:max-w-xl md:justify-center">
        <BarraDePedido />
      </div>
      <div className="flex shrink-0 items-center gap-0.5 md:gap-2">
        <BotaoCriar />
        <AlertsBell />
        <AvisoDePropostaEmDestaque />
        <UserMenu />
      </div>
    </header>
  );
}
