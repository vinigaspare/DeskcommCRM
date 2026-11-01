"use client";
/**
 * Nautilus: a tela do chat do site. Lê e grava por `/api/v1/chat-do-site`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ChannelAiAccess } from "@/components/connections/ChannelAiAccess";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { copyToClipboard } from "@/lib/clipboard";
import type { ConfigDoSite } from "@/lib/channels/site/visitante";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { FORMA_DO_AJUSTE } from "@/lib/nautilus/esqueletos-de-ajuste";

interface Canal {
  id: string;
  chave: string;
  config: ConfigDoSite;
}

const CHAVE = ["chat-do-site"] as const;

export function ChatDoSiteClient() {
  const t = useT();
  const qc = useQueryClient();
  const canal = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiClient.get<{ data: Canal | null }>("/api/v1/chat-do-site"),
    select: (res) => res?.data ?? null,
  });
  const criar = useMutation({
    mutationFn: () => apiClient.post<{ data: Canal }>("/api/v1/chat-do-site", {}),
    onError: showApiError,
    onSuccess: () => void qc.invalidateQueries({ queryKey: CHAVE }),
  });
  const salvar = useMutation({
    mutationFn: (config: ConfigDoSite) => apiClient.patch<{ data: Canal }>("/api/v1/chat-do-site", config),
    onError: showApiError,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CHAVE });
      toast.success(t("Aparência salva. O widget usa na próxima vez que a página do site abrir."));
    },
  });
  const [form, setForm] = useState<ConfigDoSite | null>(null);
  useEffect(() => {
    if (canal.data) setForm(canal.data.config);
  }, [canal.data]);

  if (canal.isLoading) return <EsqueletoDeAjuste semCabecalho blocos={FORMA_DO_AJUSTE["/app/settings/chat-do-site"]} />;
  if (!canal.data) {
    return (
      <Card className="max-w-3xl space-y-3 p-4">
        <p className="text-sm">{t("O chat do site ainda não foi criado nesta empresa.")}</p>
        <Button type="button" onClick={() => criar.mutate()} disabled={criar.isPending}>
          {t("Criar o chat do site")}
        </Button>
      </Card>
    );
  }

  const origem = typeof window !== "undefined" ? window.location.origin : "";
  const codigo = `<script src="${origem}/site-chat/v1.js" data-chave="${canal.data.chave}" async></script>`;
  const paginaDeTeste = `${origem}/site-chat/teste.html?chave=${encodeURIComponent(canal.data.chave)}`;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Card className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">{t("Código para colar no site")}</h2>
        <p className="text-xs text-muted-foreground">
          {t("Cole antes do fim do body em todas as páginas onde o chat deve aparecer.")}
        </p>
        <pre tabIndex={0} className="overflow-x-auto rounded-md bg-muted p-3 text-xs focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden" data-testid="codigo-do-chat">
          {codigo}
        </pre>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void copyToClipboard(codigo).then((ok) => {
                if (ok) toast.success(t("Código copiado."));
              });
            }}
          >
            {t("Copiar código")}
          </Button>
          <a href={paginaDeTeste} target="_blank" rel="noreferrer">
            <Button type="button" variant="outline">
              {t("Abrir página de teste")}
            </Button>
          </a>
        </div>
      </Card>

      {form ? (
        <Card className="space-y-4 p-4">
          <h2 className="text-sm font-semibold">{t("Aparência")}</h2>
          <div className="space-y-1">
            <Label htmlFor="chat-titulo">{t("Título da janela")}</Label>
            <Input
              id="chat-titulo"
              maxLength={60}
              value={form.titulo}
              onChange={(e) => setForm({ ...form, titulo: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="chat-boas-vindas">{t("Boas-vindas, acima do formulário")}</Label>
            <Textarea
              id="chat-boas-vindas"
              rows={3}
              maxLength={300}
              value={form.boasVindas}
              onChange={(e) => setForm({ ...form, boasVindas: e.target.value })}
            />
          </div>
          <div className="flex items-center gap-3">
            <Label htmlFor="chat-cor">{t("Cor")}</Label>
            <input
              id="chat-cor"
              type="color"
              value={form.cor}
              onChange={(e) => setForm({ ...form, cor: e.target.value })}
              className="h-9 w-14 cursor-pointer rounded-md border border-input bg-background"
            />
            <span className="text-xs text-muted-foreground">{form.cor}</span>
          </div>
          <Button
            type="button"
            onClick={() => salvar.mutate(form)}
            disabled={salvar.isPending || !form.titulo.trim() || !form.boasVindas.trim()}
          >
            {salvar.isPending ? t("Salvando…") : t("Salvar aparência")}
          </Button>
        </Card>
      ) : null}

      <Card className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">{t("IA no chat do site")}</h2>
        <p className="text-xs text-muted-foreground">
          {t(
            "Como todo canal novo, o chat do site nasce com a IA fechada: ela só responde os números de teste. Para o agente atender aqui, abra a IA abaixo e escolha este canal na configuração do agente.",
          )}
        </p>
        <ChannelAiAccess channelId={canal.data.id} />
      </Card>
    </div>
  );
}
