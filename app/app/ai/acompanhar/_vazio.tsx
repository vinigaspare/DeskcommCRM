"use client";

/**
 * Os vazios das duas listas de Acompanhar. Moram num arquivo de cliente porque
 * a página é de servidor e o `EmptyState` recebe o ícone como componente, que
 * não atravessa do servidor para o cliente.
 */
import { EmptyState } from "@/components/empty/EmptyState";
import { useT } from "@/hooks/i18n/useT";
import { ChatCircle, UsersThree } from "@/lib/ui/icons";

export function VazioDeRespostas() {
  const t = useT();
  return (
    <EmptyState
      icon={ChatCircle}
      headline="A IA não respondeu ninguém nestes dias."
      subcopy="Confira se algum agente está ligado e atendendo um canal."
      primary={{ label: t("Ver os agentes"), href: "/app/ai/agents" }}
    />
  );
}

export function VazioDePassagens() {
  return (
    <EmptyState
      icon={UsersThree}
      headline="Nenhuma conversa saiu da IA para uma pessoa nestes dias."
      subcopy="Quando a IA passar uma conversa para a equipe, o motivo aparece aqui."
    />
  );
}
