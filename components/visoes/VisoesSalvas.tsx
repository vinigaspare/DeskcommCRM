"use client";
/**
 * NAUTILUS: O SELETOR "VISÕES" — salvar a combinação de filtros com nome e voltar
 * a ela num clique. Serve à Inbox e ao funil; quem diz o que salvar e como
 * aplicar é a tela (`filtrosAtuais` e `aoAplicar`), que valida o que volta.
 */
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/hooks/i18n/useT";
import { useVisoesSalvas } from "@/hooks/visoes/useVisoesSalvas";
import { Funnel, X } from "@/lib/ui/icons";
import type { TelaComVisao } from "@/lib/visoes-salvas/regras";

interface Props {
  tela: TelaComVisao;
  filtrosAtuais: () => Record<string, unknown>;
  aoAplicar: (filtros: Record<string, unknown>) => void;
  /**
   * Só o ícone do funil, sem o rótulo: a caixa de entrada põe o gatilho ao lado
   * da busca, numa coluna de 272px onde o rótulo empurrava o seletor para uma
   * linha própria. O nome acessível continua sendo "Visões".
   */
  compacto?: boolean;
}

export function VisoesSalvas({ tela, filtrosAtuais, aoAplicar, compacto = false }: Props) {
  const t = useT();
  const { lista, salvar, apagar } = useVisoesSalvas(tela);
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const visoes = lista.data ?? [];

  function gravar() {
    const limpo = nome.trim();
    if (!limpo) return;
    salvar.mutate(
      { nome: limpo, filtros: filtrosAtuais() },
      {
        onSuccess: () => {
          toast.success(`${t("Visão salva")}: ${limpo}`);
          setNome("");
        },
      },
    );
  }

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      {compacto ? (
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="relative shrink-0"
            aria-label={visoes.length > 0 ? `${t("Visões")} (${visoes.length})` : t("Visões")}
            title={t("Visões")}
          >
            <Funnel aria-hidden />
          </Button>
        </PopoverTrigger>
      ) : (
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="flex h-11 shrink-0 items-center gap-1.5 border-transparent px-3.5 text-sm shadow-xs lg:h-9"
          >
            <Funnel aria-hidden />
            {t("Visões")}
            {visoes.length > 0 ? (
              <span className="text-muted-foreground">({visoes.length})</span>
            ) : null}
          </Button>
        </PopoverTrigger>
      )}
      <PopoverContent align="end" className="w-72 space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium">{t("Visões salvas")}</p>
          {visoes.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t(
                "Nenhuma ainda. Monte os filtros e salve com um nome para voltar a eles num clique.",
              )}
            </p>
          ) : (
            <ul className="max-h-60 space-y-0.5 overflow-y-auto" aria-label={t("Visões salvas")}>
              {visoes.map((v) => (
                <li key={v.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left text-sm hover:bg-muted"
                    onClick={() => {
                      aoAplicar(v.filtros ?? {});
                      setAberto(false);
                    }}
                  >
                    {v.nome}
                  </button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-6 shrink-0"
                    disabled={apagar.isPending}
                    aria-label={`${t("Apagar visão")} ${v.nome}`}
                    onClick={() => apagar.mutate(v.id)}
                  >
                    <X size={12} aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form
          className="flex items-center gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            gravar();
          }}
        >
          <Input
            aria-label={t("Nome da visão")}
            placeholder={t("Salvar os filtros atuais como…")}
            maxLength={60}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={!nome.trim() || salvar.isPending}>
            {t("Salvar")}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
