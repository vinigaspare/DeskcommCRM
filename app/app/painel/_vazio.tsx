"use client";

/**
 * O estado vazio dos blocos do Painel do gestor. A página é de servidor e o
 * `EmptyState` é de cliente: o ícone não atravessa essa fronteira como
 * propriedade, então a página diz qual bloco está vazio e o ícone é escolhido
 * aqui. O texto chega já traduzido.
 */
import { EmptyState } from "@/components/empty/EmptyState";
import { CalendarBlank, Kanban, UsersThree } from "@/lib/ui/icons";

const ICONE_DO_BLOCO = {
  equipe: UsersThree,
  agenda: CalendarBlank,
  funil: Kanban,
} as const;

export function VazioDoPainel({
  bloco,
  titulo,
  apoio,
}: {
  bloco: keyof typeof ICONE_DO_BLOCO;
  titulo: string;
  apoio?: string;
}) {
  return (
    <div data-vazio={bloco}>
      <EmptyState icon={ICONE_DO_BLOCO[bloco]} headline={titulo} subcopy={apoio} />
    </div>
  );
}
