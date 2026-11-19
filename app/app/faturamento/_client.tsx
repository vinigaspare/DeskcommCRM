"use client";
/**
 * O faturamento na tela.
 *
 * ⚠️ NENHUM NÚMERO É CALCULADO AQUI. Todos vêm prontos de
 * `fn_relatorio_financeiro`, e isso é o desenho: somar na tela o que a API
 * devolve paginado é como um relatório passa a mentir sem ninguém perceber. Esta
 * tela formata e dispõe; ela não faz conta.
 *
 * A única exceção é a porcentagem de cada forma de pagamento sobre o faturado, e
 * ela é uma razão entre dois números que já vieram somados — não uma segunda
 * apuração dos mesmos dados.
 *
 * ⚠️ MOEDAS DIFERENTES NÃO SE SOMAM (#1531). Com lançamentos ou comandas em mais
 * de uma moeda no período, cada moeda ganha o seu bloco — cartões, ticket
 * médio e listas —, com os números que o relatório já devolve separados em
 * `por_moeda`. A ordem dos blocos é a única decisão da tela, e ela não é uma
 * conta: a moeda da organização primeiro, as demais em ordem alfabética.
 *
 * Base E: quatro cartões de número, o extrato do período ao lado das formas de
 * pagamento e, embaixo, serviços, clientes e comissão por pessoa. O título da
 * tela e as abas são da casca; o botão "Lançamento" entra no cabeçalho dela
 * (`_lancamentos.tsx`).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState, type ReactNode } from "react";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { CartaoDeNumero } from "@/components/nautilus/CartaoDeNumero";
import { Button } from "@/components/ui/button";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Card } from "@/components/ui/card";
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
import { useT } from "@/hooks/i18n/useT";
import { diaDeHojeLocal } from "@/lib/ai/pacing-knobs";
import { apiClient } from "@/lib/api/client";
import { rotuloDoContato } from "@/lib/contacts/rotulo-do-contato";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { ListaDeLancamentos, type Conta, type Lancamento } from "./_lancamentos";

type Forma = { nome: string; quantidade: number; total_cents: number };
type Profissional = { attendant_user_id: string | null; itens: number; comissao_cents: number };
type Servico = { nome: string; quantidade: number; total_cents: number };
type Cliente = { contact_id: string; comandas: number; total_cents: number };

/** O que o relatório devolve no topo e, com as mesmas chaves, para cada moeda. */
type Totais = {
  entradas_cents: number;
  saidas_cents: number;
  saldo_cents: number;
  comandas_finalizadas: number;
  comandas_estornadas: number;
  faturado_cents: number;
  ticket_medio_cents: number;
  por_forma: Forma[];
  por_profissional: Profissional[];
  por_servico: Servico[];
  por_cliente: Cliente[];
};

type Relatorio = Totais & {
  de: string;
  ate: string;
  por_moeda?: Record<string, Totais>;
};

/** O formato de `/api/v1/team/assignable`: o nome vem em `full_name`. */
type Pessoa = { user_id: string; full_name: string | null };

/**
 * O período padrão do relatório no calendário de quem usa a tela (#2935).
 * `toISOString()` dava o dia UTC: depois das 21h em Brasília o "até" pulava para
 * amanhã e, no último dia do mês, o "dia 1º" saltava para o mês seguinte. O
 * `primeiroDoMes` é derivado do MESMO `hoje` local, então os dois andam juntos.
 */
export const hoje = () => diaDeHojeLocal();
export const primeiroDoMes = () => `${hoje().slice(0, 7)}-01`;

