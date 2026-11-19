"use client";
/**
 * Parcelas de um contrato de honorários — o calendário de pagamento.
 *
 * Pagar NÃO cria uma tabela de "pagamento" própria do módulo (DIRC "integrar"):
 * a rota cria um `financial_entries` do caixa núcleo e liga por
 * `financial_entry_id`. Por isso pagar pede uma CONTA, a mesma lista do
 * catálogo financeiro usada em Faturamento.
 *
 * Base E: o cartão do contrato aberto. No alto, o modelo e o valor do contrato
 * e quantas parcelas já foram pagas (contagem das linhas que a rota devolve,
 * sem paginação). Depois a parcela nova, a conta do pagamento e a tabela.
 */
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useMoedaDaOrgAtiva } from "@/hooks/auth/AuthProvider";
import { EmptyState } from "@/components/empty/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BarraDeProgresso } from "@/components/ui/progresso";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { MOEDA_PADRAO, formatCents, parseReaisToCents } from "@/lib/money";
import { randomId } from "@/lib/random-id";
import { Receipt } from "@/lib/ui/icons";

import { CAMPO_DE_ESCOLHA } from "../faturamento/_lancamentos";

type Parcela = {
  id: string;
  contrato_id: string;
  numero: number;
  vencimento: string;
  valor_cents: number;
  financial_entry_id: string | null;
  status: "pendente" | "pago";
};

type Conta = { id: string; name: string };

const ROTULO_DO_CAMPO = "flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-foreground";

