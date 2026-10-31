"use client";
import { AlertsBell } from "./AlertsBell";
import { AvisoDePropostaEmDestaque } from "./AvisoDePropostaEmDestaque";
import { MobileSidebar } from "./MobileSidebar";
import { TenantSwitcher } from "./TenantSwitcher";
import { UserMenu } from "./UserMenu";
import { SearchTrigger } from "./SearchTrigger";
import { BarraDePedido } from "@/components/nautilus/BarraDePedido";
import { BotaoCriar } from "@/components/nautilus/BotaoCriar";
import { useInterfaceNova } from "@/components/nautilus/menu-novo-base";

export function TopBar() {
  // Nautilus: com a interface nova, o meio do topo é a barra "Peça ou procure"
  // e o botão "Criar" entra antes do sino.
  const interfaceNova = useInterfaceNova();
  return (
    <header className="sticky top-[var(--faixas-de-cima,0px)] z-20 flex h-14 items-center justify-between gap-2 border-b bg-background/95 px-3 backdrop-blur md:gap-4 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <MobileSidebar />
        <TenantSwitcher />
      </div>
      <div className={interfaceNova ? "flex min-w-0 flex-1 justify-end md:max-w-xl md:justify-center" : "flex min-w-0 flex-1 justify-center md:max-w-md"}>
        {interfaceNova ? <BarraDePedido /> : <SearchTrigger />}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {interfaceNova && <BotaoCriar />}
        <AlertsBell />
        <AvisoDePropostaEmDestaque />
        <UserMenu />
      </div>
    </header>
  );
}
