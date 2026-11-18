"use client"

import * as React from "react"
import * as SwitchPrimitives from "@radix-ui/react-switch"

import { cn } from "@/lib/utils"

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      // Tamanho do desenho da base E: 44 x 26, com o trilho desligado em cinza
      // que aparece sobre o cartão branco (era 36 x 20 e quase sumia desligado;
      // revisão visual de 18/11/2026).
      // O `::before` é a área de toque: com ponteiro grosso ela passa dos 26 px
      // desenhados a 44. Ele se ancora na caixa de PADDING (26 menos o
      // `border-2` = 22 px), e `-inset-[11px]` soma 11 de cada lado: 22 + 22 = 44.
      // `pointer-coarse:my-3` dá a cada interruptor 44 px de passo vertical: numa
      // pilha densa (a lista de grupos tem um a cada 28 px) o `::before` do de
      // baixo, pintado depois, cobria a borda do de cima e roubava o toque. Com
      // 12 px de margem em cima e embaixo as áreas encostam sem se sobrepor.
      // Com mouse nada muda. Padrão de `components/contacts/ContactsTable.tsx`.
      "peer relative inline-flex h-[26px] w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent data-[state=unchecked]:bg-neutral-300 pointer-coarse:before:absolute pointer-coarse:before:-inset-[11px] pointer-coarse:before:content-[''] pointer-coarse:my-[9px]",
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.18)] ring-0 transition-transform data-[state=checked]:translate-x-[18px] data-[state=unchecked]:translate-x-0"
      )}
    />
  </SwitchPrimitives.Root>
))
Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }
