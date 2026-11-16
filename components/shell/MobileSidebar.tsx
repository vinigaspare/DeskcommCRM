"use client";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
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
export function GavetaDeNavegacao() {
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
          className="flex h-auto min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0 py-0 text-muted-foreground hover:bg-transparent hover:text-muted-foreground lg:h-auto"
        >
          <DotsThree size={22} weight="bold" aria-hidden />
          <span className="w-full truncate text-center text-[11px] font-normal leading-tight">{t("Mais")}</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        data-vidro="forte"
        className="ds-vidro flex max-h-[85dvh] flex-col gap-0 rounded-t-2xl border-x-0 border-b-0 p-0 [&_a]:min-h-11 [&_h2>button]:min-h-11"
      >
        {/* O título dá o nome ao diálogo: os testes e o leitor de tela o acham por ele. */}
        <SheetTitle className="px-5 pb-1 pt-5 text-xl font-semibold tracking-tight">{t("Navegação principal")}</SheetTitle>
        <MenuNovoNaGaveta onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
