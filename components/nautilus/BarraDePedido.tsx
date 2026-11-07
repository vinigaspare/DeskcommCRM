"use client";

/**
 * NAUTILUS: a barra "Peça ou procure" do topo (interface nova).
 *
 * Duas coisas num lugar só: a pergunta em português vai para a IA da empresa
 * (`POST /api/v1/assistente/pergunta`) e a lupa abre a busca de
 * telas, contatos e conversas que já existia (⌘K). No celular a barra vira um
 * botão que abre o campo por cima da página.
 *
 * Quando o pedido é uma das quatro ações do Bloco 3 (mover negócio, criar
 * tarefa, marcar na agenda, etiquetar conversa), a resposta traz a proposta e a
 * barra mostra o cartão `PropostaDaIa`: nada muda sem o "Confirmar".
 */
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useHotkeys } from "react-hotkeys-hook";

import { CommandPalette } from "@/components/shell/CommandPalette";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { Proposta } from "@/lib/nautilus/pedido-de-acao";
import { MagnifyingGlass, Sparkle, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { PropostaDaIa } from "./PropostaDaIa";

function mensagemDoErro(err: unknown, t: (s: string) => string): string {
  const msg = (err as { message?: string } | null)?.message;
  return msg && msg.length < 200 ? msg : t("Não consegui falar com a IA agora. Tente de novo em instantes.");
}

export function BarraDePedido() {
  const t = useT();
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [painelAberto, setPainelAberto] = useState(false);
  const [pergunta, setPergunta] = useState("");
  useHotkeys("mod+k", () => setBuscaAberta(true), { preventDefault: true, enableOnFormTags: true });

  const perguntar = useMutation({
    mutationFn: async (texto: string) =>
      (
        await apiClient.post<{ data: { resposta: string; proposta?: Proposta | null } }>("/api/v1/assistente/pergunta", {
          pergunta: texto,
        })
      ).data,
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const texto = pergunta.trim();
    if (texto.length < 2 || perguntar.isPending) return;
    setPainelAberto(true);
    perguntar.mutate(texto);
  };

  const fechar = () => {
    setPainelAberto(false);
    perguntar.reset();
  };

  const campo = (id: string) => (
    <form onSubmit={enviar} className="flex w-full items-center gap-1 rounded-lg border border-border bg-surface-elevated pl-3 pr-1 focus-within:ring-2 focus-within:ring-ring">
      <Sparkle size={16} aria-hidden className="shrink-0 text-[var(--color-ia,var(--color-accent))]" />
      <label htmlFor={id} className="sr-only">
        {t("Peça ou procure")}
      </label>
      <input
        id={id}
        value={pergunta}
        onChange={(e) => setPergunta(e.target.value)}
        onFocus={() => perguntar.data && setPainelAberto(true)}
        placeholder={t("Peça à IA: quem está esperando resposta?")}
        maxLength={500}
        autoComplete="off"
        className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0 gap-1 text-muted-foreground"
        onClick={() => setBuscaAberta(true)}
        // O atalho visível entra no nome acessível: quem navega por voz diz o que vê.
        aria-label={`${t("Procurar telas, contatos e conversas")} ⌘K`}
        title={t("Procurar telas, contatos e conversas")}
      >
        <MagnifyingGlass size={14} aria-hidden />
        <kbd className="hidden rounded-md border bg-muted px-1.5 py-0.5 text-[10px] lg:inline">⌘K</kbd>
      </Button>
    </form>
  );

  const resposta = painelAberto && (perguntar.isPending || perguntar.isSuccess || perguntar.isError) && (
    <div
      role="status"
      aria-live="polite"
      className="mt-2 rounded-lg border border-border bg-surface p-3 text-sm shadow-lg"
      data-testid="resposta-da-ia"
    >
      <div className="mb-1 flex items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground">{t("Resposta da IA, com os dados de agora")}</span>
        <button type="button" onClick={fechar} className="ml-auto grid h-8 w-8 place-items-center rounded-md hover:bg-surface-elevated" aria-label={t("Fechar resposta")}>
          <X size={14} aria-hidden />
        </button>
      </div>
      {perguntar.isPending ? (
        <p className="text-muted-foreground">{t("Pensando...")}</p>
      ) : perguntar.isError ? (
        <p className="text-error-fg">{mensagemDoErro(perguntar.error, t)}</p>
      ) : (
        <>
          <p className="whitespace-pre-wrap break-words">{perguntar.data?.resposta}</p>
          {perguntar.data?.proposta ? <PropostaDaIa key={JSON.stringify(perguntar.data.proposta)} proposta={perguntar.data.proposta} /> : null}
        </>
      )}
    </div>
  );

  return (
    <>
      {/* Computador: a barra inteira no meio do topo. */}
      <div className="relative hidden w-full md:block">
        {campo("barra-de-pedido")}
        {resposta && <div className="absolute inset-x-0 top-full z-30">{resposta}</div>}
      </div>
      {/* Celular: dois botões; o campo abre por cima da página. */}
      <div className="flex items-center gap-1 md:hidden">
        <Button variant="ghost" size="icon" onClick={() => setPainelAberto((v) => !v)} aria-label={t("Peça à IA")} aria-expanded={painelAberto}>
          <Sparkle size={20} aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setBuscaAberta(true)} aria-label={t("Procurar telas, contatos e conversas")}>
          <MagnifyingGlass size={20} aria-hidden />
        </Button>
      </div>
      <div className={cn("fixed inset-x-0 top-[calc(var(--faixas-de-cima,0px)+3.5rem)] z-30 border-b border-border bg-background p-3 md:hidden", !painelAberto && "hidden")}>
        {campo("barra-de-pedido-celular")}
        {resposta}
      </div>
      <CommandPalette open={buscaAberta} onOpenChange={setBuscaAberta} />
    </>
  );
}
