"use client";

/**
 * NAUTILUS: o botão "Criar" do topo (interface nova). Leva à tela onde cada
 * coisa nasce. Só aparece o que o papel alcança: o item some quando o destino
 * dele não está no menu de quem está logado (mesma régua do menu novo).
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

export function BotaoCriar() {
  const t = useT();
  const menu = useMenuNovo();
  const alcancaveis = new Set(menu.flatMap((g) => g.itens.map((d) => d.href)));
  const itens = ITENS.filter((i) => alcancaveis.has(i.precisa));
  if (itens.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="gap-1.5" aria-label={t("Criar")}>
          <Plus size={16} aria-hidden />
          <span className="max-md:sr-only">{t("Criar")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {itens.map((i) => (
          <DropdownMenuItem key={i.href} asChild className="min-h-11">
            <Link href={i.href}>{t(i.rotulo)}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
