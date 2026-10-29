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
    <form onSubmit={salvar} className="flex max-w-3xl flex-col gap-4" data-testid="form-csat">
      <Card className="space-y-4 p-4">
        <div>
          <h2 className="text-sm font-semibold">{t("Pesquisa de satisfação")}</h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Ligada, quando um atendente encerra a conversa o cliente recebe a pergunta e responde com uma nota de 1 a 5. A nota não reabre a conversa e aparece em Desempenho. Cada cliente recebe no máximo uma pesquisa por dia.",
            )}
          </p>
        </div>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            data-testid="csat-ativo"
            checked={form.ativo}
            disabled={isPending}
            onChange={(e) => setForm((f) => ({ ...f, ativo: e.target.checked }))}
            className="mt-1 h-4 w-4 shrink-0 accent-primary"
          />
          <span className="block text-sm font-medium">{t("Enviar a pesquisa ao encerrar a conversa")}</span>
        </label>
        <div className="space-y-1">
          <Label htmlFor="csat-pergunta">{t("Pergunta")}</Label>
          <Textarea
            id="csat-pergunta"
            rows={3}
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
      </Card>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={isPending || !sujo || !form.pergunta.trim() || !form.agradecimento.trim()}>
          {isPending ? t("Salvando…") : t("Salvar pesquisa")}
        </Button>
        {sujo ? <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span> : null}
      </div>
    </form>
  );
}