/**
 * Um bloco por moeda, na ordem de `formatSomaPorMoeda` (lib/money.ts): a moeda
 * da organização primeiro, as demais em ordem alfabética do código ISO —
 * determinística, para o bloco não trocar de lugar a cada recarga.
 *
 * Sem `por_moeda` (período vazio, ou o banco ainda sem a migration 0444), um
 * bloco só com os números do topo na moeda da organização. Numa organização em
 * real é a tela de antes; em outra moeda, não.
 *
 * ponytail: nenhuma rota grava `currency` em comanda, lançamento ou recorrência
 * — as linhas nascem 'BRL' pelo default da coluna, a mesma classe de defeito que
 * a 0400 corrigiu para os negócios nascidos da conversa. Até a escrita herdar `organizations.currency`,
 * uma organização em outra moeda vê o período com movimento em R$ e o vazio na
 * moeda dela (e, sem a 0444, os totais em BRL saem com o símbolo dela). Teto
 * conhecido; o upgrade é a escrita herdar a moeda, e este fallback fica certo.
 */
function blocosPorMoeda(r: Relatorio, moedaDaOrg: string): Array<[string, Totais]> {
  const blocos = Object.entries(r.por_moeda ?? {});
  if (blocos.length === 0) return [[moedaDaOrg, r]];
  return blocos.sort(([a], [b]) =>
    a === moedaDaOrg ? -1 : b === moedaDaOrg ? 1 : a.localeCompare(b),
  );
}

