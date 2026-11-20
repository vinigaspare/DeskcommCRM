"use client";
/**
 * O extrato do período: os lançamentos, um grupo por dia.
 *
 * Até a rota existir, `financial_entries` só nascia da finalização de comanda, e
 * o cartão "Saiu" do relatório logo acima era zero para sempre: não havia como
 * registrar aluguel, material ou salário. Metade do financeiro existia.
 *
 * ⚠️ O BOTÃO DE APAGAR SÓ APARECE EM LANÇAMENTO PENDENTE E MANUAL, e isso
 * espelha a rota de propósito. Pago é história, e o que veio de comanda pertence
 * à comanda — mostrar o botão e deixar a recusa para o servidor ensinaria a
 * pessoa a tentar o que nunca vai funcionar.
 *
 * Base E: o extrato é um cartão com as linhas agrupadas pelo dia do lançamento
 * (a rota já devolve do mais novo para o mais velho; aqui só se separa por
 * `entry_date`, sem conta nenhuma). O formulário de lançamento novo mora numa
 * gaveta, aberta pelo botão "Lançamento" do cabeçalho da casca.
 *
 * As linhas continuam `<tr>`: `tests/e2e/comercial-no-celular.spec.ts` mede os
 * botões Pagar e × dentro da linha, que no celular vira `flex`.
 */
import { useState } from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { ListaAgrupada } from "@/components/ui/lista-agrupada";
import { Switch } from "@/components/ui/switch";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { diaDeHojeLocal } from "@/lib/ai/pacing-knobs";
import { formatCents, parseReaisToCents } from "@/lib/money";
import { Plus, Receipt } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

export type Lancamento = {
  id: string;
  direction: "in" | "out";
  amount_cents: number;
  /** A moeda da própria linha: o valor é escrito nela, nunca numa moeda fixa (#1531). */
  currency: string;
  description: string | null;
  entry_date: string;
  status: "pending" | "paid";
  origin: string;
};

export type Conta = { id: string; name: string };

type Filtro = "todos" | "entradas" | "saidas";

/** O campo de escolha nativo, no desenho do `Input` da fundação. */
export const CAMPO_DE_ESCOLHA =
  "h-10 min-h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-text transition-[border-color,box-shadow] duration-fast ease-out hover:border-neutral-400 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:text-[15px] lg:min-h-0";

/**
 * O dia de HOJE no calendário de quem usa a tela (#2935) — a data que o campo
 * "data" do lançamento novo recebe. `toISOString()` dava o dia UTC, e depois das
 * 21h em Brasília o lançamento nascia com a data de AMANHÃ.
 */
export const hoje = () => diaDeHojeLocal();

/**
 * Separa os lançamentos por dia, na ordem em que vieram. Não soma nem conta:
 * só põe junto o que tem a mesma `entry_date`.
 */
export function agruparPorDia(lancamentos: Lancamento[]): Array<[string, Lancamento[]]> {
  const grupos = new Map<string, Lancamento[]>();
  for (const l of lancamentos) {
    const dia = l.entry_date.slice(0, 10);
    const grupo = grupos.get(dia);
    if (grupo) grupo.push(l);
    else grupos.set(dia, [l]);
  }
  return [...grupos.entries()];
}

/**
 * "sábado, 14 de novembro de 2026". A data é montada pelas partes do dia, no
 * calendário local: `new Date("2026-11-14")` é meia-noite UTC e, no Brasil,
 * cairia no dia 13.
 */
