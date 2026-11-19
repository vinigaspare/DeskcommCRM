"use client";
/**
 * Os sons dos avisos da Central — a etapa que avisa e o pedido de pessoa.
 * Ver `lib/notifications/sons-da-org.ts` e `app/api/v1/settings/sons`.
 *
 * Todo membro ouve e vê qual som está valendo; trocar e voltar ao do sistema é
 * de `manager` para cima (a mesma régua da rota). Quem não pode trocar não vê
 * o botão — um botão que devolve 403 é uma promessa falsa.
 */
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { Play } from "@/lib/ui/icons";
import { ROLE_RANK } from "@/lib/auth/types";
import { playSound } from "@/lib/notifications/sounds";
import { SOM_PADRAO, TIPOS_DE_SOM, type TipoDeSom } from "@/lib/notifications/sons-da-org";

const ROTULO: Record<TipoDeSom, { titulo: string; quando: string }> = {
  venda: {
    titulo: "Etapa que avisa",
    quando:
      "Quando um negócio entra numa etapa marcada para avisar na Central (por exemplo, o pedido confirmado).",
  },
  pessoa: {
    titulo: "Precisa de uma pessoa",
    quando:
      "Quando o assistente passa a conversa para alguém da equipe, ou fica sem saldo no provedor de IA.",
  },
};

export function SonsDosAvisos() {
  const t = useT();
  const qc = useQueryClient();
  const { user, activeOrg } = useAuth();
  const podeTrocar =
    (user.is_platform_admin && !user.support) ||
    (activeOrg !== null && ROLE_RANK[activeOrg.role] >= ROLE_RANK.manager);
  const [enviando, setEnviando] = React.useState<TipoDeSom | null>(null);
  const { data: urls } = useQuery({
    queryKey: ["settings-sons"],
    queryFn: () =>
      apiClient
        .get<{ data: Record<TipoDeSom, string | null> }>("/api/v1/settings/sons")
        .then((r) => r.data),
  });

  function ouvir(tipo: TipoDeSom) {
    const url = urls?.[tipo];
    if (url) void new Audio(url).play().catch(() => playSound(SOM_PADRAO[tipo]));
    else playSound(SOM_PADRAO[tipo]);
  }

  async function enviar(tipo: TipoDeSom, arquivo: File) {
    setEnviando(tipo);
    try {
      const form = new FormData();
      form.append("tipo", tipo);
      form.append("arquivo", arquivo);
      const res = await fetch("/api/v1/settings/sons", { method: "POST", body: form });
      if (!res.ok) {
        const corpo = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(corpo?.error?.message ?? t("Erro ao subir o som."));
      }
      toast.success(t("Som salvo"));
      await qc.invalidateQueries({ queryKey: ["settings-sons"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Erro ao subir o som."));
    } finally {
      setEnviando(null);
    }
  }

  async function remover(tipo: TipoDeSom) {
    try {
      await apiClient.delete(`/api/v1/settings/sons?tipo=${tipo}`);
      toast.success(t("Voltou ao som do sistema"));
      await qc.invalidateQueries({ queryKey: ["settings-sons"] });
    } catch (e) {
      showApiError(e);
    }
  }

  return (
    <Card className="p-4 sm:p-5" data-testid="sons-dos-avisos">
      <h2 className="ds-titulo-de-cartao">{t("Sons dos avisos")}</h2>
      <p className="mt-1 mb-1 text-[13px] leading-snug text-muted-foreground">
        {/* Espaço que não quebra entre o número e a unidade ("1" sozinho no fim da linha). */}
        {t(
          "Tocam com o site aberto quando o aviso chega na Central. MP3, OGG ou WAV de até 1 MB.",
        ).replace("1 MB", "1\u00a0MB")}
      </p>
      <ul className="divide-y divide-border">
        {TIPOS_DE_SOM.map((tipo) => (
          // Revisão visual de 18/11/2026: nome e estado numa linha curta, "Ouvir"
          // em azul claro e "Trocar som" sem contorno (a base E não tem botão
          // contornado).
          <li
            key={tipo}
            className="flex flex-wrap items-center gap-2 py-3"
            data-testid={`som-${tipo}`}
          >
            <div className="min-w-0 basis-full">
              <p className="text-[15px] leading-snug font-semibold lg:text-sm">
                {t(ROTULO[tipo].titulo)}{" "}
                <span
                  className="font-normal text-muted-foreground"
                  data-testid={`som-${tipo}-estado`}
                >
                  {urls?.[tipo] ? t("Som personalizado") : t("Som do sistema")}
                </span>
              </p>
              <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                {t(ROTULO[tipo].quando)}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="text-accent-700"
              onClick={() => ouvir(tipo)}
            >
              <Play aria-hidden weight="fill" />
              {t("Ouvir")}
            </Button>
            {podeTrocar ? (
              <label className="ds-botao-secundario inline-flex h-11 cursor-pointer items-center rounded-full px-3.5 text-[13px] font-medium transition-colors duration-fast has-[:disabled]:cursor-default has-[:disabled]:opacity-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring lg:h-8">
                {enviando === tipo ? t("Enviando…") : t("Trocar som")}
                <input
                  type="file"
                  accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
                  className="sr-only"
                  data-testid={`som-${tipo}-arquivo`}
                  disabled={enviando !== null}
                  onChange={(e) => {
                    const arquivo = e.target.files?.[0];
                    e.target.value = "";
                    if (arquivo) void enviar(tipo, arquivo);
                  }}
                />
              </label>
            ) : null}
            {podeTrocar && urls?.[tipo] ? (
              <Button variant="ghost" size="sm" onClick={() => void remover(tipo)}>
                {t("Usar o do sistema")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
