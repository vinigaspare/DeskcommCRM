"use client";
import { useMemo } from "react";
import { useAdminConversation } from "@/hooks/useAdminConversation";
import { MessageBubble } from "@/components/inbox/MessageBubble";
import { separarReacoes } from "@/lib/inbox/reacoes-no-fio";
import { TenantBadge } from "@/components/admin/inbox/TenantBadge";
import { AdminSidePanel } from "./AdminSidePanel";
import Link from "next/link";
import { CaretLeft, Lock } from "@/lib/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Message } from "@/lib/types/messaging";
import { useT } from "@/hooks/i18n/useT";

// ---------------------------------------------------------------------------
// Status badge color
// ---------------------------------------------------------------------------

const STATUS_VARIANT: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  pending: "secondary",
  open: "default",
  resolved: "outline",
  closed: "outline",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface Props {
  conversationId: string;
}

export function AdminThreadClient({ conversationId }: Props) {
  const t = useT();
  const { data, isLoading, isError } = useAdminConversation(conversationId);

  // Messages come in desc order from API — reverse for chronological display
  const messages = useMemo<Message[]>(() => {
    const msgs = data?.messages ?? [];
    return [...msgs].reverse() as Message[];
  }, [data?.messages]);
  const fio = useMemo(() => separarReacoes(messages), [messages]);

  if (isLoading) {
    return (
      // Esqueleto do tamanho da conversa: cabeçalho, balões e a faixa de baixo.
      <Card role="status" className="flex min-w-0 flex-1 flex-col overflow-hidden" aria-busy aria-label={t("Carregando")}>
        <div className="space-y-2 border-b border-border px-4 py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="flex-1 space-y-3 p-4">
          <Skeleton className="h-10 w-3/5 rounded-xl" />
          <Skeleton className="ml-auto h-10 w-2/5 rounded-xl" />
          <Skeleton className="h-10 w-1/2 rounded-xl" />
        </div>
        <div className="border-t border-border px-4 py-3">
          <Skeleton className="h-4 w-56" />
        </div>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card className="flex flex-1 items-center justify-center p-6 text-sm text-destructive">
        {t("Falha ao carregar conversa.")}
      </Card>
    );
  }

  const { conversation, organization, contact } = data;
  const contactName = contact?.name?.trim() || contact?.phone_number || t("Sem nome");
  const statusVariant = STATUS_VARIANT[conversation.status] ?? "outline";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 xl:flex-row">
      {/* ── Thread area ── */}
      <Card className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          {/* No celular a lista some quando há conversa aberta: esta é a volta. */}
          <Link
            href="/admin/inbox"
            aria-label={t("Voltar")}
            className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:hidden"
          >
            <CaretLeft size={18} aria-hidden />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold">{contactName}</h2>
              <Badge variant={statusVariant} className="h-5 whitespace-nowrap px-2 text-[10px] capitalize">
                {conversation.status}
              </Badge>
            </div>
            {organization && (
              <div className="mt-0.5">
                <TenantBadge
                  name={organization.display_name}
                  slug={organization.slug}
                  size="sm"
                />
              </div>
            )}
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto py-2">
          {fio.falas.length === 0 ? (
            <p className="p-4 text-center text-xs text-muted-foreground">
              {t("Sem mensagens nesta conversa.")}
            </p>
          ) : (
            // Sem `viewerUserId` de propósito: quem lê aqui é o super-admin da
            // plataforma, olhando a conversa de OUTRA organização. Nenhuma
            // mensagem é dele, então "Você" seria falso em todas — sem o id, o
            // balão rotula "Atendente", que é o que o dado sustenta.
            // A reação não é balão: vira marca no alvo, como no fio da Inbox.
            fio.falas.map((msg) => (
              <MessageBubble key={msg.id} message={msg} reacoes={fio.reacoesPorAlvo.get(msg.id)} />
            ))
          )}
        </div>

        {/* Composer — disabled (read-only) */}
        <div className="flex items-center gap-2 border-t border-border bg-surface-elevated px-4 py-3">
          <Lock size={14} className="shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-xs text-muted-foreground">
            {t("Modo somente-leitura.")}{" "}
            <span className="font-medium">
              {t("Use “Impersonate” (em breve, S-11.07) para responder.")}
            </span>
          </span>
        </div>
      </Card>

      {/* ── Side panel ── */}
      <AdminSidePanel data={data} />
    </div>
  );
}
