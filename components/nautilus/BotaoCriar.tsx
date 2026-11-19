"use client";

/**
 * NAUTILUS: o botão "Criar" do topo (interface nova). Leva à tela onde cada
 * coisa nasce. Só aparece o que o papel alcança: o item some quando o destino
 * dele não está no menu de quem está logado (mesma régua do menu novo).
 *
 * Base E: no computador é a pílula "+ Criar" do topo. No celular é o "+"
 * redondo no meio da barra de baixo (`flutuante`), mais alto que a barra, e
 * abre a mesma lista.
 */
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/hooks/i18n/useT";
import { Plus } from "@/lib/ui/icons";

import { useMenuNovo } from "./menu-novo-base";

const ITENS: { rotulo: string; href: string; precisa: string }[] = [
  { rotulo: "Conversa", href: "/app/inbox", precisa: "/app/inbox" },
  { rotulo: "Contato", href: "/app/contacts", precisa: "/app/contacts" },
  { rotulo: "Negócio", href: "/app/kanban", precisa: "/app/kanban" },
  { rotulo: "Tarefa", href: "/app/tasks", precisa: "/app/tasks" },
  { rotulo: "Agendamento", href: "/app/agenda", precisa: "/app/agenda" },
  { rotulo: "Proposta", href: "/app/proposals/novo", precisa: "/app/proposals" },
  { rotulo: "Campanha", href: "/app/campaigns/new", precisa: "/app/campaigns" },
];

export function BotaoCriar({ flutuante = false }: { flutuante?: boolean }) {
  const t = useT();
  const menu = useMenuNovo();
  const alcancaveis = new Set(menu.flatMap((g) => g.itens.map((d) => d.href)));
  const itens = ITENS.filter((i) => alcancaveis.has(i.precisa));
  if (itens.length === 0) return null;
  return (
    <DropdownMenu>
      {/* O botão fica literal dentro de cada gatilho, e não numa variável: é
          por ali que `tests/unit/controle-decorativo.test.ts` vê quem lhe dá o
          comportamento. O flutuante mede 44px, o toque mínimo, perto dos ~42px
          do desenho aprovado (eram 56px, um terço maior: revisão visual de
          18/11/2026, lote 3), e passa uns 6px acima da pílula da barra, a parte
          que a caixa da barra reserva com `pt-2` (`BarraInferiorNova`).
          Os dois levam o brilho azul da casca (`ds-pilula-ativa`, lote 4):
          no desenho eles brilham como a pílula ativa do menu. */}
      {flutuante ? (
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            className="ds-pilula-ativa -mt-6 h-11 w-11 rounded-full lg:h-11 lg:w-11 [&_svg]:size-5"
            aria-label={t("Criar")}
          >
            <Plus weight="bold" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger asChild>
          <Button className="ds-pilula-ativa gap-1.5 px-4" aria-label={t("Criar")}>
            <Plus size={16} weight="bold" aria-hidden />
            <span>{t("Criar")}</span>
          </Button>
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={flutuante ? "center" : "end"} side={flutuante ? "top" : "bottom"} sideOffset={flutuante ? 12 : 6} className="w-48">
        {itens.map((i) => (
          <DropdownMenuItem key={i.href} asChild className="min-h-11">
            <Link href={i.href}>{t(i.rotulo)}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
