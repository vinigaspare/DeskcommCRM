import * as React from "react"

import { cn } from "@/lib/utils"

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement>
>(({ className, ...props }, ref) => (
  // `tabIndex={0}`: tabela mais larga que a tela rola, e quem usa só o teclado
  // precisa entrar na área para rolar (axe `scrollable-region-focusable`, achado
  // na auditoria das Configurações no celular, passo 1.3 do pós-virada).
  <div tabIndex={0} className="relative w-full overflow-auto rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden">
    <table
      ref={ref}
      className={cn("w-full caption-bottom text-sm", className)}
      {...props}
    />
  </div>
))
Table.displayName = "Table"

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn("[&_tr]:border-b", className)} {...props} />
))
TableHeader.displayName = "TableHeader"

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
))
TableBody.displayName = "TableBody"

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
      className
    )}
    {...props}
  />
))
TableFooter.displayName = "TableFooter"

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b transition-colors duration-fast hover:bg-surface-elevated/60 data-[state=selected]:bg-accent-50",
      className
    )}
    {...props}
  />
))
TableRow.displayName = "TableRow"

/**
 * `numerico`: coluna de número. Alinha à direita, e a célula usa algarismo
 * tabular, para as casas ficarem uma embaixo da outra (DESIGN.md, regra 7).
 */
const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement> & { numerico?: boolean }
>(({ className, numerico, ...props }, ref) => (
  <th
    ref={ref}
    className={cn(
      "h-10 px-3 text-left align-middle text-[13px] font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      numerico && "text-right",
      className
    )}
    {...props}
  />
))
TableHead.displayName = "TableHead"

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement> & { numerico?: boolean }
>(({ className, numerico, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "px-3 py-2.5 align-middle [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
      numerico && "text-right tabular-nums",
      className
    )}
    {...props}
  />
))
TableCell.displayName = "TableCell"

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-sm text-muted-foreground", className)}
    {...props}
  />
))
TableCaption.displayName = "TableCaption"

/**
 * BARRA DE AÇÕES EM MASSA (base E, DESIGN.md 9).
 *
 * Surge quando a primeira linha é selecionada e some quando a seleção zera: sem
 * linha selecionada ela não ocupa lugar nem existe no leitor de tela. É vidro
 * porque flutua sobre a tabela, presa ao fim da área visível.
 *
 * Os textos vêm de quem usa (`rotulo`, `rotuloLimpar`), já traduzidos: este
 * arquivo não é componente de cliente e não chama `t()`.
 */
function BarraDeAcoesEmMassa({
  selecionados,
  rotulo,
  rotuloLimpar,
  onLimpar,
  children,
  className,
}: {
  selecionados: number;
  /** O que vem depois do número: "selecionados". */
  rotulo: string;
  rotuloLimpar: string;
  onLimpar: () => void;
  /** As ações: botões pequenos, a mais usada primeiro. */
  children: React.ReactNode;
  className?: string;
}) {
  if (selecionados <= 0) return null;
  return (
    <div
      role="toolbar"
      aria-label={`${selecionados} ${rotulo}`}
      className={cn(
        "ds-vidro ds-barra-em-massa sticky bottom-3 z-10 mx-auto mt-3 flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full py-1.5 pr-1.5 pl-4 text-sm",
        className,
      )}
    >
      <span className="mr-2 shrink-0 whitespace-nowrap">
        <span className="font-semibold tabular-nums">{selecionados}</span> {rotulo}
      </span>
      {children}
      <button
        type="button"
        onClick={onLimpar}
        className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-[13px] font-medium text-muted-foreground transition-colors duration-fast hover:bg-surface-elevated hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-8"
      >
        {rotuloLimpar}
      </button>
    </div>
  );
}

export {
  BarraDeAcoesEmMassa,
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
