"use client";

/**
 * NAUTILUS: O COPILOTO AO LADO DA CONVERSA (Etapa 6, direção A).
 *
 * Mostra o que o agente de IA anotou nesta conversa: o que aconteceu e o
 * próximo passo (`GET /api/v1/conversations/:id/copiloto`). Nada aqui é texto
 * escrito pela tela: sem anotação, o bloco diz que a IA ainda não anotou nada.
 * Só aparece com a interface nova ligada.
 */
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { roleAtLeast } from "@/lib/auth/types";
import type { DadosDoCopiloto } from "@/lib/nautilus/copiloto";
import { Sparkle } from "@/lib/ui/icons";

export function useCopiloto(conversationId: string | null) {
  return useQuery({
    queryKey: ["copiloto", conversationId],
    enabled: !!conversationId,
    staleTime: 30_000,
    queryFn: async () =>
      (
        await apiClient.get<{ data: DadosDoCopiloto }>(
          `/api/v1/conversations/${conversationId}/copiloto`,
        )
      ).data,
  });
}

/** A rota exige `agent`: para quem só lê, inclusive em suporte, o bloco não existe. */
export function Copiloto({ conversationId }: { conversationId: string }) {
  const { activeOrg } = useAuth();
  if (!activeOrg || !roleAtLeast(activeOrg.role, "agent")) return null;
  return <BlocoDoCopiloto conversationId={conversationId} />;
}

function BlocoDoCopiloto({ conversationId }: { conversationId: string }) {
  const t = useT();
  const tag = useTagDeIdioma();
  const { data, isLoading, isError } = useCopiloto(conversationId);
  const vazio = !data?.resumo && !data?.proximo_passo;
  const quando = data?.anotado_em
    ? new Date(data.anotado_em).toLocaleString(tag, {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  return (
    <section data-testid="copiloto" aria-labelledby="copiloto-titulo" className="space-y-2">
      {/* Como o desenho no celular: título em negrito, com o brilho num quadrado
          azul claro (revisão visual de 18/11/2026). No computador o título tem a
          mesma régua do "Contato" logo abaixo (12px, seminegrito) e o brilho
          fica solto ao lado: dois módulos do mesmo nível, desenhados igual. */}
      <h3
        id="copiloto-titulo"
        className="flex items-center gap-2 text-[17px] leading-tight font-bold tracking-tight text-text lg:gap-1.5 lg:text-xs lg:font-semibold lg:tracking-normal"
      >
        <span
          aria-hidden
          className="grid size-8 place-items-center rounded-lg bg-accent-soft lg:size-auto lg:bg-transparent"
        >
          <Sparkle size={18} className="text-accent-500 lg:size-3.5" />
        </span>
        {t("Copiloto")}
      </h3>
      {isLoading ? (
        <div className="h-20 animate-pulse rounded-lg bg-surface-elevated" aria-hidden />
      ) : isError ? (
        <p className="text-xs text-muted-foreground">
          {t("Não foi possível carregar o Copiloto.")}
        </p>
      ) : vazio ? (
        <p className="rounded-lg bg-surface-elevated p-3 text-[13px] text-muted-foreground">
          {t("A IA ainda não anotou nada nesta conversa.")}
        </p>
      ) : (
        <div className="space-y-2 rounded-lg bg-[var(--color-ia-soft,var(--color-surface-elevated))] p-3 text-sm">
          {data?.resumo && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground">{t("O que aconteceu")}</p>
              <p className="mt-0.5 break-words whitespace-pre-wrap">{data.resumo}</p>
            </div>
          )}
          {data?.proximo_passo && (
            <div>
              <p className="text-xs font-semibold text-muted-foreground">{t("Próximo passo")}</p>
              <p className="mt-0.5 break-words whitespace-pre-wrap">{data.proximo_passo}</p>
            </div>
          )}
          {quando && (
            <p className="text-xs text-muted-foreground">
              {t("Anotado pelo agente de IA em")} {quando}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
