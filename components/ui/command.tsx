"use client";

/**
 * Comando (passo 1.4 do pós-virada).
 *
 * Uma caixa de busca que filtra uma lista de ações enquanto a pessoa digita. É
 * o padrão "combobox com lista" da WAI-ARIA: o foco fica sempre na caixa, as
 * setas mudam a opção ativa (`aria-activedescendant`), Enter executa, Esc
 * limpa a busca, Home e End vão à primeira e à última. O leitor de tela ouve a
 * opção ativa e quantas sobraram.
 *
 * A busca ignora acento e maiúscula: "configuracoes" acha "Configurações".
 */
import * as React from "react";

import { MagnifyingGlass } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface ItemDoComando {
  id: string;
  rotulo: string;
  /** Título do grupo em que o item aparece. */
  grupo?: string;
  /** Palavras que acham o item sem estar no rótulo. */
  palavras?: string;
  icone?: React.ReactNode;
  aoEscolher: () => void;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrarComandos(itens: ItemDoComando[], busca: string): ItemDoComando[] {
  const termos = semAcento(busca).split(/\s+/).filter(Boolean);
  if (termos.length === 0) return itens;
  return itens.filter((item) => {
    const alvo = semAcento(`${item.rotulo} ${item.palavras ?? ""} ${item.grupo ?? ""}`);
    return termos.every((t) => alvo.includes(t));
  });
}

export function Command({
  itens,
  rotulo,
  placeholder,
  vazio,
  contagem,
  className,
}: {
  itens: ItemDoComando[];
  /** Nome da caixa para o leitor de tela, já traduzido. */
  rotulo: string;
  placeholder?: string;
  /** Frase de quando nada casa, já traduzida. */
  vazio: string;
  /** Frase do leitor de tela com o total ("{n} resultados"), já traduzida. */
  contagem: (n: number) => string;
  className?: string;
}) {
  const base = React.useId();
  const [busca, setBusca] = React.useState("");
  const [ativo, setAtivo] = React.useState(0);
  const visiveis = React.useMemo(() => filtrarComandos(itens, busca), [itens, busca]);
  const idLista = `${base}-lista`;
  const idDe = (i: number) => `${base}-op-${i}`;
  const indice = Math.min(ativo, Math.max(visiveis.length - 1, 0));

  React.useEffect(() => {
    document.getElementById(idDe(indice))?.scrollIntoView?.({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indice]);

  const aoTeclar = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const n = visiveis.length;
    if (e.key === "ArrowDown" && n) setAtivo((indice + 1) % n);
    else if (e.key === "ArrowUp" && n) setAtivo((indice - 1 + n) % n);
    else if (e.key === "Home" && n) setAtivo(0);
    else if (e.key === "End" && n) setAtivo(n - 1);
    else if (e.key === "Enter" && n) visiveis[indice]?.aoEscolher();
    else if (e.key === "Escape" && busca) setBusca("");
    else return;
    e.preventDefault();
  };

  let grupoAnterior: string | undefined;
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-lg bg-surface", className)}>
      <div className="flex items-center gap-2 border-b border-border px-3">
        <MagnifyingGlass aria-hidden className="size-4 shrink-0 text-text-muted" />
        <input
          role="combobox"
          aria-label={rotulo}
          aria-expanded="true"
          aria-controls={idLista}
          aria-autocomplete="list"
          aria-activedescendant={visiveis.length ? idDe(indice) : undefined}
          value={busca}
          placeholder={placeholder}
          onChange={(e) => {
            setBusca(e.target.value);
            setAtivo(0);
          }}
          onKeyDown={aoTeclar}
          className="h-11 w-full bg-transparent text-base text-text placeholder:text-text-muted focus-visible:outline-hidden md:text-sm lg:h-9"
        />
      </div>
      <ul id={idLista} role="listbox" aria-label={rotulo} className="max-h-72 overflow-y-auto p-1">
        {visiveis.length === 0 ? (
          <li role="presentation" className="px-3 py-6 text-center text-sm text-text-muted">
            {vazio}
          </li>
        ) : (
          visiveis.map((item, i) => {
            const titulo = item.grupo && item.grupo !== grupoAnterior ? item.grupo : null;
            grupoAnterior = item.grupo;
            return (
              <React.Fragment key={item.id}>
                {titulo ? (
                  <li
                    role="presentation"
                    className="px-2 pt-2 pb-1 text-xs font-medium text-text-muted"
                  >
                    {titulo}
                  </li>
                ) : null}
                <li
                  id={idDe(i)}
                  role="option"
                  aria-selected={i === indice}
                  onMouseMove={() => setAtivo(i)}
                  onClick={item.aoEscolher}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-text",
                    i === indice && "bg-accent-soft",
                  )}
                >
                  {item.icone ? (
                    <span aria-hidden className="shrink-0 text-text-muted">
                      {item.icone}
                    </span>
                  ) : null}
                  <span className="truncate">{item.rotulo}</span>
                </li>
              </React.Fragment>
            );
          })
        )}
      </ul>
      <p aria-live="polite" className="sr-only">
        {contagem(visiveis.length)}
      </p>
    </div>
  );
}
