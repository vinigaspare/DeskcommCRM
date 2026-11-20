"use client";

/**
 * O CELULAR DOS AJUSTES COMO LISTA DO IPHONE (revisão visual de 18/11/2026).
 *
 * O desenho aprovado mostra, no celular, uma lista agrupada só de leitura:
 * rótulo em negrito à esquerda, o valor atual em cinza à direita e a seta. O
 * código repetia o formulário do computador, com os campos empilhados.
 *
 * Esta peça desenha a lista no celular e guarda o formulário de verdade (os
 * `children`) para quando a pessoa toca numa linha: nada de edição some. No
 * computador (`md` para cima) a lista não aparece e o formulário fica sempre à
 * vista, como antes.
 */
import { createContext, useContext, useId, useState, type ReactNode } from "react";

import { LinhaDaLista, ListaAgrupada } from "@/components/ui/lista-agrupada";
import { useT } from "@/hooks/i18n/useT";
import { CaretLeft } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface LinhaDoResumo {
  /** Já traduzido. */
  rotulo: string;
  /** O valor atual, já legível ("São Paulo", não "America/Sao_Paulo"). */
  valor?: ReactNode;
}

/**
 * Se o formulário de dentro está aberto no celular. Fora de um resumo vale
 * `true`: quem não está dentro desta peça mostra o formulário sempre.
 *
 * Existe para o botão do cabeçalho: no celular, um "Salvar" à vista enquanto a
 * tela mostra só a lista de leitura salvava um formulário que ninguém via
 * (revisão de 19/11/2026).
 */
const FormularioAbertoNoCelular = createContext(true);
export function useFormularioAbertoNoCelular(): boolean {
  return useContext(FormularioAbertoNoCelular);
}

export function ResumoNoCelular({
  linhas,
  topo,
  children,
  className,
}: {
  linhas: readonly LinhaDoResumo[];
  /** O que vem acima da lista só no celular (a foto grande, o nome). */
  topo?: ReactNode;
  /** O formulário de sempre. No celular, abre ao tocar numa linha. */
  children: ReactNode;
  className?: string;
}) {
  const t = useT();
  const [editando, setEditando] = useState(false);
  const id = useId();
  return (
    <>
      {!editando ? (
        <div className={cn("flex flex-col gap-4 md:hidden", className)} data-resumo-no-celular="">
          {topo}
          <ListaAgrupada aria-label={t("Resumo")}>
            {linhas.map((l) => (
              <LinhaDaLista
                key={l.rotulo}
                onClick={() => setEditando(true)}
                titulo={<span className="text-[15px] font-bold lg:text-sm">{l.rotulo}</span>}
                fim={
                  l.valor !== undefined && l.valor !== null && l.valor !== "" ? (
                    // 40vw: com 50vw o valor, que não encolhe, apertava o rótulo
                    // até "Razão soc…" a 390px. O rótulo é curto e é ele que diz
                    // o que a linha é; o valor pode cortar (revisão de 19/11/2026).
                    <span className="max-w-[40vw] truncate text-[15px] lg:text-sm">{l.valor}</span>
                  ) : undefined
                }
              />
            ))}
          </ListaAgrupada>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditando(false)}
          aria-controls={id}
          className="inline-flex min-h-11 items-center gap-1 self-start rounded-full text-[15px] font-medium text-accent-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden md:hidden lg:text-sm"
        >
          <CaretLeft size={16} aria-hidden />
          {t("Voltar ao resumo")}
        </button>
      )}
      <div id={id} className={cn("contents", !editando && "max-md:hidden")}>
        <FormularioAbertoNoCelular.Provider value={editando}>
          {children}
        </FormularioAbertoNoCelular.Provider>
      </div>
    </>
  );
}
