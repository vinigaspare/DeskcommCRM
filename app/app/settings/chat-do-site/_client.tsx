"use client";
/**
 * Nautilus: a tela do chat do site. Lê e grava por `/api/v1/chat-do-site`.
 * Base E: três passos livres (aparência, colar no site, testar), um cartão por vez.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ChannelAiAccess } from "@/components/connections/ChannelAiAccess";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { IndicadorDePassos, PassoEmChip } from "@/components/nautilus/IndicadorDePassos";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { copyToClipboard } from "@/lib/clipboard";
import { ArrowSquareOut, ChatCircle, Copy } from "@/lib/ui/icons";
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
    mutationFn: (config: ConfigDoSite) =>
      apiClient.patch<{ data: Canal }>("/api/v1/chat-do-site", config),
    onError: showApiError,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CHAVE });
      toast.success(t("Aparência salva. O widget usa na próxima vez que a página do site abrir."));
    },
  });
  const [form, setForm] = useState<ConfigDoSite | null>(null);
  // Os três passos são livres: quem já instalou volta direto ao que precisa.
  const [passo, setPasso] = useState<"aparencia" | "colar" | "testar">("aparencia");
  useEffect(() => {
    if (canal.data) setForm(canal.data.config);
  }, [canal.data]);

  if (canal.isLoading)
    return (
      <EsqueletoDeAjuste semCabecalho blocos={FORMA_DO_AJUSTE["/app/settings/chat-do-site"]} />
    );
  if (!canal.data) {
    return (
      // Revisão visual de 18/11/2026: alinhado à esquerda na largura do cartão.
      <Card className="flex w-full flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-500">
          <ChatCircle size={24} aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          {/* Título é nome, sem ponto; a situação vai na primeira frase
              (revisão de 19/11/2026). */}
          <h3 className="ds-titulo-de-cartao text-foreground">{t("Chat do site")}</h3>
          <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
            {t("O chat do site ainda não foi criado nesta empresa.")}{" "}
            {t(
              "Uma janela de conversa no site da empresa. O visitante deixa nome e WhatsApp, escreve, e a conversa chega em Conversas como as do WhatsApp, para a equipe ou o agente responder.",
            )}
          </p>
          <Button
            type="button"
            onClick={() => criar.mutate()}
            disabled={criar.isPending}
            carregando={criar.isPending}
          >
            {t("Criar o chat do site")}
          </Button>
        </div>
      </Card>
    );
  }

  const origem = typeof window !== "undefined" ? window.location.origin : "";
  const codigo = `<script src="${origem}/site-chat/v1.js" data-chave="${canal.data.chave}" async></script>`;
  const paginaDeTeste = `${origem}/site-chat/teste.html?chave=${encodeURIComponent(canal.data.chave)}`;
  const passos = [
    { id: "aparencia", rotulo: t("Aparência") },
    { id: "colar", rotulo: t("Colar no site") },
    { id: "testar", rotulo: t("Testar") },
  ] as const;
  const podeSalvar =
    !!form && !salvar.isPending && !!form.titulo.trim() && !!form.boasVindas.trim();
  const regua = {
    passos,
    atual: passo,
    liberado: () => true,
    onIr: setPasso,
    rotulo: t("Passos do chat do site"),
  };
  // No celular o passo é o chip "2 de 3 · Colar no site" dentro do cartão, como no desenho.
  const chip = <PassoEmChip {...regua} className="md:hidden" />;

  return (
    <div className="flex w-full flex-col gap-4">
      {/* Um salvar só (a aparência): mora no cabeçalho da casca enquanto o passo dele está aberto. */}
      {passo === "aparencia" && form ? (
        <NoCabecalho>
          <Button
            type="button"
            aria-label={t("Salvar aparência")}
            onClick={() => salvar.mutate(form)}
            disabled={!podeSalvar}
            carregando={salvar.isPending}
          >
            {salvar.isPending ? t("Salvando…") : t("Salvar")}
          </Button>
        </NoCabecalho>
      ) : null}

      {/* No computador, as três pílulas centradas acima do cartão. */}
      <IndicadorDePassos {...regua} semChip className="md:justify-center" />

      {passo === "aparencia" && form ? (
        <Card className="space-y-4 p-4 sm:p-5">
          {chip}
          {/* No celular o chip já diz "Aparência". */}
          <h3 className="ds-titulo-de-cartao text-foreground max-md:sr-only">{t("Aparência")}</h3>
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
              className="h-11 w-14 cursor-pointer rounded-md border border-input bg-background lg:h-9"
            />
            <span className="text-xs text-muted-foreground">{form.cor}</span>
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={() => setPasso("colar")}>
              {t("Continuar")}
            </Button>
          </div>
        </Card>
      ) : null}

      {passo === "colar" ? (
        // Revisão visual de 18/11/2026: a instrução é o título do cartão, o código
        // fica em mono legível e o "Copiar" mora no próprio bloco, como secundário.
        <Card className="space-y-4 p-4 sm:p-5">
          {chip}
          <h3 className="ds-titulo-de-cartao text-foreground">
            {t("Cole antes do fim do body em todas as páginas onde o chat deve aparecer.")}
          </h3>
          <div className="flex flex-col gap-3 rounded-lg bg-surface-elevated p-3 sm:flex-row sm:items-start sm:p-4">
            <pre
              tabIndex={0}
              className="min-w-0 flex-1 overflow-x-auto font-mono text-[15px] leading-relaxed break-all whitespace-pre-wrap text-foreground focus-visible:ring-2 focus-visible:ring-accent-soft focus-visible:outline-hidden lg:text-sm"
              data-testid="codigo-do-chat"
            >
              {codigo}
            </pre>
            <Button
              type="button"
              variant="ghost"
              // No celular o "Copiar" é o principal azul do passo, como no desenho;
              // no computador, pílula branca dentro do bloco.
              className="shrink-0 self-end max-md:bg-accent max-md:text-accent-foreground max-md:hover:bg-accent-hover sm:self-start md:bg-surface md:text-accent-700 md:shadow-xs md:hover:bg-surface"
              onClick={() => {
                void copyToClipboard(codigo).then((ok) => {
                  if (ok) toast.success(t("Código copiado."));
                });
              }}
            >
              <Copy aria-hidden /> {t("Copiar código")}
            </Button>
          </div>
          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={() => setPasso("testar")}>
              {t("Continuar")}
            </Button>
          </div>
        </Card>
      ) : null}

      {passo === "testar" ? (
        <>
          <Card className="space-y-3 p-4 sm:p-5">
            {chip}
            <div className="space-y-1">
              <h3 className="ds-titulo-de-cartao text-foreground">{t("Testar o chat")}</h3>
              <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                {t(
                  "Abra a página de teste para ver a janela como o visitante vê e mandar uma mensagem.",
                )}
              </p>
            </div>
            <Button type="button" variant="secondary" asChild>
              <a href={paginaDeTeste} target="_blank" rel="noreferrer">
                {t("Abrir página de teste")} <ArrowSquareOut aria-hidden />
              </a>
            </Button>
          </Card>
          <Card className="space-y-3 p-4 sm:p-5">
            <div className="space-y-1">
              <h3 className="ds-titulo-de-cartao text-foreground">{t("IA no chat do site")}</h3>
              <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                {t(
                  "Como todo canal novo, o chat do site nasce com a IA fechada: ela só responde os números de teste. Para o agente atender aqui, abra a IA abaixo e escolha este canal na configuração do agente.",
                )}
              </p>
            </div>
            <ChannelAiAccess channelId={canal.data.id} />
          </Card>
        </>
      ) : null}
    </div>
  );
}
