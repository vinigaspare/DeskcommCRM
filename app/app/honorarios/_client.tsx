"use client";
/**
 * Contratos de honorários — o modelo de cobrança do caso.
 *
 * Módulo opcional (ADR-0002): antes de instalado, toda leitura devolve 409
 * `module_not_installed`. A tela não trata isso como erro genérico — mostra o
 * mesmo texto que a rota manda (quem resolve é o administrador da instalação,
 * em Configurações da instalação › Módulos, não quem está nesta tela).
 *
 * Base E: mestre e detalhe. À esquerda o contrato novo e a lista de contratos;
 * à direita o contrato aberto, com as parcelas. No celular, um embaixo do outro.
 * O título da tela e as abas são da casca; a fileira no alto leva de volta ao
 * Faturamento.
 */
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";

import { EmptyState } from "@/components/empty/EmptyState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { ApiError } from "@/lib/api/types";
import { formatCents } from "@/lib/money";
import { FileText, Scales } from "@/lib/ui/icons";

import { CAMPO_DE_ESCOLHA } from "../faturamento/_lancamentos";
import { Parcelas } from "./_parcelas";

type Modelo = "fixo" | "exito" | "misto";

export type Contrato = {
  id: string;
  lead_id: string | null;
  modelo: Modelo;
  valor_fixo_cents: number | null;
  percentual_exito: number | null;
  repasse_advogado_pct: number | null;
  created_at: string;
};

function rotuloDoModelo(modelo: Modelo, t: (s: string) => string): string {
  if (modelo === "fixo") return t("Fixo");
  if (modelo === "exito") return t("Êxito");
  return t("Misto");
}

function resumoDoValor(c: Contrato, t: (s: string) => string): string {
  const partes: string[] = [];
  if (c.valor_fixo_cents != null) partes.push(formatCents(c.valor_fixo_cents, "BRL"));
  if (c.percentual_exito != null) partes.push(`${c.percentual_exito}% ${t("de êxito")}`);
  return partes.join(" + ") || "—";
}