function nomeDoDia(dia: string, tag: string): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  if (!ano || !mes || !d) return dia;
  return new Date(ano, mes - 1, d).toLocaleDateString(tag, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function ListaDeLancamentos({
  lancamentos,
  contas,
  moeda,
  podeLancar,
  carregando = false,
  falhou = false,
  onTentarDeNovo,
  onCriar,
  onPagar,
  onRemover,
  className,
}: {
  lancamentos: Lancamento[];
  contas: Conta[];
  /**
   * A moeda em que o valor é digitado (#3367): a da organização, que é a régua
   * do valor digitado. A `currency` gravada no lançamento manual ainda nasce no
   * padrão do banco, BRL (ver #3379). As linhas JÁ GRAVADAS seguem a `currency`
   * da própria linha (#1531); esta é só a régua de quem está escrevendo agora.
   */
  moeda: string;
  podeLancar: boolean;
  /** A lista ainda não chegou: esqueleto no lugar das linhas. */
  carregando?: boolean;
  /** A leitura da lista falhou. */
  falhou?: boolean;
  onTentarDeNovo?: () => void;
  onCriar: (corpo: Record<string, unknown>) => void;
  onPagar: (id: string) => void;
  onRemover: (id: string) => void;
  className?: string;
}) {
  const t = useT();
  const tag = useTagDeIdioma();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [lancando, setLancando] = useState(false);

  const visiveis =
    filtro === "todos"
      ? lancamentos
      : lancamentos.filter((l) =>
          filtro === "entradas" ? l.direction === "in" : l.direction === "out",
        );
  const dias = agruparPorDia(visiveis);

  return (
    <Card className={cn("flex min-w-0 flex-col", className)}>
      {podeLancar ? (
        <NoCabecalho>
          <Button
            onClick={() => setLancando(true)}
            aria-label={t("Novo lançamento")}
            className="max-md:w-11 max-md:px-0"
            data-testid="novo-lancamento"
          >
            <Plus weight="bold" aria-hidden />
            <span className="max-md:sr-only">{t("Lançamento")}</span>
          </Button>
        </NoCabecalho>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-4 pb-3 sm:px-5 sm:pt-5">
        <h2 className="ds-titulo-de-cartao text-foreground">{t("Lançamentos do período")}</h2>
        <ControleSegmentado
          rotulo={t("Filtrar lançamentos")}
          valor={filtro}
          onMudar={setFiltro}
          opcoes={[
            { id: "todos", rotulo: t("Todos") },
            { id: "entradas", rotulo: t("Entradas") },
            { id: "saidas", rotulo: t("Saídas") },
          ]}
        />
      </div>

      {carregando ? (
        <ListaAgrupada carregando semCartao linhasNoEsqueleto={5} />
      ) : falhou ? (
        <div role="alert" className="px-4 py-10 text-center">
          <p className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Não foi possível carregar os lançamentos.")}
          </p>
          {onTentarDeNovo ? (
            <Button variant="outline" size="sm" className="mt-3" onClick={onTentarDeNovo}>
              {t("Tentar de novo")}
            </Button>
          ) : null}
        </div>
      ) : lancamentos.length === 0 ? (
        <EmptyState
          icon={Receipt}
          headline="Nenhum lançamento no período."
          subcopy="Aluguel, material e outras entradas e saídas que não vieram de comanda aparecem aqui."
          primary={
            podeLancar
              ? { label: t("Novo lançamento"), onClick: () => setLancando(true) }
              : undefined
          }
        />
      ) : dias.length === 0 ? (
        <p className="px-4 py-10 text-center text-[15px] text-muted-foreground lg:text-sm">
          {t("Nenhum lançamento neste filtro.")}
        </p>
      ) : (
        // Uma borda esquerda só: o título do cartão, o dia e o texto das linhas
        // começam todos a 20px da borda (8px aqui + 12px de cada um). Antes o dia
        // era uma pílula cinza a 12px, o texto dela a 24px e o título a 20px.
        <div className="flex flex-col gap-1 px-2 pb-2 sm:px-3 sm:pb-3 md:px-2">
          {dias.map(([dia, linhas]) => (
            <section key={dia} aria-label={nomeDoDia(dia, tag)}>
              <h3 className="px-3 pt-3 pb-1 text-xs font-semibold text-muted-foreground first-letter:uppercase">
                {nomeDoDia(dia, tag)}
              </h3>
              <table className="w-full text-[15px] max-md:block lg:text-sm">
                <tbody className="max-md:block">
                  {linhas.map((l) => (
                    <tr
                      key={l.id}
                      className="border-b border-border last:border-b-0 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:px-2 max-md:py-2"
                    >
                      {/* A descrição ocupa o que sobra e o valor encosta à direita
                          (DESIGN.md 6, regra 7), depois do selo. Antes o valor
                          ficava no meio da linha. */}
                      <td className="py-3 max-md:order-first max-md:basis-full max-md:py-1 md:w-full md:px-3">
                        <span className="font-medium text-foreground">{l.description ?? "—"}</span>
                        {l.origin !== "manual" ? (
                          <span className="ml-2 text-[13px] text-muted-foreground">
                            {t("de comanda")}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 text-right max-md:py-1 md:px-3">
                        <Badge
                          variant={l.status === "paid" ? "success" : "warning"}
                          className="whitespace-nowrap"
                        >
                          {/* "Recebido", não "Pago": "Pago" também é nome de etapa de funil (o
                              vocabulário do e-commerce), e como chave do
                              dicionário fazia o nome da etapa parecer texto sem
                              tradução na tela em espanhol. */}
                          {l.status === "paid" ? t("Recebido") : t("Pendente")}
                        </Badge>
                      </td>
                      <td
                        className={cn(
                          "py-3 text-right font-semibold whitespace-nowrap tabular-nums max-md:ml-auto max-md:py-1 md:px-3",
                          l.direction === "in" ? "text-success-fg" : "text-muted-foreground",
                        )}
                      >
                        {l.direction === "out" ? "-" : "+"}
                        {formatCents(l.amount_cents, l.currency)}
                      </td>
                      <td className="py-1 text-right whitespace-nowrap md:px-3">
                        {podeLancar && l.status === "pending" ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onPagar(l.id)}
                              className="rounded-full text-[13px] font-semibold text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center"
                              data-testid={`pagar-${l.id}`}
                            >
                              {t("Pagar")}
                            </button>
                            {l.origin === "manual" ? (
                              <button
                                type="button"
                                aria-label={t("Remover lançamento")}
                                onClick={() => onRemover(l.id)}
                                className="ml-2 rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:inline-flex max-md:min-h-11 max-md:min-w-11 max-md:items-center max-md:justify-center"
                              >
                                ×
                              </button>
                            ) : null}
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}

      {podeLancar ? (
        <GavetaDeLancamento
          aberta={lancando}
          onAbrir={setLancando}
          contas={contas}
          moeda={moeda}
          onCriar={onCriar}
        />
      ) : null}
    </Card>
  );
}

/**
 * O lançamento novo, na gaveta (folha que sobe de baixo no celular).
 *
 * A validação e o corpo enviado são os de sempre. Depois de lançar, a gaveta
 * continua aberta com descrição e valor limpos, como o formulário em linha
 * fazia: quem lança o aluguel costuma lançar a luz em seguida.
 */
function GavetaDeLancamento({
  aberta,
  onAbrir,
  contas,
  moeda,
  onCriar,
}: {
  aberta: boolean;
  onAbrir: (aberta: boolean) => void;
  contas: Conta[];
  moeda: string;
  onCriar: (corpo: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [direcao, setDirecao] = useState<"in" | "out">("out");
  const [contaId, setContaId] = useState("");
  const [data, setData] = useState(hoje);
  const [jaPago, setJaPago] = useState(true);

  // Digitado na moeda da organização, viram centavos aqui (#3367): em dólar
  // `1,300` é mil e trezentos, e em real continua um e trinta. `parseReaisToCents`
  // devolve null no que não é dinheiro, e o botão fica desabilitado — em vez de
  // mandar NaN para uma rota que escreve no extrato.
  const cents = parseReaisToCents(valor, moeda);
  const pode = descricao.trim().length > 0 && cents !== null && contaId !== "";

  return (
    <Drawer open={aberta} onOpenChange={onAbrir}>
      <DrawerContent titulo={t("Novo lançamento")}>
        <form
          className="flex flex-col gap-4 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pode) return;
            onCriar({
              account_id: contaId,
              direction: direcao,
              amount_cents: cents,
              description: descricao.trim(),
              entry_date: data,
              status: jaPago ? "paid" : "pending",
            });
            setDescricao("");
            setValor("");
          }}
        >
          <div data-testid="lancamento-direcao" data-valor={direcao}>
            <ControleSegmentado
              rotulo={t("Tipo")}
              valor={direcao}
              onMudar={setDirecao}
              opcoes={[
                { id: "in", rotulo: t("Entrada") },
                { id: "out", rotulo: t("Saída") },
              ]}
              className="flex w-full [&>button]:flex-1 [&>button]:justify-center"
            />
          </div>

          <label className="flex flex-col gap-1.5 text-[13px] font-medium text-foreground">
            {t("Descrição")}
            <Input
              value={descricao}
              data-testid="lancamento-descricao"
              onChange={(e) => setDescricao(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[13px] font-medium text-foreground">
            {t("Valor")}
            <Input
              value={valor}
              inputMode="decimal"
              placeholder="0,00"
              data-testid="lancamento-valor"
              onChange={(e) => setValor(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[13px] font-medium text-foreground">
            {t("Conta")}
            <select
              value={contaId}
              data-testid="lancamento-conta"
              onChange={(e) => setContaId(e.target.value)}
              className={CAMPO_DE_ESCOLHA}
            >
              <option value="">{t("Escolha")}</option>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-[13px] font-medium text-foreground">
            {t("Data")}
            <Input
              type="date"
              value={data}
              data-testid="lancamento-data"
              onChange={(e) => setData(e.target.value)}
            />
          </label>

          <label className="flex min-h-11 items-center justify-between gap-3 text-[15px] font-medium text-foreground lg:text-sm">
            {t("Já pago")}
            <Switch checked={jaPago} onCheckedChange={setJaPago} data-testid="lancamento-ja-pago" />
          </label>

          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => onAbrir(false)}
            >
              {t("Cancelar")}
            </Button>
            <Button
              type="submit"
              disabled={!pode}
              className="flex-1"
              data-testid="incluir-lancamento"
            >
              {t("Lançar")}
            </Button>
          </div>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