export function Faturamento({
  podeLancar,
  moedaDaOrg,
  fileira,
}: {
  podeLancar: boolean;
  moedaDaOrg: string;
  /** A fileira de links entre Faturamento e Honorários, desenhada no servidor. */
  fileira?: ReactNode;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [de, setDe] = useState(primeiroDoMes);
  const [ate, setAte] = useState(hoje);

  const relatorio = useQuery({
    queryKey: ["relatorio", "financeiro", de, ate],
    queryFn: async () =>
      (await apiClient.get<{ data: Relatorio }>(`/api/v1/reports/financeiro?de=${de}&ate=${ate}`))
        .data,
  });

  // Os nomes de quem atendeu não vêm do relatório: ele devolve o id, e juntar
  // aqui evita que a função no banco precise conhecer a tabela de equipe.
  const equipe = useQuery({
    queryKey: ["team", "assignable"],
    queryFn: async () => (await apiClient.get<{ data: Pessoa[] }>("/api/v1/team/assignable")).data,
  });

  const nomeDe = (id: string | null) => {
    if (!id) return t("Sem responsável");
    const p = (equipe.data ?? []).find((x) => x.user_id === id);
    return p?.full_name ?? t("Sem responsável");
  };

  // Os nomes dos clientes, pelo mesmo motivo dos da equipe: o relatório devolve
  // id, e resolver aqui evita que a função no banco precise conhecer contatos.
  const contatos = useQuery({
    queryKey: ["contacts", "para-relatorio"],
    queryFn: async () =>
      (
        await apiClient.get<{
          data: Array<{ id: string; display_name: string | null; name: string | null }>;
        }>("/api/v1/contacts?limit=100")
      ).data,
  });

  const nomeDoContato = (id: string) =>
    rotuloDoContato(
      (contatos.data ?? []).find((x) => x.id === id),
      t,
    );

  const lancamentos = useQuery({
    queryKey: ["lancamentos", de, ate],
    queryFn: async () =>
      (
        await apiClient.get<{ data: Lancamento[] }>(
          `/api/v1/financeiro/lancamentos?de=${de}&ate=${ate}`,
        )
      ).data,
  });

  const contas = useQuery({
    queryKey: ["financeiro", "catalogo", "contas"],
    queryFn: async () =>
      (await apiClient.get<{ data: Conta[] }>("/api/v1/financeiro/catalogo/contas")).data,
  });

  // O RELATÓRIO ENTRA NA INVALIDAÇÃO junto com a lista, e não só ela: lançar uma
  // saída muda o saldo do período, e deixar o cartão com o número velho seria a
  // tela se contradizendo a três centímetros de distância.
  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["lancamentos"] });
    void qc.invalidateQueries({ queryKey: ["relatorio", "financeiro"] });
  };

  const criar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.post("/api/v1/financeiro/lancamentos", corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const pagar = useMutation({
    mutationFn: (id: string) =>
      apiClient.patch(`/api/v1/financeiro/lancamentos/${id}`, { pay: true }),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const remover = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/v1/financeiro/lancamentos/${id}`),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const r = relatorio.data;
  // Enquanto o relatório não chega, um bloco só, sem números (`null`): ele
  // desenha os esqueletos no lugar exato do que vem, e o extrato fica na mesma
  // posição da árvore, para o filtro e a gaveta não se perderem na chegada.
  const blocos: Array<[string, Totais | null]> = r
    ? blocosPorMoeda(r, moedaDaOrg)
    : relatorio.isError
      ? []
      : [[moedaDaOrg, null]];
  const variasMoedas = blocos.length > 1;

  const extrato = (
    <ListaDeLancamentos
      lancamentos={lancamentos.data ?? []}
      contas={contas.data ?? []}
      // A moeda da organização é a régua do valor digitado (#3367) — mesma
      // moeda que ordena os blocos acima. A `currency` gravada na linha ainda
      // nasce no padrão do banco, BRL (ver #3379).
      moeda={moedaDaOrg}
      podeLancar={podeLancar}
      carregando={lancamentos.isPending}
      falhou={lancamentos.isError}
      onTentarDeNovo={() => void lancamentos.refetch()}
      onCriar={(corpo) => criar.mutate(corpo)}
      onPagar={(id) => pagar.mutate(id)}
      onRemover={(id) => remover.mutate(id)}
    />
  );
  // Com uma moeda o extrato fica ao lado das formas de pagamento, dentro do
  // bloco. Com várias (ou sem relatório) ele não é de bloco nenhum: vai embaixo.
  const extratoNoBloco = blocos.length === 1;

  const periodo = (
    <form
      aria-label={t("Período")}
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => e.preventDefault()}
    >
      <label className={PILULA_DE_DATA}>
        {t("De")}
        <input
          type="date"
          value={de}
          data-testid="periodo-de"
          onChange={(e) => setDe(e.target.value)}
          className={DATA_NA_PILULA}
        />
      </label>
      <label className={PILULA_DE_DATA}>
        {t("Até")}
        <input
          type="date"
          value={ate}
          data-testid="periodo-ate"
          onChange={(e) => setAte(e.target.value)}
          className={DATA_NA_PILULA}
        />
      </label>
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* O período: no computador ele sobe para o cabeçalho da casca, ao lado
          de "Lançamento". Numa fileira só dele, as duas pílulas ficavam à
          direita de 780px vazios e empurravam o conteúdo 52px para baixo. No
          celular continua aqui, embaixo da fileira. */}
      <NoCabecalho>
        <div className="max-lg:hidden">{periodo}</div>
      </NoCabecalho>
      {/* Sem a fileira (sem o módulo de honorários), a linha some no computador. */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between lg:[&:not(:has(nav))]:hidden">
        {fileira}
        <div className="md:ml-auto lg:hidden">{periodo}</div>
      </div>

      {relatorio.isError ? (
        <Card role="alert" className="px-4 py-8 text-center">
          <p className="text-[15px] font-semibold text-foreground lg:text-sm">
            {t("Não foi possível carregar o período.")}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void relatorio.refetch()}
          >
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : null}

      {variasMoedas ? (
        <p className="text-[15px] text-muted-foreground lg:text-sm">
          {t("Moedas diferentes não se somam: cada uma tem o seu bloco.")}
        </p>
      ) : null}

      {/*
        Com UMA moeda o bloco entra sem moldura nem título. A moldura só aparece
        quando há o que separar.
      */}
      {blocos.map(([moeda, totais], i) => {
        const bloco = (
          <BlocoDaMoeda
            moeda={moeda}
            totais={totais}
            comAviso={i === 0}
            nomeDe={nomeDe}
            nomeDoContato={nomeDoContato}
            extrato={extratoNoBloco ? extrato : undefined}
          />
        );
        return variasMoedas ? (
          <section key={moeda} data-testid={`bloco-${moeda}`} className="flex flex-col gap-4">
            <h2 className="ds-titulo-de-cartao text-foreground">{moeda}</h2>
            {bloco}
          </section>
        ) : (
          <Fragment key={moeda}>{bloco}</Fragment>
        );
      })}

      {extratoNoBloco ? null : extrato}
    </div>
  );
}

/** A pílula de uma data do período: rótulo e campo dentro da mesma cápsula. */
const PILULA_DE_DATA =
  "flex min-w-0 flex-1 items-center gap-2 rounded-full bg-surface pr-2 pl-4 text-[13px] font-medium text-muted-foreground shadow-xs focus-within:ring-2 focus-within:ring-ring md:flex-none";
const DATA_NA_PILULA =
  "h-11 min-w-0 flex-1 bg-transparent text-base text-foreground focus-visible:outline-hidden md:text-sm lg:h-9";

/**
 * Os números de UMA moeda: cartões, formas de pagamento e as três tabelas.
 *
 * ⚠️ Todo valor aqui é da moeda do bloco, inclusive a porcentagem de cada forma
 * de pagamento, que é sobre o faturado DESTA moeda. Dividir o real pelo
 * faturado das duas moedas juntas seria a soma entre moedas voltando por
 * outra porta.
 *
 * `totais` nulo é o relatório ainda carregando: cada peça desenha o esqueleto
 * com a altura do que vai chegar.
 */
function BlocoDaMoeda({
  moeda,
  totais,
  comAviso,
  nomeDe,
  nomeDoContato,
  extrato,
}: {
  moeda: string;
  totais: Totais | null;
  comAviso: boolean;
  nomeDe: (id: string | null) => string;
  nomeDoContato: (id: string) => string;
  /** O extrato do período, quando ele mora neste bloco (uma moeda só). */
  extrato?: ReactNode;
}) {
  const t = useT();
  const carregando = totais === null;
  const dinheiro = (cents: number | undefined) =>
    cents === undefined ? "" : formatCents(cents, moeda);

  const formas = (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5">
      <h2 className="ds-titulo-de-cartao text-foreground">{t("Por forma de pagamento")}</h2>
      {totais === null ? (
        <div className="mt-4 flex flex-col gap-5" aria-busy>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-2.5 w-full rounded-full" />
            </div>
          ))}
          <Skeleton className="h-4 w-4/5" />
        </div>
      ) : (
        <>
          {totais.por_forma.length === 0 ? (
            <p className="mt-3 text-[15px] text-muted-foreground lg:text-sm">
              {t("Nenhuma comanda no período.")}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {totais.por_forma.map((f) => (
                <li key={f.nome} className="flex flex-col gap-2 py-3">
                  <div className="flex items-baseline gap-3 text-[15px] lg:text-sm">
                    <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
                      {f.nome}
                    </span>
                    <span
                      className="text-[13px] text-muted-foreground tabular-nums"
                      aria-label={t("Quantidade")}
                      title={t("Quantidade")}
                    >
                      {f.quantidade}
                    </span>
                    <span className="w-10 text-right text-muted-foreground tabular-nums">
                      {totais.faturado_cents > 0
                        ? `${Math.round((f.total_cents / totais.faturado_cents) * 100)}%`
                        : "—"}
                    </span>
                    <span className="whitespace-nowrap text-foreground tabular-nums">
                      {formatCents(f.total_cents, moeda)}
                    </span>
                  </div>
                  <BarraDeProgresso
                    rotulo={f.nome}
                    valor={f.total_cents}
                    maximo={Math.max(totais.faturado_cents, 1)}
                  />
                </li>
              ))}
            </ul>
          )}

          <p
            className="mt-3 border-t border-border pt-3 text-[13px] text-muted-foreground"
            data-testid="resumo-de-comandas"
          >
            {totais.comandas_finalizadas}{" "}
            {totais.comandas_finalizadas === 1
              ? t("comanda finalizada")
              : t("comandas finalizadas")}
            {totais.comandas_estornadas > 0
              ? `, ${totais.comandas_estornadas} ${totais.comandas_estornadas === 1 ? t("estornada") : t("estornadas")}`
              : ""}
            {" · "}
            {formatCents(totais.faturado_cents, moeda)} {t("faturado")}
          </p>

          {/*
            ⚠️ O FATURADO E O QUE ENTROU PODEM DIFERIR, e isso não é defeito: uma
            comanda fechada hoje pode ter lançamento com data de amanhã, e um
            lançamento manual (aluguel, material) não veio de comanda nenhuma.
            Comparar os dois é erro de leitura, e o aviso existe para que ninguém
            passe a tarde procurando a diferença. Com várias moedas, ele entra só
            no primeiro bloco: repetido em cada um, viraria ruído que ninguém lê.
          */}
          {comAviso ? (
            <p className="mt-2 text-[13px] leading-snug text-muted-foreground">
              {t(
                "O faturado soma comandas; o que entrou soma lançamentos pagos. Os dois não precisam bater.",
              )}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );

  const servicos = (
    <CartaoDeTabela
      titulo={t("Serviços que mais faturaram")}
      vazio={t("Nenhum item no período.")}
      colunas={[t("Serviço"), t("Quantidade"), t("Total")]}
      carregando={carregando}
    >
      {(totais?.por_servico ?? []).map((sv) => (
        <TableRow key={sv.nome}>
          <TableCell className="font-medium text-foreground">{sv.nome}</TableCell>
          <TableCell numerico className="text-muted-foreground">
            {sv.quantidade}
          </TableCell>
          <TableCell numerico className="whitespace-nowrap">
            {formatCents(sv.total_cents, moeda)}
          </TableCell>
        </TableRow>
      ))}
    </CartaoDeTabela>
  );

  const clientes = (
    <CartaoDeTabela
      titulo={t("Clientes que mais gastaram")}
      vazio={t("Nenhum cliente no período.")}
      colunas={[t("Cliente"), t("Comandas"), t("Total")]}
      carregando={carregando}
    >
      {(totais?.por_cliente ?? []).map((c) => (
        <TableRow key={c.contact_id}>
          <TableCell className="font-medium text-foreground">
            {nomeDoContato(c.contact_id)}
          </TableCell>
          <TableCell numerico className="text-muted-foreground">
            {c.comandas}
          </TableCell>
          <TableCell numerico className="whitespace-nowrap">
            {formatCents(c.total_cents, moeda)}
          </TableCell>
        </TableRow>
      ))}
    </CartaoDeTabela>
  );

  const comissoes = (
    <CartaoDeTabela
      titulo={t("Comissão por pessoa")}
      vazio={t("Nenhuma comissão no período.")}
      colunas={[t("Pessoa"), t("Itens"), t("Comissão")]}
      carregando={carregando}
    >
      {(totais?.por_profissional ?? []).map((p) => (
        <TableRow key={p.attendant_user_id ?? "sem"}>
          <TableCell className="font-medium text-foreground">
            {nomeDe(p.attendant_user_id)}
          </TableCell>
          <TableCell numerico className="text-muted-foreground">
            {p.itens}
          </TableCell>
          <TableCell numerico className="whitespace-nowrap">
            {formatCents(p.comissao_cents, moeda)}
          </TableCell>
        </TableRow>
      ))}
    </CartaoDeTabela>
  );

  return (
    <>
      {/* Duas colunas até `xl`; dali para cima os quatro numa linha (em 1440
          cada cartão tem ~240px úteis, e o número com centavos cabe: o cartão
          desce um degrau de tamanho para dinheiro longo). Em 2x2 eram cartões de
          572px para um valor de 166px. O saldo leva a cor do sinal, como no
          desenho (verde positivo, vermelho negativo). */}
      <div className="grid grid-cols-2 gap-4 max-md:hidden xl:grid-cols-4">
        <CartaoDeNumero
          rotulo={t("Entrou")}
          valor={dinheiro(totais?.entradas_cents)}
          carregando={carregando}
        />
        <CartaoDeNumero
          rotulo={t("Saiu")}
          valor={dinheiro(totais?.saidas_cents)}
          carregando={carregando}
        />
        <CartaoDeNumero
          rotulo={t("Saldo")}
          valor={dinheiro(totais?.saldo_cents)}
          carregando={carregando}
          className={corDoSaldo(totais?.saldo_cents, true)}
        />
        <CartaoDeNumero
          rotulo={t("Ticket médio")}
          valor={dinheiro(totais?.ticket_medio_cents)}
          carregando={carregando}
        />
      </div>
      {/* Celular: 2x2 compacto, rótulo cinza e número em peso leve, para o
          extrato aparecer já na primeira tela. Um por linha, os quatro números
          ocupavam a tela inteira. */}
      <dl className="grid grid-cols-2 gap-2.5 md:hidden" data-numeros-curtos="">
        {(
          [
            ["entrou", t("Entrou"), totais?.entradas_cents],
            ["saiu", t("Saiu"), totais?.saidas_cents],
            ["saldo", t("Saldo"), totais?.saldo_cents],
            ["ticket", t("Ticket médio"), totais?.ticket_medio_cents],
          ] as const
        ).map(([id, rotulo, cents]) => (
          <div key={id} className="flex min-w-0 flex-col gap-1 rounded-xl bg-surface p-3 shadow-sm">
            <dt className="truncate text-[13px] leading-snug text-muted-foreground">{rotulo}</dt>
            <dd
              className={cn(
                "text-xl leading-tight font-light [overflow-wrap:anywhere] text-foreground tabular-nums",
                id === "saldo" && corDoSaldo(cents, false),
              )}
            >
              {carregando ? <Skeleton className="h-6 w-24" /> : dinheiro(cents)}
            </dd>
          </div>
        ))}
      </dl>

      {extrato ? (
        <>
          {/* Cada coluna com a própria altura: esticado até o fim do extrato, o
              cartão das formas ficava com ~770px de branco embaixo do conteúdo. */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
            {extrato}
            {formas}
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-3">
            {servicos}
            {clientes}
            {comissoes}
          </div>
        </>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {formas}
          {servicos}
          {clientes}
          {comissoes}
        </div>
      )}
    </>
  );
}

/**
 * A cor do saldo pelo sinal. `noCartao` leva a cor ao número do `CartaoDeNumero`
 * (que pinta o número de preto); as classes ficam escritas por inteiro para o
 * Tailwind achá-las.
 */
function corDoSaldo(cents: number | undefined, noCartao: boolean): string | undefined {
  if (cents === undefined || cents === 0) return undefined;
  if (noCartao)
    return cents > 0
      ? "[&_.ds-numero-grande]:text-success-fg"
      : "[&_.ds-numero-grande]:text-error-fg";
  return cents > 0 ? "text-success-fg" : "text-error-fg";
}

/** Um cartão com título e uma tabela curta de três colunas (nome, contagem, valor). */
function CartaoDeTabela({
  titulo,
  vazio,
  colunas,
  carregando,
  children,
}: {
  titulo: string;
  vazio: string;
  /** Os três cabeçalhos, já traduzidos: o primeiro é texto, os outros dois são número. */
  colunas: readonly [string, string, string];
  carregando: boolean;
  children: ReactNode[];
}) {
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <h2 className="ds-titulo-de-cartao text-foreground">{titulo}</h2>
      {carregando ? (
        <div className="mt-4 flex flex-col gap-3" aria-busy>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : children.length === 0 ? (
        <p className="mt-3 text-[15px] text-muted-foreground lg:text-sm">{vazio}</p>
      ) : (
        <div className="-mx-3 mt-2">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{colunas[0]}</TableHead>
                <TableHead numerico>{colunas[1]}</TableHead>
                <TableHead numerico>{colunas[2]}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{children}</TableBody>
          </Table>
        </div>
      )}
    </Card>
  );
}
