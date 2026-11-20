"use client";
/**
 * ATENDIMENTOS QUE ACONTECERAM E FICARAM SEM COMANDA.
 *
 * No sistema de origem, um agente externo disparava isto às 20h — e a medição
 * mostrou que era a única das 22 capacidades dele realmente viva. Aqui ela é uma
 * lista que alguém confere e fatura, que é o que ela sempre deveria ter sido.
 *
 * ⚠️ NADA VEM MARCADO. Faturar é irreversível (o desfazer é estorno, um por um),
 * e uma lista pré-marcada transforma "conferir" em "clicar em faturar". Quem
 * confere marca.
 *
 * ⚠️ O ATENDIMENTO SEM PREÇO APARECE, mas não pode ser marcado. Escondê-lo faria
 * o atendimento sumir das duas telas — não estaria aqui nem viraria comanda —, e
 * ninguém descobriria que ele existe. Aparecendo com o aviso, a pessoa sabe que
 * precisa abrir a comanda à mão ou pôr preço no serviço.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { useT } from "@/hooks/i18n/useT";
import { formatCents, formatSomaPorMoeda, somaPorMoeda } from "@/lib/money";

export type Pendente = {
  appointment_id: string;
  title: string;
  starts_at: string;
  contact_id: string | null;
  service_name: string | null;
  suggested_price_cents: number | null;
  /**
   * A moeda do preço sugerido (#1531).
   *
   * Hoje a rota de pendentes NÃO devolve moeda: `calendar_event_types` não tem
   * coluna de moeda (0358) e todo preço nasce na da organização, então a linha
   * vem sem `currency` e a tela usa `moeda` (a da organização). O campo existe
   * porque é o contrato que impede a tela de somar dois centavos de moedas
   * diferentes no dia em que ele passar a chegar — somar sem olhar é
   * justamente o defeito da issue.
   */
  currency?: string | null;
};

export type FormaDePagamento = { id: string; name: string; account_id: string | null };

export function AtendimentosSemComanda({
  pendentes,
  formas,
  moeda,
  podeLancar,
  pendenteDeEnvio,
  onFaturar,
}: {
  pendentes: Pendente[];
  formas: FormaDePagamento[];
  /**
   * A moeda da organização (#1531): é a de TODO preço sugerido de hoje
   * (`calendar_event_types` não tem coluna de moeda — 0358) e a régua do
   * total. Nada aqui escreve `"BRL"` em duro: uma organização em euro vivia
   * mostrando `R$` no balcão por causa dessa string.
   */
  moeda: string;
  podeLancar: boolean;
  pendenteDeEnvio: boolean;
  onFaturar: (corpo: { appointment_ids: string[]; payment_method_id: string }) => void;
}) {
  const t = useT();
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [formaId, setFormaId] = useState("");

  if (pendentes.length === 0) return null;

  const alternar = (id: string) => {
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });
  };

  const faturaveis = pendentes.filter((p) => p.suggested_price_cents !== null);
  const marcadosComPreco = pendentes.filter(
    (p) => marcados.has(p.appointment_id) && p.suggested_price_cents !== null,
  );
  // SOMA POR MOEDA (#1531): R$ 5.000,00 mais 5.000,00 € não são 10.000 de
  // nada. Cada moeda no seu balde, lado a lado, sem conversão — com uma moeda
  // só o texto é exatamente o de antes.
  const total = somaPorMoeda(
    marcadosComPreco,
    (p) => p.suggested_price_cents,
    (p) => p.currency ?? moeda,
  );

  const escolhida = formas.find((f) => f.id === formaId);

  // Base E: a lista mora na gaveta que a faixa de aviso do balcão abre
  // (`_client.tsx`). O título e a frase de apoio são da gaveta; aqui ficam as
  // linhas para marcar e a forma de pagamento do lote.
  return (
    <section aria-label={t("Atendimentos sem comanda")} className="flex flex-col gap-3 py-2">
      <ul className="flex flex-col">
        {pendentes.map((p) => {
          const semPreco = p.suggested_price_cents === null;
          return (
            <li key={p.appointment_id} className="border-b border-border last:border-b-0">
              <label className="flex min-h-11 items-center gap-3 py-2 text-[15px] lg:text-sm">
                <input
                  type="checkbox"
                  checked={marcados.has(p.appointment_id)}
                  disabled={semPreco || !podeLancar}
                  onChange={() => alternar(p.appointment_id)}
                  data-testid={`pendente-${p.appointment_id}`}
                  className="size-4 shrink-0 rounded-sm border-border accent-accent disabled:opacity-40"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-foreground">
                    {p.service_name ?? p.title}
                  </span>
                  <span className="block text-[13px] text-muted-foreground">
                    {new Date(p.starts_at).toLocaleDateString()}
                  </span>
                </span>
                {semPreco ? (
                  <span className="shrink-0 text-xs text-error-fg">
                    {t("sem preço no serviço")}
                  </span>
                ) : (
                  <span className="shrink-0 text-foreground tabular-nums">
                    {formatCents(p.suggested_price_cents ?? 0, p.currency ?? moeda)}
                  </span>
                )}
              </label>
            </li>
          );
        })}
      </ul>

      {podeLancar && faturaveis.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5" data-testid="forma-do-lote">
            <span className="text-[13px] font-medium text-foreground">
              {t("Forma de pagamento")}
            </span>
            <ControleSegmentado
              rotulo={t("Forma de pagamento")}
              valor={formaId}
              onMudar={setFormaId}
              opcoes={formas.map((f) => ({ id: f.id, rotulo: f.name }))}
              className="self-start"
            />
          </div>

          {/*
            O mesmo aviso do fechamento avulso, e pela mesma razão — só que aqui
            ele evita um erro multiplicado por trinta.
          */}
          {escolhida && !escolhida.account_id ? (
            <p className="rounded-lg bg-error-bg px-3 py-2 text-[13px] leading-snug text-error-fg">
              {t(
                "Esta forma de pagamento ainda não tem conta de destino. Defina em Configurações › Financeiro.",
              )}
            </p>
          ) : null}

          <Button
            className="self-end"
            disabled={marcados.size === 0 || !formaId || pendenteDeEnvio}
            data-testid="faturar-lote"
            onClick={() =>
              onFaturar({
                appointment_ids: [...marcados],
                payment_method_id: formaId,
              })
            }
          >
            {t("Faturar")}{" "}
            {total.size > 0
              ? `(${formatSomaPorMoeda(total, formatCents, { primeira: moeda })})`
              : ""}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
