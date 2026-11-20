"use client";
import { AlertsBell } from "./AlertsBell";
import { AvisoDePropostaEmDestaque } from "./AvisoDePropostaEmDestaque";
import { TenantSwitcher } from "./TenantSwitcher";
import { UserMenu } from "./UserMenu";
import { BarraDePedido } from "@/components/nautilus/BarraDePedido";
import { BotaoCriar } from "@/components/nautilus/BotaoCriar";
import { MarcaNoTrilho } from "@/components/nautilus/MenuNovo";

/**
 * O topo da casca (base E, DESIGN.md 7.2): sem faixa de fundo e sem borda. As
 * peças flutuam sobre a página: a busca em pílula de vidro, o botão "Criar", o
 * sino e o avatar.
 *
 * A altura continua `h-14` (3,5rem): a grade do Inbox, o quadro do funil e os
 * Casos calculam a própria altura descontando esse número.
 *
 * `pointer-events-none` no `<header>` e `-auto` nos blocos: como não há faixa, o
 * vão entre as peças não pode engolir o clique do que rola por baixo.
 *
 * No celular a marca entra à esquerda (o menu lateral não existe ali) e o
 * "Criar" sai do topo: ele é o "+" da barra de baixo. A troca de empresa
 * (`TenantSwitcher`) fica aqui em toda largura, numa instância só: quem tem uma
 * empresa só não a vê.
 */
export function TopBar() {
  return (
    // Lote 5 (revisão no celular): o topo não tem faixa, e no celular a página
    // rola por baixo dele: o texto aparecia entre as pílulas. Um véu do fundo
    // da página, que some para baixo, separa as duas camadas sem desenhar faixa.
    <header className="sticky top-[var(--faixas-de-cima,0px)] pointer-events-none z-20 flex h-14 items-center gap-2 px-4 sm:px-6 md:gap-3 max-md:before:absolute max-md:before:inset-x-0 max-md:before:top-0 max-md:before:-z-10 max-md:before:h-[calc(100%+12px)] max-md:before:bg-linear-to-b max-md:before:from-bg max-md:before:from-70% max-md:before:to-transparent max-md:before:content-['']">
      <div className="pointer-events-auto flex shrink-0 items-center gap-1">
        <div className="md:hidden">
          <MarcaNoTrilho />
        </div>
        <TenantSwitcher />
      </div>
      <div className="pointer-events-auto flex min-w-0 flex-1 justify-center">
        <BarraDePedido />
      </div>
      <div className="pointer-events-auto flex shrink-0 items-center gap-1 md:gap-2">
        <div className="max-md:hidden">
          <BotaoCriar />
        </div>
        <AlertsBell />
        <AvisoDePropostaEmDestaque />
        <UserMenu />
      </div>
    </header>
  );
}
