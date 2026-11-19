"use client";
/**
 * Nautilus: a pesquisa de satisfação (CSAT), a porta de `settings.csat`.
 * A regra mora em `lib/csat/`; a gravação, em `/api/v1/settings/csat`.
 */
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import { useT } from "@/hooks/i18n/useT";
import type { ConfigCsat } from "@/lib/csat/config";
import { LinhaDeChave } from "./_pecas";

export function CsatForm({ initial }: { initial: ConfigCsat }) {
  const t = useT();
  const [form, setForm] = useState(initial);
  const [salvo, setSalvo] = useState(initial);
  const [isPending, startTransition] = useTransition();
  const sujo = JSON.stringify(form) !== JSON.stringify(salvo);

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/csat", form);
        setSalvo(form);
        toast.success(t("Pesquisa de satisfação salva."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-4" data-testid="form-csat">
      <Card className="space-y-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao">{t("Pesquisa de satisfação")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t(
              "Ligada, quando um atendente encerra a conversa o cliente recebe a pergunta e responde com uma nota de 1 a 5. A nota não reabre a conversa e aparece em Desempenho. Cada cliente recebe no máximo uma pesquisa por dia.",
            )}
          </p>
        </div>
        <LinhaDeChave
          id="csat-ativo"
          testid="csat-ativo"
          titulo={t("Enviar a pesquisa ao encerrar a conversa")}
          ligada={form.ativo}
          desligada={isPending}
          aoMudar={(ativo) => setForm((f) => ({ ...f, ativo }))}
        />
        <div className="space-y-1">
          <Label htmlFor="csat-pergunta">{t("Pergunta")}</Label>
          <Textarea
            id="csat-pergunta"
            // 4 linhas: com 3, o celular cortava a última linha do próprio texto padrão.
            rows={4}
            maxLength={1000}
            value={form.pergunta}
            disabled={isPending}
            onChange={(e) => setForm((f) => ({ ...f, pergunta: e.target.value }))}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="csat-agradecimento">{t("Agradecimento depois da nota")}</Label>
          <Textarea
            id="csat-agradecimento"
            rows={2}
            maxLength={1000}
            value={form.agradecimento}
            disabled={isPending}
            onChange={(e) => setForm((f) => ({ ...f, agradecimento: e.target.value }))}
          />
        </div>
        {/* O salvar mora dentro do cartão que ele grava, à direita, atrás de um
            fio (DESIGN §22; revisão de 19/11/2026). Solto entre os cartões ele
            parecia pertencer ao título da seção seguinte. `flex-row-reverse`
            põe o aviso à esquerda do botão sem mudar a ordem do Tab. */}
        <div className="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button
            type="submit"
            disabled={isPending || !sujo || !form.pergunta.trim() || !form.agradecimento.trim()}
          >
            {isPending ? t("Salvando…") : t("Salvar pesquisa")}
          </Button>
          {sujo ? (
            <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
