import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { CircleNotch } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/**
 * BOTÃO (base E, DESIGN.md 9): pílula. Um principal por tela.
 *
 * Estados: repouso, hover, pressionado (encolhe 2%, na hora, sem esperar a
 * rede), foco (anel no grau 500), desligado (`disabled`) e carregando
 * (`carregando`: gira o indicador, desliga o clique e marca `aria-busy`).
 * Erro não é estado de botão: quem mostra o erro é o campo ou o aviso.
 *
 * Anima só cor, sombra e escala. A escala usa a propriedade `scale` (o Tailwind 4
 * compila `scale-*` para ela), então não briga com `translate` de quem posiciona.
 */
const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-2 whitespace-nowrap",
    "rounded-full font-medium",
    "transition-[background-color,border-color,color,box-shadow,scale]",
    "duration-fast ease-out",
    "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
    "disabled:pointer-events-none disabled:opacity-50",
    "aria-busy:pointer-events-none aria-busy:opacity-80",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    "active:scale-[0.98]",
  ].join(" "),
  {
    variants: {
      variant: {
        // Preenchimento com texto pequeno em cima: o grau 600 da régua
        // (`--color-accent`), nunca o 500 (DESIGN.md 5.1).
        primary: "bg-accent text-accent-foreground hover:bg-accent-hover shadow-xs",
        default: "bg-accent text-accent-foreground hover:bg-accent-hover shadow-xs",
        secondary: "bg-surface-elevated text-text hover:bg-neutral-200",
        // Secundário da base E (DESIGN.md 9): pílula sem contorno. Sobre o fundo
        // da página é branca com sombra curta; dentro de cartão vira o cinza
        // `surface-elevated` (`ds-botao-secundario` em app/interface-nova.css).
        // O contorno que existia aqui saiu na revisão visual de 18/11/2026: o
        // desenho não tem botão contornado em tela nenhuma.
        outline: "ds-botao-secundario text-text",
        ghost: "bg-transparent text-text hover:bg-surface-elevated",
        destructive: "bg-error text-white hover:brightness-95 shadow-xs",
        link: "bg-transparent text-accent underline underline-offset-4 decoration-1 hover:decoration-2 h-auto p-0",
      },
      size: {
        sm: "h-11 px-3 text-[13px] lg:h-8",
        default: "h-11 px-4 text-[15px] lg:h-9 lg:px-3.5 lg:text-[14px]",
        md: "h-11 px-4 text-[15px] lg:h-9 lg:px-3.5 lg:text-[14px]",
        lg: "h-11 px-6 text-[15px] lg:h-10 lg:text-sm",
        icon: "h-11 w-11 lg:h-9 lg:w-9",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * A ação está em curso: o indicador gira antes do rótulo, o clique fica
   * desligado e o botão ganha `aria-busy`. Com `asChild` só o `aria-busy` vale
   * (o conteúdo é de quem chamou).
   */
  carregando?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, carregando = false, disabled, children, ...props },
    ref,
  ) => {
    const classe = cn(buttonVariants({ variant, size, className }));
    if (asChild) {
      return (
        <Slot className={classe} ref={ref} aria-busy={carregando || undefined} {...props}>
          {children}
        </Slot>
      );
    }
    return (
      <button
        className={classe}
        ref={ref}
        disabled={disabled || carregando}
        aria-busy={carregando || undefined}
        {...props}
      >
        {carregando ? <CircleNotch aria-hidden className="animate-spin" /> : null}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