export function Parcelas({
  contratoId,
  podeGerenciar,
  contrato,
}: {
  contratoId: string;
  podeGerenciar: boolean;
  /** O modelo e o valor do contrato aberto, já escritos, para o alto do cartão. */
  contrato?: { modelo: string; valor: string };
}) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const qc = useQueryClient();
  const [contaId, setContaId] = useState("");

  const parcelas = useQuery({
    queryKey: ["honorarios", "parcelas", contratoId],
    queryFn: async () =>
      (
        await apiClient.get<{ data: Parcela[] }>(
          `/api/v1/honorarios/contratos/${contratoId}/parcelas`,
        )
      ).data,
  });

  const contas = useQuery({
    queryKey: ["financeiro", "catalogo", "contas"],
    queryFn: async () =>
      (await apiClient.get<{ data: Conta[] }>("/api/v1/financeiro/catalogo/contas")).data,
    enabled: podeGerenciar,
  });

  const recarregar = () =>
    qc.invalidateQueries({ queryKey: ["honorarios", "parcelas", contratoId] });

  const criar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.post(`/api/v1/honorarios/contratos/${contratoId}/parcelas`, corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  // Uma chave por (parcela, conta) enquanto o pagamento não termina: o segundo
  // clique, ou o retry depois de a rede cair, leva a MESMA chave e o servidor
  // devolve o recibo do primeiro em vez de lançar de novo no caixa.
  const chavesDoPagamento = useRef(new Map<string, string>());
  const chaveDoPagamento = (id: string) => {
    const alvo = `${id}:${contaId}`;
    let chave = chavesDoPagamento.current.get(alvo);
    if (!chave) {
      chave = randomId();
      chavesDoPagamento.current.set(alvo, chave);
    }
    return chave;
  };

  const pagar = useMutation({
    mutationFn: (id: string) =>
      apiClient.post(
        `/api/v1/honorarios/parcelas/${id}/pagar`,
        { account_id: contaId },
        { idempotencyKey: chaveDoPagamento(id) },
      ),
    onSuccess: (_resposta, id) => {
      chavesDoPagamento.current.delete(`${id}:${contaId}`);
      return recarregar();
    },
    onError: showApiError,
  });

  const lista = parcelas.data ?? [];
  const proximoNumero = lista.reduce((max, p) => Math.max(max, p.numero), 0) + 1;
  const pagas = lista.filter((p) => p.status === "pago").length;

  return (
    <Card className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="ds-titulo-de-cartao text-foreground">{t("Parcelas")}</h2>
          {contrato ? (
            <p className="mt-1 text-[15px] text-muted-foreground lg:text-sm">
              {contrato.modelo} · <span className="tabular-nums">{contrato.valor}</span>
            </p>
          ) : null}
        </div>
        {/* A altura fica reservada enquanto as parcelas não chegam. */}
        <div className="flex min-h-9 flex-col justify-center gap-1.5">
          {parcelas.isPending ? (
            <Skeleton className="h-2.5 w-full rounded-full" />
          ) : lista.length > 0 ? (
            <>
              <p className="text-[13px] text-muted-foreground" data-testid="parcelas-pagas">
                <span className="tabular-nums">
                  {pagas}/{lista.length}
                </span>{" "}
                {t("parcelas pagas")}
              </p>
              <BarraDeProgresso
                rotulo={t("parcelas pagas")}
                valor={pagas}
                maximo={lista.length}
                tom={pagas === lista.length ? "sucesso" : "destaque"}
              />
            </>
          ) : null}
        </div>
      </div>

      {podeGerenciar ? (
        <FormularioDeParcela
          proximoNumero={proximoNumero}
          criando={criar.isPending}
          onCriar={(corpo) => criar.mutate(corpo)}
        />
      ) : null}

      {podeGerenciar ? (
        <label className={`${ROTULO_DO_CAMPO} sm:max-w-xs`}>
          {t("Conta para receber o pagamento")}
          <select
            value={contaId}
            data-testid="parcela-conta"
            onChange={(e) => setContaId(e.target.value)}
            className={CAMPO_DE_ESCOLHA}
          >
            <option value="">{t("Escolha")}</option>
            {(contas.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {parcelas.isPending ? (
        <div className="flex flex-col gap-3" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : parcelas.isError ? (
        <div role="alert" className="py-8 text-center">
          <p className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Não foi possível carregar as parcelas.")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void parcelas.refetch()}
          >
            {t("Tentar de novo")}
          </Button>
        </div>
      ) : lista.length === 0 ? (
        <EmptyState
          icon={Receipt}
          headline="Nenhuma parcela ainda."
          subcopy={
            podeGerenciar
              ? "Adicione a primeira parcela com o número, o vencimento e o valor."
              : "Quando a gestão adicionar parcelas, elas aparecem aqui."
          }
        />
      ) : (
        <div className="-mx-3">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t("Parcela")}</TableHead>
                <TableHead>{t("Vencimento")}</TableHead>
                <TableHead numerico>{t("Valor")}</TableHead>
                <TableHead>{t("Situação")}</TableHead>
                <TableHead className="w-24">
                  <span className="sr-only">{t("Ações")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lista.map((p) => (
                <TableRow key={p.id} data-testid={`parcela-${p.id}`}>
                  <TableCell className="text-muted-foreground tabular-nums">#{p.numero}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {new Date(p.vencimento).toLocaleDateString(tagDoIdioma)}
                  </TableCell>
                  <TableCell numerico className="whitespace-nowrap">
                    {formatCents(p.valor_cents, "BRL")}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={p.status === "pago" ? "success" : "info"}
                      className="whitespace-nowrap"
                    >
                      {p.status === "pago" ? t("pago") : t("pendente")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {podeGerenciar && p.status === "pendente" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!contaId || pagar.isPending}
                        onClick={() => pagar.mutate(p.id)}
                        data-testid={`pagar-parcela-${p.id}`}
                      >
                        {t("Pagar")}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
  );
}

function FormularioDeParcela({
  proximoNumero,
  criando,
  onCriar,
}: {
  proximoNumero: number;
  criando: boolean;
  onCriar: (corpo: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [numero, setNumero] = useState(String(proximoNumero));
  const [vencimento, setVencimento] = useState("");
  const [valor, setValor] = useState("");

  // A moeda da organização é a régua do valor digitado (#3367): em dólar `1,300`
  // é mil e trezentos. A parcela não tem coluna de moeda, e a tabela de parcelas
  // ainda a exibe em BRL (ver #3379). O leitor de sessão é a mesma
  // coluna (`organizations.currency`) que `moedaDaOrganizacao` lê no servidor —
  // a mesma do preço sugerido que vem da agenda.
  const moeda = useMoedaDaOrgAtiva() ?? MOEDA_PADRAO;
  const cents = parseReaisToCents(valor, moeda);
  const pode = !criando && Number(numero) > 0 && vencimento !== "" && cents !== null;

  return (
    <form
      className="grid grid-cols-2 items-end gap-3 border-b border-border pb-4 sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pode) return;
        onCriar({ numero: Number(numero), vencimento, valor_cents: cents });
        setNumero(String(proximoNumero + 1));
        setVencimento("");
        setValor("");
      }}
    >
      <label className={ROTULO_DO_CAMPO}>
        {t("Número")}
        <Input
          value={numero}
          type="number"
          min={1}
          data-testid="parcela-numero"
          onChange={(e) => setNumero(e.target.value)}
        />
      </label>

      <label className={ROTULO_DO_CAMPO}>
        {t("Vencimento")}
        <Input
          type="date"
          value={vencimento}
          data-testid="parcela-vencimento"
          onChange={(e) => setVencimento(e.target.value)}
        />
      </label>

      <label className={ROTULO_DO_CAMPO}>
        {t("Valor")}
        <Input
          value={valor}
          inputMode="decimal"
          placeholder="0,00"
          data-testid="parcela-valor"
          onChange={(e) => setValor(e.target.value)}
        />
      </label>

      <Button
        type="submit"
        disabled={!pode}
        className="max-sm:col-span-2"
        data-testid="criar-parcela"
      >
        {t("Adicionar parcela")}
      </Button>
    </form>
  );
}
