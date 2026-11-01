"use client";

/**
 * Sanfona (passo 1.4 do pós-virada).
 *
 * O padrão da WAI-ARIA: cada cabeçalho é um botão com `aria-expanded` e
 * `aria-controls`, e o conteúdo é uma `region` nomeada pelo cabeçalho. Enter e
 * espaço abrem e fecham (é botão), as setas para cima e para baixo andam entre
 * os cabeçalhos, Home e End vão ao primeiro e ao último. `tipo="unico"` deixa
 * uma parte aberta por vez; `"varios"`, quantas a pessoa quiser.
 */
import * as React from "react";

import { CaretDown } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface ParteDaSanfona {
  id: string;
  titulo: React.ReactNode;
  conteudo: React.ReactNode;
}

export function Accordion({
  partes,
  tipo = "unico",
  abertasNoInicio = [],
  className,
}: {
  partes: ParteDaSanfona[];
  tipo?: "unico" | "varios";
  abertasNoInicio?: string[];
  className?: string;
}) {
  const base = React.useId();
  const [abertas, setAbertas] = React.useState<string[]>(abertasNoInicio);
  const cabecalhos = React.useRef<Array<HTMLButtonElement | null>>([]);

  const alternar = (id: string) =>
    setAbertas((atual) =>
      atual.includes(id) ? atual.filter((a) => a !== id) : tipo === "unico" ? [id] : [...atual, id],
    );

  const andar = (e: React.KeyboardEvent, i: number) => {
    const n = partes.length;
    const destino =
      e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (destino === null) return;
    e.preventDefault();
    cabecalhos.current[destino]?.focus();
  };

  return (
    <div className={cn("divide-y divide-border rounded-lg border border-border", className)}>
      {partes.map((parte, i) => {
        const aberta = abertas.includes(parte.id);
        const idCabecalho = `${base}-${parte.id}-cabecalho`;
        const idConteudo = `${base}-${parte.id}-conteudo`;
        return (
          <div key={parte.id}>
            <h3 className="m-0">
              <button
                ref={(el) => {
                  cabecalhos.current[i] = el;
                }}
                id={idCabecalho}
                type="button"
                aria-expanded={aberta}
                aria-controls={idConteudo}
                onClick={() => alternar(parte.id)}
                onKeyDown={(e) => andar(e, i)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-text hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden focus-visible:ring-inset"
              >
                <span>{parte.titulo}</span>
                <CaretDown
                  aria-hidden
                  className={cn("size-4 shrink-0 text-text-muted transition-transform duration-fast", aberta && "rotate-180")}
                />
              </button>
            </h3>
            <div
              id={idConteudo}
              role="region"
              aria-labelledby={idCabecalho}
              hidden={!aberta}
              className="px-4 pb-4 text-sm text-text-muted"
            >
              {parte.conteudo}
            </div>
          </div>
        );
      })}
    </div>
  );
}
