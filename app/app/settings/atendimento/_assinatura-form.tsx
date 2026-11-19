"use client";
/**
 * Assinatura do emissor (#2066): a porta de `settings.assinatura_mensagens`.
 * Sem este cartão o recurso só ligava por SQL. A regra mora em
 * `lib/messaging/assinatura.ts`; a gravação, em `/api/v1/settings/assinatura`.
 */
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api/client";
import { useT } from "@/hooks/i18n/useT";
import { LinhaDeChave } from "./_pecas";

export interface AssinaturaConfig {
  humanos: boolean;
  ia: boolean;
  nome_ia: string;
  /** #3310: a IA assina com o nome de cada agente (desligado = `nome_ia`). */
  por_agente: boolean;
}

export function AssinaturaForm({ initial }: { initial: AssinaturaConfig }) {
  const t = useT();
  const [form, setForm] = useState(initial);
  const [salvo, setSalvo] = useState(initial);
  const [isPending, startTransition] = useTransition();
  const sujo = JSON.stringify(form) !== JSON.stringify(salvo);

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/assinatura", form);
        setSalvo(form);
        toast.success(t("Assinatura salva."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  const opcoes = [
    {
      chave: "humanos" as const,
      titulo: "Assinar as mensagens dos atendentes",
      corpo: "Cada atendente aparece pelo próprio nome, com as iniciais em maiúscula.",
    },
    {
      chave: "ia" as const,
      titulo: "Assinar as mensagens da IA",
      corpo: "A IA aparece pelo nome abaixo, nunca pelo nome de um atendente.",
    },
  ];

  return (
    <form onSubmit={salvar} className="flex flex-col gap-4" data-testid="form-assinatura">
      <Card className="space-y-4 p-4 sm:p-5">
        <div>
          <h3 className="ds-titulo-de-cartao">{t("Quem fala aparece na mensagem?")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t(
              "Ligado, a mensagem que vai ao cliente ganha o nome de quem fala em negrito, na linha de cima. O histórico do CRM guarda o texto como foi escrito. Campanhas, lembretes e integrações por token não assinam.",
            )}
          </p>
        </div>
        {opcoes.map((o) => (
          <LinhaDeChave
            key={o.chave}
            id={`assinatura-${o.chave}`}
            testid={`assinatura-${o.chave}`}
            titulo={t(o.titulo)}
            corpo={t(o.corpo)}
            ligada={form[o.chave]}
            desligada={isPending}
            aoMudar={(ligada) => setForm((f) => ({ ...f, [o.chave]: ligada }))}
          />
        ))}
        <div className="max-w-sm space-y-1">
          <Label htmlFor="assinatura-nome-ia">{t("Nome da IA")}</Label>
          <Input
            id="assinatura-nome-ia"
            value={form.nome_ia}
            maxLength={120}
            disabled={isPending}
            onChange={(e) => setForm((f) => ({ ...f, nome_ia: e.target.value }))}
          />
          <p className="text-xs text-muted-foreground">
            {t("Sem asteriscos nem quebra de linha.")}
          </p>
        </div>
        <LinhaDeChave
          id="assinatura-por_agente"
          testid="assinatura-por_agente"
          titulo={t("Assinar com o nome de cada agente")}
          corpo={t(
            "Ligado, cada mensagem da IA leva o nome do agente que a escreveu, como está no cadastro do agente. O Nome da IA acima fica para a mensagem sem agente.",
          )}
          ligada={form.por_agente}
          desligada={isPending || !form.ia}
          aoMudar={(por_agente) => setForm((f) => ({ ...f, por_agente }))}
        />
        {/* O salvar mora dentro do cartão que ele grava, à direita, atrás de um
            fio (DESIGN §22; revisão de 19/11/2026). Solto entre os cartões ele
            parecia pertencer ao título da seção seguinte. `flex-row-reverse`
            põe o aviso à esquerda do botão sem mudar a ordem do Tab. */}
        <div className="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button type="submit" disabled={isPending || !sujo}>
            {isPending ? t("Salvando…") : t("Salvar assinatura")}
          </Button>
          {sujo ? (
            <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
