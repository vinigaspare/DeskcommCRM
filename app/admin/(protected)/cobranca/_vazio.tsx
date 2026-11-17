"use client";

import { EmptyState } from "@/components/empty/EmptyState";
import { Card } from "@/components/ui/card";
import { Buildings } from "@/lib/ui/icons";

/**
 * O vazio da aba Clientes. Mora num arquivo de cliente porque a página é de
 * servidor e o `EmptyState` recebe o ícone como componente: função não
 * atravessa do servidor para o cliente.
 */
export function SemClientesPagantes() {
  return (
    <Card>
      <EmptyState
        icon={Buildings}
        headline="Nenhuma empresa paga ainda"
        subcopy="Atribua um plano no painel da empresa, em Empresas."
      />
    </Card>
  );
}
