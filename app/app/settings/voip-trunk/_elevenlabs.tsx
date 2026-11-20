"use client";
/**
 * NAUTILUS (6.6, parte 1): ligar a ligação da IA pela ElevenLabs Agents.
 *
 * Dois passos, na ordem em que dependem um do outro: a chave da ElevenLabs
 * (gravada cifrada, a tela só vê o fim dela) e o botão que cadastra o ramal e o
 * agente na conta da ElevenLabs da empresa. Clicar de novo leva para lá o
 * prompt atual do agente de voz.
 */
import { useState, useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";

interface Situacao {
  username: string | null;
  elevenlabs_key_last4: string | null;
  elevenlabs_agent_id: string | null;
  elevenlabs_phone_number_id: string | null;
  elevenlabs_synced_at: string | null;
}

export function LigacaoPelaElevenLabs({ podeEditar }: { podeEditar: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [chave, setChave] = useState("");
  const [salvando, startSalvar] = useTransition();
  const [ligando, startLigar] = useTransition();
  const { data: situacao } = useQuery({
    queryKey: ["voip", "trunk"],
    queryFn: async () =>
      (await apiClient.get<{ data: Situacao | null }>("/api/v1/voip/trunk")).data,
  });

  const temTronco = Boolean(situacao);
  const temChave = Boolean(situacao?.elevenlabs_key_last4);
  const ligada = Boolean(situacao?.elevenlabs_agent_id && situacao?.elevenlabs_phone_number_id);

  function salvarChave() {
    startSalvar(async () => {
      try {
        await apiClient.put("/api/v1/voip/elevenlabs", { chave: chave.trim() });
        setChave("");
        toast.success(t("Chave da ElevenLabs salva."));
        await queryClient.invalidateQueries({ queryKey: ["voip", "trunk"] });
      } catch (err) {
        showApiError(err);
      }
    });
  }

  function ligar() {
    startLigar(async () => {
      try {
        await apiClient.post("/api/v1/voip/elevenlabs", {});
        toast.success(t("A ElevenLabs está ligada: a IA já pode ligar."));
        await queryClient.invalidateQueries({ queryKey: ["voip", "trunk"] });
      } catch (err) {
        showApiError(err);
      }
    });
  }

  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="ds-titulo-de-cartao">
            {t("Ligação da IA pela ElevenLabs")}
          </CardTitle>
          {temTronco ? (
            <Badge
              variant={ligada ? "success" : temChave ? "warning" : "neutral"}
              className="whitespace-nowrap"
            >
              {ligada ? t("Ligada") : temChave ? t("Falta ligar") : t("Sem chave")}
            </Badge>
          ) : null}
        </div>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "A ElevenLabs conversa na ligação e disca pelo ramal do provedor de telefonia. O prompt, a missão e o resultado continuam no CRM.",
          )}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!temTronco ? (
          <p className="text-sm text-muted-foreground">
            {t("Salve o provedor de telefonia antes.")}
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor="elevenlabs-chave">{t("Chave da API da ElevenLabs")}</Label>
              <div className="flex flex-col gap-2 sm:flex-row lg:flex-col xl:flex-row">
                <Input
                  id="elevenlabs-chave"
                  type="password"
                  autoComplete="off"
                  value={chave}
                  onChange={(e) => setChave(e.target.value)}
                  placeholder={temChave ? `•••• ${situacao?.elevenlabs_key_last4}` : "sk_…"}
                  disabled={!podeEditar || salvando}
                  className="min-w-0"
                />
                <Button
                  variant="outline"
                  onClick={salvarChave}
                  disabled={!podeEditar || salvando || chave.trim().length < 20}
                  className="shrink-0"
                >
                  {salvando ? t("Salvando…") : t("Salvar chave")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  "A chave precisa da permissão de Agents. Ela fica cifrada; aqui aparecem só os últimos dígitos.",
                )}
              </p>
            </div>
            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <p className="text-sm" role="status">
                {ligada
                  ? t("Ligada. A IA disca pela ElevenLabs.")
                  : temChave
                    ? t("Chave salva. Falta ligar.")
                    : t("Sem chave.")}
              </p>
              <Button
                variant={ligada ? "outline" : "default"}
                onClick={ligar}
                disabled={!podeEditar || !temChave || ligando}
                className="self-start"
              >
                {ligando
                  ? t("Ligando…")
                  : ligada
                    ? t("Atualizar na ElevenLabs")
                    : t("Ligar a ElevenLabs")}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
