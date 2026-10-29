"use client";
/**
 * NAUTILUS: O BOTÃO "MACROS" DO CABEÇALHO DA CONVERSA.
 *
 * Lista as macros da empresa; o clique roda os passos em ordem pela mesma rota
 * de cada clique à mão (`lib/macros/executar.ts`). Sem macro cadastrada, o botão
 * não aparece. Vem de fora (o `InboxLayout` monta) porque lê por React Query, e
 * o cabeçalho montado sozinho nos testes não tem provedor.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/hooks/i18n/useT";
import { useMacros } from "@/hooks/inbox/useMacros";
import { apiClient } from "@/lib/api/client";
import { executarMacro, type ConversaDaMacro } from "@/lib/macros/executar";
import type { Macro, TipoDePasso } from "@/lib/macros/regras";
import { ListChecks } from "@/lib/ui/icons";

export const ROTULO_DO_PASSO: Record<TipoDePasso, string> = {
  mensagem: "Mandar mensagem",
  nota: "Nota interna",
  etiqueta: "Pôr etiqueta",
  etapa: "Mover o negócio de etapa",
  transferir: "Transferir",
  encerrar: "Encerrar a conversa",
};

export function BotaoDeMacros({ conversa }: { conversa: ConversaDaMacro }) {
  const t = useT();
  const qc = useQueryClient();
  const { data: macros } = useMacros();
  const [rodando, setRodando] = useState(false);
  if (!macros || macros.length === 0) return null;

  async function rodar(macro: Macro) {
    setRodando(true);
    try {
      const r = await executarMacro(apiClient, macro, conversa);
      if (r.falha) {
        toast.error(
          `${macro.nome}: ${t("parou em")} "${t(ROTULO_DO_PASSO[r.falha.passo.tipo])}" (${r.feitos}/${r.total}). ${t(r.falha.erro)}`,
        );
      } else {
        toast.success(`${macro.nome}: ${t("feito")} (${r.total}/${r.total})`);
      }
    } finally {
      setRodando(false);
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation", conversa.id] });
      void qc.invalidateQueries({ queryKey: ["messages", conversa.id] });
      void qc.invalidateQueries({ queryKey: ["notes", conversa.id] });
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={rodando} className="flex items-center gap-1">
          <ListChecks size={12} aria-hidden />
          {rodando ? t("Rodando…") : t("Macros")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-72">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {t("Roda os passos em ordem nesta conversa")}
        </DropdownMenuLabel>
        {macros.map((m) => (
          <DropdownMenuItem key={m.id} onClick={() => void rodar(m)} className="flex flex-col items-start gap-0.5">
            <span className="font-medium">{m.nome}</span>
            <span className="text-xs text-muted-foreground">
              {m.passos.map((p) => t(ROTULO_DO_PASSO[p.tipo])).join(" · ")}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
