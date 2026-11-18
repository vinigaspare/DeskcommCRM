"use client";

/**
 * Um seletor só, em pílula com seta, para escolher uma entre poucas opções:
 * o período, o nível do relatório, a forma de contar.
 *
 * É o "período num seletor só" dos desenhos de Resultados no celular. Onde o
 * computador tem largura para o controle segmentado, a tela continua com ele;
 * no celular, cada trilho a mais embaixo do cabeçalho empurrava o primeiro
 * número para a metade da tela, e este seletor cabe ao lado do título.
 *
 * Cada opção é um link (o endereço guarda a escolha, para o link poder ser
 * mandado a alguém) ou uma ação (`aoEscolher`), conforme a tela já fazia.
 */
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CaretDown, Check } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export interface OpcaoCompacta {
  id: string;
  rotulo: string;
  /** Com `href` a opção é link; sem ele, chama `aoEscolher`. */
  href?: string;
}

export function SeletorCompacto({
  rotulo,
  opcoes,
  valor,
  aoEscolher,
  prefixo,
  className,
}: {
  /** O nome do seletor para leitor de tela: "Período". */
  rotulo: string;
  opcoes: readonly OpcaoCompacta[];
  valor: string;
  aoEscolher?: (id: string) => void;
  /** Texto curto antes da opção escolhida no botão: "Ver por". */
  prefixo?: string;
  className?: string;
}) {
  const atual = opcoes.find((o) => o.id === valor) ?? opcoes[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`${rotulo}: ${atual?.rotulo ?? ""}`}
          className={cn("shrink-0 gap-1.5 px-3.5", className)}
        >
          {prefixo ? <span className="text-muted-foreground">{prefixo}</span> : null}
          <span className="font-semibold">{atual?.rotulo}</span>
          <CaretDown size={14} weight="bold" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {opcoes.map((o) => {
          const escolhida = o.id === atual?.id;
          const conteudo = (
            <>
              <span className="flex-1">{o.rotulo}</span>
              {escolhida ? <Check size={16} aria-hidden className="text-accent-700" /> : null}
            </>
          );
          return o.href ? (
            <DropdownMenuItem key={o.id} asChild className="min-h-11 lg:min-h-9">
              <Link href={o.href} aria-current={escolhida ? "page" : undefined}>
                {conteudo}
              </Link>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              key={o.id}
              className="min-h-11 lg:min-h-9"
              onSelect={() => aoEscolher?.(o.id)}
            >
              {conteudo}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