export function Honorarios({
  podeGerenciar,
  fileira,
}: {
  podeGerenciar: boolean;
  /** A fileira de links entre Faturamento e Honorários, desenhada no servidor. */
  fileira?: ReactNode;
}) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const qc = useQueryClient();
  const [selecionado, setSelecionado] = useState<string | null>(null);

  const contratos = useQuery({
    queryKey: ["honorarios", "contratos"],
    queryFn: async () =>
      (await apiClient.get<{ data: Contrato[] }>("/api/v1/honorarios/contratos")).data,
    retry: false,
  });

  const criar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.post<{ data: Contrato }>("/api/v1/honorarios/contratos", corpo),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["honorarios", "contratos"] });
      setSelecionado(res.data.id);
    },
    onError: showApiError,
  });

  const naoInstalado =
    contratos.error instanceof ApiError && contratos.error.code === "module_not_installed";

  if (naoInstalado) {
    return (
      <div className="flex flex-col gap-4">
        {fileira}
        <Card className="p-4 text-[15px] text-muted-foreground sm:p-5 lg:text-sm" role="status">
          {(contratos.error as ApiError).message}
        </Card>
      </div>
    );
  }

  if (contratos.isError) {
    return (
      <div className="flex flex-col gap-4">
        {fileira}
        <Card role="alert" className="px-4 py-8 text-center">
          <p className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Não foi possível carregar os contratos.")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void contratos.refetch()}
          >
            {t("Tentar de novo")}
          </Button>
        </Card>
      </div>
    );
  }

  const lista = contratos.data ?? [];
  const aberto = lista.find((c) => c.id === selecionado);

  return (
    <div className="flex flex-col gap-4">
      {fileira}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {podeGerenciar ? (
            <FormularioDeContrato
              criando={criar.isPending}
              onCriar={(corpo) => criar.mutate(corpo)}
            />
          ) : null}

          <Card className="min-w-0 p-4 sm:p-5">
            <h2 className="ds-titulo-de-cartao text-foreground">{t("Contratos")}</h2>
            {contratos.isPending ? (
              <div className="mt-4 flex flex-col gap-3" aria-busy>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : lista.length === 0 ? (
              <EmptyState
                icon={Scales}
                headline="Nenhum contrato ainda."
                subcopy={
                  podeGerenciar
                    ? "Crie o primeiro no formulário de contrato novo."
                    : "Quando a gestão criar um contrato, ele aparece aqui."
                }
              />
            ) : (
              <div className="-mx-3 mt-2">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>{t("Modelo")}</TableHead>
                      <TableHead>{t("Valor")}</TableHead>
                      <TableHead numerico>{t("Criado em")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lista.map((c) => (
                      <TableRow
                        key={c.id}
                        className="cursor-pointer"
                        data-state={selecionado === c.id ? "selected" : undefined}
                        onClick={() => setSelecionado(c.id)}
                        data-testid={`contrato-${c.id}`}
                      >
                        <TableCell>
                          {/* O botão dá à linha foco e teclado; o clique sobe para a linha. */}
                          <button
                            type="button"
                            aria-pressed={selecionado === c.id}
                            className="inline-flex min-h-11 items-center rounded-md font-semibold text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-8"
                          >
                            {rotuloDoModelo(c.modelo, t)}
                          </button>
                        </TableCell>
                        <TableCell className="tabular-nums">{resumoDoValor(c, t)}</TableCell>
                        <TableCell
                          numerico
                          className="text-[13px] whitespace-nowrap text-muted-foreground"
                        >
                          {new Date(c.created_at).toLocaleDateString(tagDoIdioma)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
        </div>

        {selecionado ? (
          <Parcelas
            contratoId={selecionado}
            podeGerenciar={podeGerenciar}
            contrato={
              aberto
                ? { modelo: rotuloDoModelo(aberto.modelo, t), valor: resumoDoValor(aberto, t) }
                : undefined
            }
          />
        ) : (
          <Card className="min-w-0 max-lg:hidden">
            <EmptyState
              icon={FileText}
              headline="Escolha um contrato"
              subcopy="As parcelas do contrato escolhido aparecem aqui."
            />
          </Card>
        )}
      </div>
    </div>
  );
}

const ROTULO_DO_CAMPO = "flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-foreground";

function FormularioDeContrato({
  criando,
  onCriar,
}: {
  criando: boolean;
  onCriar: (corpo: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [leadId, setLeadId] = useState("");
  const [modelo, setModelo] = useState<Modelo>("fixo");
  const [valorFixo, setValorFixo] = useState("");
  const [percentual, setPercentual] = useState("");
  const [repasse, setRepasse] = useState("");

  const precisaFixo = modelo === "fixo" || modelo === "misto";
  const precisaExito = modelo === "exito" || modelo === "misto";
  const valorFixoCents = valorFixo ? Math.round(Number(valorFixo.replace(",", ".")) * 100) : null;
  const percentualExito = percentual ? Number(percentual.replace(",", ".")) : null;

  const pode =
    !criando &&
    (!precisaFixo || (valorFixoCents !== null && valorFixoCents > 0)) &&
    (!precisaExito || (percentualExito !== null && percentualExito > 0));

  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="ds-titulo-de-cartao text-foreground">{t("Novo contrato")}</h2>
      <form
        className="mt-3 grid grid-cols-2 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!pode) return;
          onCriar({
            lead_id: leadId.trim() || null,
            modelo,
            valor_fixo_cents: precisaFixo ? valorFixoCents : null,
            percentual_exito: precisaExito ? percentualExito : null,
            repasse_advogado_pct: repasse ? Number(repasse.replace(",", ".")) : null,
          });
          setLeadId("");
          setValorFixo("");
          setPercentual("");
          setRepasse("");
        }}
      >
        <label className={`${ROTULO_DO_CAMPO} col-span-2`}>
          {t("Modelo")}
          <select
            value={modelo}
            data-testid="contrato-modelo"
            onChange={(e) => setModelo(e.target.value as Modelo)}
            className={CAMPO_DE_ESCOLHA}
          >
            <option value="fixo">{t("Fixo")}</option>
            <option value="exito">{t("Êxito")}</option>
            <option value="misto">{t("Misto")}</option>
          </select>
        </label>

        {precisaFixo ? (
          <label className={ROTULO_DO_CAMPO}>
            {t("Valor fixo")}
            <Input
              value={valorFixo}
              inputMode="decimal"
              placeholder="0,00"
              data-testid="contrato-valor-fixo"
              onChange={(e) => setValorFixo(e.target.value)}
            />
          </label>
        ) : null}

        {precisaExito ? (
          <label className={ROTULO_DO_CAMPO}>
            {t("% de êxito")}
            <Input
              value={percentual}
              inputMode="decimal"
              placeholder="10"
              data-testid="contrato-percentual-exito"
              onChange={(e) => setPercentual(e.target.value)}
            />
          </label>
        ) : null}

        <label className={ROTULO_DO_CAMPO}>
          {t("Repasse ao advogado (%)")}
          <Input
            value={repasse}
            inputMode="decimal"
            placeholder={t("opcional")}
            data-testid="contrato-repasse"
            onChange={(e) => setRepasse(e.target.value)}
          />
        </label>

        <label className={`${ROTULO_DO_CAMPO} col-span-2`}>
          {t("ID do lead (opcional)")}
          <Input
            value={leadId}
            placeholder={t("cole o ID do lead")}
            data-testid="contrato-lead-id"
            onChange={(e) => setLeadId(e.target.value)}
          />
        </label>

        <Button type="submit" disabled={!pode} className="col-span-2" data-testid="criar-contrato">
          {t("Criar contrato")}
        </Button>
      </form>
    </Card>
  );
}
