"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { DecisaoDaRevisao } from "@/lib/ai/rag/revisao";

export interface TrechoNaTela {
  id: string;
  /** O texto como vai ficar no acervo: já anonimizado. */
  content: string;
  conversation_id: string | null;
  /** Data formatada no servidor, no idioma de quem lê. */
  quando: string;
}

interface Props {
  trechosIniciais: TrechoNaTela[];
  totalInicial: number;
  limite: number;
}

export function RevisaoClient({ trechosIniciais, totalInicial, limite }: Props) {
  const t = useT();
  const router = useRouter();
  const [trechos, setTrechos] = useState(trechosIniciais);
  const [total, setTotal] = useState(totalInicial);
  const [decidindo, setDecidindo] = useState<string | null>(null);

  async function decidir(id: string, decisao: DecisaoDaRevisao) {
    setDecidindo(id);
    try {
      await apiClient.post(`/api/v1/ai/knowledge/revisao/${id}`, { decisao });
      toast.success(
        decisao === "aprovar"
          ? t("Trecho aprovado. O agente passa a usá-lo.")
          : t("Trecho descartado. Ele não volta para o acervo."),
      );
      const restantes = trechos.filter((tr) => tr.id !== id);
      setTrechos(restantes);
      setTotal((n) => Math.max(0, n - 1));
      // A página mostra os mais antigos primeiro; esvaziada, busca os próximos.
      if (restantes.length === 0 && total - 1 > 0) router.refresh();
    } catch (err) {
      showApiError(err);
      // Decidido em outra aba, ou por outra pessoa: a lista certa vem do servidor.
      router.refresh();
    } finally {
      setDecidindo(null);
    }
  }

  if (total === 0) {
    return (
      <div
        className="rounded-lg border border-dashed border-border p-8 text-center"
        data-testid="revisao-vazia"
      >
        <p className="text-sm font-medium">{t("Nada para revisar agora")}</p>
        <p className="mx-auto mt-1 max-w-prose text-sm text-text-muted">
          {t(
            "Quando alguém marcar uma conversa resolvida como exemplo para a IA, os trechos dela aparecem aqui antes de o agente usar.",
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted" data-testid="revisao-total">
        {total} {total === 1 ? t("trecho esperando revisão.") : t("trechos esperando revisão.")}
        {total > trechos.length ? ` ${t("Os mais antigos aparecem primeiro.")}` : null}
      </p>

      {total >= limite ? (
        <p
          className="rounded-lg border border-warning/60 bg-warning-bg p-3 text-sm"
          data-testid="revisao-fila-cheia"
        >
          {t(
            "A fila chegou ao limite. Enquanto ela estiver cheia, o agente não aprende com conversas novas. As conversas marcadas não se perdem: entram quando a fila andar.",
          )}
        </p>
      ) : null}

      <ul className="space-y-4">
        {trechos.map((tr) => (
          <li
            key={tr.id}
            className="rounded-lg border border-border bg-surface p-4"
            data-testid={`revisao-trecho-${tr.id}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
              <span>{tr.quando}</span>
              {tr.conversation_id ? (
                <Link
                  href={`/app/inbox/${tr.conversation_id}`}
                  className="hover:text-foreground focus-visible:underline"
                >
                  {t("Abrir a conversa")}
                </Link>
              ) : null}
            </div>
            <p
              className="mt-2 text-sm break-words whitespace-pre-wrap"
              data-testid={`revisao-texto-${tr.id}`}
            >
              {tr.content}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                onClick={() => decidir(tr.id, "aprovar")}
                disabled={decidindo !== null}
                data-testid={`revisao-aprovar-${tr.id}`}
              >
                {t("Aprovar")}
              </Button>
              <Button
                variant="outline"
                onClick={() => decidir(tr.id, "descartar")}
                disabled={decidindo !== null}
                data-testid={`revisao-descartar-${tr.id}`}
              >
                {t("Descartar")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
