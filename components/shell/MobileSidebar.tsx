"use client";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useT } from "@/hooks/i18n/useT";
import { DotsThree } from "@/lib/ui/icons";
import { MenuNovoNaGaveta } from "@/components/nautilus/menu-novo-base";

/**
 * O menu inteiro no celular, aberto pelo "Mais" da barra de baixo.
 *
 * Base E (DESIGN.md 7.3): é uma FOLHA, que sobe de baixo, com os cantos de cima
 * arredondados e o material de vidro forte. Até a Etapa 1 da base E era uma
 * gaveta lateral, com dois jeitos de abrir: o hambúrguer do topo e o "Mais". O
 * hambúrguer saiu com o desenho novo do topo, e o "Mais" ficou como a porta
 * única para o inventário completo (todas as áreas, todas as telas).
 *
 * ─── Por que o botão é literal aqui dentro, e não vem por prop ──────────────
 *
 * O gate `tests/unit/controle-decorativo.test.ts` acusa botão sem `onClick` — o
 * botão mudo, que parece ativo e não faz nada; foi assim que o "Ver na agenda"
 * atravessou a v1.8.0. Uma das exclusões legítimas dele é "o botão está
 * imediatamente dentro de um gatilho `asChild`", porque nesse caso quem dá o
 * comportamento é o pai. Ele mede isso olhando as DUAS LINHAS anteriores ao
 * botão; com o botão vindo por prop a exclusão não casa.
 *
 * (Ele varre o texto cru, comentário inclusive — é por isso que esta prosa fala
 * "botão" em vez de escrever a tag.)
 */
export function GavetaDeNavegacao({ ativo = false }: { ativo?: boolean } = {}) {
  const t = useT();
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          // Como aba: ocupa a vaga inteira na pílula do rodapé, ícone em cima e
          // rótulo embaixo, igual às outras quatro. O nome acessível é o rótulo
          // visível "Mais".
          // `aria-current` e as cores de ativo quando a tela aberta é de um grupo
          // que não tem vaga na barra (Divulgar, IA, Resultados, Ajustes): sem
          // isto nenhum item da barra acendia nessas telas. `[&_svg]:size-[22px]`
          // devolve ao ícone o tamanho dos outros quatro (o botão força 16px), e
          // era isso que desalinhava o rótulo "Mais".
          aria-current={ativo ? "page" : undefined}
          className={cn(
            "flex h-auto min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0 py-0 hover:bg-transparent lg:h-auto [&_svg]:size-[22px]",
            ativo ? "bg-accent-soft font-semibold text-accent-700 hover:bg-accent-soft" : "text-muted-foreground hover:text-muted-foreground",
          )}
        >
          <DotsThree size={22} weight="bold" aria-hidden className={ativo ? "text-accent-500" : undefined} />
          <span className={cn("w-full truncate text-center text-[11px] leading-tight", ativo ? "font-semibold" : "font-normal")}>{t("Mais")}</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        data-vidro="forte"
        className="ds-vidro flex max-h-[85dvh] flex-col gap-0 rounded-t-2xl border-x-0 border-b-0 p-0 [&_a]:min-h-11 [&_h2>button]:min-h-11"
      >
        {/* O título dá o nome ao diálogo: os testes e o leitor de tela o acham por ele. */}
        <SheetTitle className="ds-titulo-de-cartao px-5 pb-1 pt-5">{t("Navegação principal")}</SheetTitle>
        <MenuNovoNaGaveta onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
