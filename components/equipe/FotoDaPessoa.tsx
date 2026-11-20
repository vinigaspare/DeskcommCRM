"use client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { iniciaisDe } from "@/lib/equipe/foto";
import { cn } from "@/lib/utils";

/**
 * Nautilus: a foto de quem é da equipe, ou as iniciais quando não há foto (ou
 * quando a foto não carrega). O tamanho vem pela classe, e o das iniciais por
 * `classeDasIniciais`: num disco grande, 12px viravam uma letra solta no meio.
 * O piso é 12px (texto abaixo disso não se lê no celular).
 */
export function FotoDaPessoa({
  nome,
  url,
  className,
  classeDasIniciais,
}: {
  nome: string | null | undefined;
  url: string | null | undefined;
  className?: string;
  classeDasIniciais?: string;
}) {
  return (
    <Avatar className={cn("h-8 w-8", className)} data-testid="foto-da-pessoa">
      {url && <AvatarImage src={url} alt="" className="object-cover" />}
      <AvatarFallback
        className={cn("bg-accent-soft text-xs font-semibold text-accent", classeDasIniciais)}
      >
        {iniciaisDe(nome)}
      </AvatarFallback>
    </Avatar>
  );
}
