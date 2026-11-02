"use client";

/**
 * NAUTILUS (Bloco 3 do pós-virada): o cartão da proposta da IA na barra do topo.
 *
 * A IA só propõe. Este cartão mostra o que vai mudar e faz a chamada à rota da
 * tela quando a pessoa clica em "Confirmar"; depois oferece "Desfazer", que é
 * outra chamada às mesmas rotas. As permissões, o histórico e a idempotência
 * são os da rota: o cartão não tem caminho próprio de escrita.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { chamadaDaProposta, chamadaDeDesfazer, type Chamada, type Proposta } from "@/lib/nautilus/pedido-de-acao";
import { randomId } from "@/lib/random-id";

type Estado = "proposta" | "fazendo" | "feito" | "desfazendo" | "desfeito" | "cancelado";

function chamar(c: Chamada, idempotencyKey: string): Promise<unknown> {
  if (c.metodo === "POST") return apiClient.post(c.caminho, c.corpo, { idempotencyKey });
  if (c.metodo === "PATCH") return apiClient.patch(c.caminho, c.corpo);
  return apiClient.delete(c.caminho, Object.keys(c.corpo).length ? c.corpo : undefined);
}

function mensagemDoErro(err: unknown, t: (s: string) => string): string {
  const msg = (err as { message?: string } | null)?.message;
  return msg && msg.length < 300 ? msg : t("Não deu certo agora. Tente de novo em instantes.");
}

export function PropostaDaIa({ proposta }: { proposta: Proposta }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<Estado>("proposta");
  const [erro, setErro] = useState<string | null>(null);
  const [desfazer, setDesfazer] = useState<Chamada | null>(null);
  // Uma chave por proposta: dois cliques em "Confirmar" fazem uma coisa só.
  const [chave] = useState(randomId);

  const confirmar = async () => {
    setEstado("fazendo");
    setErro(null);
    try {
      const resposta = (await chamar(chamadaDaProposta(proposta), chave)) as { data?: unknown };
      setDesfazer(chamadaDeDesfazer(proposta, resposta?.data, t("Desfeito pela barra da IA")));
      setEstado("feito");
      void queryClient.invalidateQueries();
    } catch (err) {
      setErro(mensagemDoErro(err, t));
      setEstado("proposta");
    }
  };

  const voltar = async () => {
    if (!desfazer) return;
    setEstado("desfazendo");
    setErro(null);
    try {
      await chamar(desfazer, randomId());
      setEstado("desfeito");
      void queryClient.invalidateQueries();
    } catch (err) {
      setErro(mensagemDoErro(err, t));
      setEstado("feito");
    }
  };

  return (
    <div data-proposta-da-ia={proposta.tipo} className="mt-2 rounded-md border border-border bg-surface-elevated p-3">
      <p className="text-sm">{proposta.resumo}</p>
      {erro ? (
        <p role="alert" className="mt-2 text-sm text-error-fg">
          {erro}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {estado === "proposta" || estado === "fazendo" ? (
          <>
            <Button size="sm" onClick={() => void confirmar()} disabled={estado === "fazendo"}>
              {estado === "fazendo" ? t("Fazendo...") : t("Confirmar")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEstado("cancelado")} disabled={estado === "fazendo"}>
              {t("Cancelar")}
            </Button>
          </>
        ) : null}
        {estado === "feito" || estado === "desfazendo" ? (
          <>
            <span className="text-sm font-semibold text-success-fg">{t("Feito.")}</span>
            {desfazer ? (
              <Button size="sm" variant="outline" onClick={() => void voltar()} disabled={estado === "desfazendo"}>
                {estado === "desfazendo" ? t("Desfazendo...") : t("Desfazer")}
              </Button>
            ) : null}
          </>
        ) : null}
        {estado === "desfeito" ? <span className="text-sm text-muted-foreground">{t("Desfeito. Tudo voltou como estava.")}</span> : null}
        {estado === "cancelado" ? <span className="text-sm text-muted-foreground">{t("Cancelado. Nada mudou.")}</span> : null}
      </div>
    </div>
  );
}
