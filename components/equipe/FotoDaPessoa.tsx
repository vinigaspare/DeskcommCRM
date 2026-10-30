"use client";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { iniciaisDe } from "@/lib/equipe/foto";
import { cn } from "@/lib/utils";

/**
 * Nautilus: a foto de quem é da equipe, ou as iniciais quando não há foto (ou
 * quando a foto não carrega). O tamanho vem pela classe.
 */
export function FotoDaPessoa({
  nome,
  url,
  className,
}: {
  nome: string | null | undefined;
  url: string | null | undefined;
  className?: string;
}) {
  return (
    <Avatar className={cn("h-8 w-8", className)} data-testid="foto-da-pessoa">
      {url && <AvatarImage src={url} alt="" className="object-cover" />}
      <AvatarFallback className="bg-accent-soft text-[11px] font-semibold text-accent">
        {iniciaisDe(nome)}
      </AvatarFallback>
    </Avatar>
  );
}
