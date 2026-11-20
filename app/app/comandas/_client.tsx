"use client";
/**
 * O balcão.
 *
 * Lista à esquerda, comanda aberta à direita, na mesma tela. Não são duas
 * páginas porque quem está no balcão precisa lançar um item e ver o total mudar
 * sem perder de vista a fila do dia.
 *
 * Base E: dois cartões lado a lado, o filtro por situação em controle
 * segmentado e, em cima, a faixa dos atendimentos sem comanda (a lista dela
 * abre numa gaveta). No celular a lista e a comanda aberta se alternam.
 *
 * ⚠️ O TOTAL DE UMA COMANDA ABERTA VEM DA API, e não de uma soma local paralela.
 * `sales.total_cents` só é gravado na finalização, e a rota devolve o derivado —
 * recalcular aqui criaria um segundo número para a mesma pergunta, e o da tela
 * seria o que a pessoa acredita.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { EmptyState } from "@/components/empty/EmptyState";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { formatCents, parseReaisToCents } from "@/lib/money";
import { ArrowLeft, Plus, Receipt, Warning, X } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

import { AtendimentosSemComanda, type Pendente } from "./_pendentes";

type Item = {
  id: string;
  description: string;
  quantity: number;
  unit_price_cents: number;
  discount_cents: number;
  total_cents: number;
  commission_percent: number;
  attendant_user_id: string | null;
  event_type_id: string | null;
};

type Comanda = {
  id: string;
  number: number;
  status: "open" | "finalized" | "cancelled";
  contact_id: string | null;
  discount_cents: number;
  total_cents: number;
  currency: string;
  notes: string | null;
  finalized_at: string | null;
  reversed_at: string | null;
  /** A rota já devolvia; a lista mostra o dia em que a comanda foi aberta. */
  created_at?: string;
  sale_items?: Item[];
};

type Forma = { id: string; name: string; account_id: string | null };
type Tipo = { id: string; name: string; default_price_cents: number | null };

const ROTULO_DO_STATUS: Record<Comanda["status"], string> = {
  open: "Aberta",
  finalized: "Finalizada",
  cancelled: "Cancelada",
};

/** A cor do selo de cada situação (DESIGN.md 4.4). */
const SELO_DO_STATUS: Record<Comanda["status"], NonNullable<BadgeProps["variant"]>> = {
  open: "default",
  finalized: "success",
  cancelled: "neutral",
};

export function Comandas({
  podeLancar,
  podeEstornar,
  moedaDaOrg,
}: {
  podeLancar: boolean;
  podeEstornar: boolean;
  /** A moeda da organização (#1531) — repassada aos pendentes, que não têm outra. */
  moedaDaOrg: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [situacao, setSituacao] = useState<Comanda["status"]>("open");
  const [pendentesAbertos, setPendentesAbertos] = useState(false);

  const lista = useQuery({
    queryKey: ["comandas"],
    queryFn: async () =>
      (await apiClient.get<{ data: Comanda[] }>("/api/v1/financeiro/comandas")).data,
  });

  const detalhe = useQuery({
    queryKey: ["comandas", abertaId],
    enabled: Boolean(abertaId),
    queryFn: async () =>
      (await apiClient.get<{ data: Comanda }>(`/api/v1/financeiro/comandas/${abertaId}`)).data,
  });

  const formas = useQuery({
    queryKey: ["financeiro", "catalogo", "formas_de_pagamento"],
    queryFn: async () =>
      (await apiClient.get<{ data: Forma[] }>("/api/v1/financeiro/catalogo/formas_de_pagamento"))
        .data,
  });

  const tipos = useQuery({
    queryKey: ["agenda", "tipos"],
    queryFn: async () => (await apiClient.get<{ data: Tipo[] }>("/api/v1/agenda/tipos")).data,
  });

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["comandas"] });
    // A lista de pendentes encolhe a cada comanda aberta a partir de um
    // agendamento. Sem invalidar, o atendimento recém-faturado continuaria
    // oferecido para faturar de novo.
    void qc.invalidateQueries({ queryKey: ["comandas", "pendentes"] });
    // A finalização dá o ponto de fidelidade. Sem invalidar, o saldo ao lado do
    // número da comanda continuaria mostrando o de antes da venda.
    void qc.invalidateQueries({ queryKey: ["fidelidade"] });
  };

  const abrir = useMutation({
    mutationFn: () => apiClient.post<{ data: Comanda }>("/api/v1/financeiro/comandas", {}),
    onSuccess: (r) => {
      setAbertaId(r.data.id);
      // A comanda nova nasce aberta: a lista volta para "Abertas" para ela aparecer.
      setSituacao("open");
      recarregar();
    },
    onError: showApiError,
  });

  const incluirItem = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.post(`/api/v1/financeiro/comandas/${abertaId}/itens`, corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const removerItem = useMutation({
    mutationFn: (itemId: string) =>
      apiClient.delete(`/api/v1/financeiro/comandas/${abertaId}/itens/${itemId}`),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const alterar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.patch(`/api/v1/financeiro/comandas/${abertaId}`, corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const finalizar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.post(`/api/v1/financeiro/comandas/${abertaId}/finalizar`, corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const estornar = useMutation({
    mutationFn: (corpo: Record<string, unknown>) =>
      apiClient.post(`/api/v1/financeiro/comandas/${abertaId}/estornar`, corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const pendentes = useQuery({
    queryKey: ["comandas", "pendentes"],
    enabled: podeLancar,
    queryFn: async () =>
      (await apiClient.get<{ data: Pendente[] }>("/api/v1/financeiro/comandas/pendentes")).data,
  });

  const faturarLote = useMutation({
    mutationFn: (corpo: { appointment_ids: string[]; payment_method_id: string }) =>
      apiClient.post("/api/v1/financeiro/comandas/faturar-lote", corpo),
    onSuccess: recarregar,
    onError: showApiError,
  });

  const comanda = detalhe.data ?? null;
  const moeda = comanda?.currency ?? "BRL";

  // O saldo de pontos do cliente, ao lado da comanda dele. Sem isto, quem está
  // no balcão teria de abrir a ficha em outra tela para saber se o prêmio já
  // pode ser dado — e, na prática, não perguntaria.
  const fidelidade = useQuery({
    queryKey: ["fidelidade", comanda?.contact_id],
    enabled: Boolean(comanda?.contact_id),
    queryFn: async () =>
      (
        await apiClient.get<{ data: { saldo: number } }>(
          `/api/v1/financeiro/fidelidade?contact_id=${comanda?.contact_id}`,
        )
      ).data,
  });

  // O filtro por situação é um recorte do que a rota já trouxe.
  const daSituacao = (lista.data ?? []).filter((c) => c.status === situacao);
  const quantosPendentes = pendentes.data?.length ?? 0;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-4">
      {/* O título da tela ("Clientes") e as abas são do cabeçalho da casca; este
          nomeia a região. */}
      <h2 className="sr-only">{t("Comandas")}</h2>

      {podeLancar ? (
        <NoCabecalho>
          <Button
            onClick={() => abrir.mutate()}
            disabled={abrir.isPending}
            aria-label={t("Nova comanda")}
            className="max-md:w-11 max-md:px-0"
          >
            <Plus weight="bold" aria-hidden />{" "}
            <span className="max-md:sr-only">{t("Nova comanda")}</span>
          </Button>
        </NoCabecalho>
      ) : null}

      {/* A faixa de aviso: atendimento que aconteceu e ninguém faturou. O botão
          abre a lista para conferir e marcar; nada é faturado daqui. */}
      {quantosPendentes > 0 ? (
        <div className="flex items-center gap-3 rounded-xl bg-warning-bg px-4 py-3 text-warning-fg">
          <Warning aria-hidden className="size-5 shrink-0" />
          <p className="min-w-0 flex-1 text-[15px] leading-snug lg:text-sm">
            <span className="font-semibold">
              {t("Atendimentos sem comanda")}: {quantosPendentes}.
            </span>{" "}
            <span className="max-md:hidden">{t("Já aconteceram e ninguém faturou.")}</span>
          </p>
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => setPendentesAbertos(true)}
            data-testid="abrir-pendentes"
          >
            {t("Faturar")}
          </Button>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(320px,420px)_1fr]">
        {/* No celular a lista e a comanda aberta se alternam: escolher uma
            comanda mostra o cartão dela, e "Voltar" devolve a lista. */}
        <section
          className={cn(
            "flex min-h-0 flex-col gap-3 rounded-xl bg-surface p-3 shadow-sm sm:p-4",
            abertaId && "max-lg:hidden",
          )}
        >
          <ControleSegmentado
            rotulo={t("Filtrar por situação")}
            valor={situacao}
            onMudar={setSituacao}
            opcoes={[
              { id: "open", rotulo: t("Abertas") },
              { id: "finalized", rotulo: t("Finalizadas") },
              { id: "cancelled", rotulo: t("Canceladas") },
            ]}
            className="self-start"
          />

          {lista.isLoading ? (
            // O esqueleto tem a altura das linhas que chegam (56px cada).
            <ul aria-busy className="flex flex-col gap-1">
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="flex h-14 items-center gap-3 px-3">
                  <span className="ds-esqueleto size-10 shrink-0 rounded-full" />
                  <span className="ds-esqueleto h-3 flex-1 rounded-full" />
                  <span className="ds-esqueleto h-3 w-16 rounded-full" />
                </li>
              ))}
            </ul>
          ) : lista.isError ? (
            <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="text-[15px] leading-snug text-foreground lg:text-sm">
                {t("Não foi possível carregar as comandas.")}
              </p>
              <Button variant="secondary" onClick={() => void lista.refetch()}>
                {t("Tentar de novo")}
              </Button>
            </div>
          ) : (
            <ul
              className="flex min-h-0 flex-1 flex-col gap-1 lg:overflow-y-auto"
              data-testid="lista-de-comandas"
            >
              {daSituacao.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setAbertaId(c.id)}
                    aria-pressed={abertaId === c.id}
                    data-testid={`comanda-${c.number}`}
                    className={cn(
                      "flex min-h-14 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors duration-fast",
                      "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset",
                      abertaId === c.id ? "bg-accent-50" : "hover:bg-surface-elevated/60",
                    )}
                  >
                    <span
                      aria-hidden
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-700"
                    >
                      <Receipt className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                        #{c.number}
                      </span>
                      {c.created_at ? (
                        <span className="block text-[13px] leading-snug text-muted-foreground">
                          {new Date(c.created_at).toLocaleDateString()}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-[15px] text-foreground tabular-nums lg:text-sm">
                      {formatCents(c.total_cents, c.currency)}
                    </span>
                    <Badge variant={SELO_DO_STATUS[c.status]} className="shrink-0">
                      {t(ROTULO_DO_STATUS[c.status])}
                    </Badge>
                  </button>
                </li>
              ))}
              {lista.data?.length === 0 ? (
                <li>
                  <EmptyState
                    icon={Receipt}
                    headline={t("Nenhuma comanda ainda.")}
                    primary={
                      podeLancar
                        ? { label: t("Nova comanda"), onClick: () => abrir.mutate() }
                        : undefined
                    }
                  />
                </li>
              ) : daSituacao.length === 0 ? (
                <li className="px-3 py-10 text-center text-[15px] text-muted-foreground lg:text-sm">
                  {t("Nenhuma comanda nesta situação.")}
                </li>
              ) : null}
            </ul>
          )}
        </section>

        <section
          className={cn(
            "min-h-0 rounded-xl bg-surface p-4 shadow-sm sm:p-5 lg:overflow-y-auto",
            !abertaId && "max-lg:hidden",
          )}
        >
          {abertaId ? (
            <Button
              variant="ghost"
              size="sm"
              className="mb-2 -ml-2 lg:hidden"
              onClick={() => setAbertaId(null)}
            >
              <ArrowLeft aria-hidden /> {t("Voltar")}
            </Button>
          ) : null}
          {!abertaId ? (
            <EmptyState icon={Receipt} headline={t("Escolha uma comanda à esquerda.")} />
          ) : !comanda ? (
            detalhe.isError ? (
              <div role="alert" className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                <p className="text-[15px] leading-snug text-foreground lg:text-sm">
                  {t("Não foi possível carregar as comandas.")}
                </p>
                <Button variant="secondary" onClick={() => void detalhe.refetch()}>
                  {t("Tentar de novo")}
                </Button>
              </div>
            ) : (
              <div aria-busy className="flex flex-col gap-4">
                <span className="ds-esqueleto h-7 w-48 rounded-full" />
                <span className="ds-esqueleto h-4 w-full rounded-full" />
                <span className="ds-esqueleto h-4 w-full rounded-full" />
                <span className="ds-esqueleto h-9 w-32 rounded-md" />
              </div>
            )
          ) : (
            <div className="flex flex-col gap-4">
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="ds-titulo-de-cartao text-foreground">
                  {t("Comanda")} #{comanda.number}
                </h3>
                <span className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  {comanda.contact_id && fidelidade.data ? (
                    <span className="tabular-nums" data-testid="saldo-de-fidelidade">
                      {fidelidade.data.saldo} {t("ponto(s)")}
                    </span>
                  ) : null}
                  <Badge variant={SELO_DO_STATUS[comanda.status]}>
                    {t(ROTULO_DO_STATUS[comanda.status])}
                  </Badge>
                  {comanda.reversed_at ? <Badge variant="warning">{t("estornada")}</Badge> : null}
                </span>
              </header>

              <ul className="flex flex-col">
                {(comanda.sale_items ?? []).map((i) => (
                  <li
                    key={i.id}
                    className="flex min-h-11 items-center gap-3 border-b border-border py-2 text-[15px] lg:text-sm"
                  >
                    <span className="min-w-0 flex-1 text-foreground">
                      {i.description}
                      {i.quantity > 1 ? ` ×${i.quantity}` : ""}
                      {i.commission_percent > 0 ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {t("comissão")} {i.commission_percent}%
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-foreground tabular-nums">
                      {formatCents(i.total_cents, moeda)}
                    </span>
                    {comanda.status === "open" && podeLancar ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("Remover item")}
                        onClick={() => removerItem.mutate(i.id)}
                        className="-mr-2 shrink-0 text-muted-foreground"
                      >
                        <X aria-hidden />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>

              {comanda.status === "open" && podeLancar ? (
                <FormularioDeItem
                  tipos={tipos.data ?? []}
                  // A régua do preço digitado é a da COMANDA aberta, que é a mesma
                  // com que a tela escreve o total ao lado (#3367). Comanda nova
                  // nasce na moeda da organização (#2160), então as duas coincidem;
                  // uma comanda de antes da troca de moeda continua lida na dela.
                  moeda={moeda}
                  onIncluir={(corpo) => incluirItem.mutate(corpo)}
                  pendente={incluirItem.isPending}
                />
              ) : null}

              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[15px] font-medium text-muted-foreground lg:text-sm">
                  {t("Total")}
                </span>
                <span
                  className="ds-numero-medio text-foreground tabular-nums"
                  data-testid="total-da-comanda"
                >
                  {formatCents(comanda.total_cents, moeda)}
                </span>
              </div>

              {comanda.status === "open" && podeLancar ? (
                <Fechamento
                  formas={formas.data ?? []}
                  onFinalizar={(corpo) => finalizar.mutate(corpo)}
                  onCancelar={() => alterar.mutate({ cancel: true })}
                  pendente={finalizar.isPending}
                  temContato={Boolean(comanda.contact_id)}
                />
              ) : null}

              {comanda.status === "finalized" && !comanda.reversed_at && podeEstornar ? (
                <Estorno
                  onEstornar={(reason) => estornar.mutate({ reason })}
                  pendente={estornar.isPending}
                />
              ) : null}
            </div>
          )}
        </section>
      </div>

      {/* A lista de atendimentos sem comanda: gaveta à direita, folha no celular. */}
      <Drawer open={pendentesAbertos && quantosPendentes > 0} onOpenChange={setPendentesAbertos}>
        <DrawerContent
          titulo={t("Atendimentos sem comanda")}
          descricao={t("Já aconteceram e ninguém faturou. Marque o que quer cobrar.")}
        >
          <AtendimentosSemComanda
            pendentes={pendentes.data ?? []}
            formas={formas.data ?? []}
            moeda={moedaDaOrg}
            podeLancar={podeLancar}
            pendenteDeEnvio={faturarLote.isPending}
            onFaturar={(corpo) => faturarLote.mutate(corpo)}
          />
        </DrawerContent>
      </Drawer>
    </div>
  );
}

/** Os rótulos dos campos dos três formulários da comanda. */
const ROTULO_DO_CAMPO = "flex flex-col gap-1.5 text-[13px] font-medium text-foreground";
/** O seletor nativo com a cara do campo da fundação (DESIGN.md 9). */
const SELETOR =
  "h-10 min-h-11 rounded-md border border-border-strong bg-surface px-3 text-base text-text focus-visible:border-accent-500 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/35 md:text-[15px] lg:min-h-0";

function FormularioDeItem({
  tipos,
  moeda,
  onIncluir,
  pendente,
}: {
  tipos: Tipo[];
  /** A moeda em que o preço é digitado (#3367) — a da comanda aberta. */
  moeda: string;
  onIncluir: (corpo: Record<string, unknown>) => void;
  pendente: boolean;
}) {
  const t = useT();
  const [descricao, setDescricao] = useState("");
  const [preco, setPreco] = useState("");
  const [tipoId, setTipoId] = useState("");

  // O preço é digitado na moeda da comanda e convertido AQUI. `parseReaisToCents`
  // lê o separador pela régua dessa moeda (#3367) e devolve null no que não é
  // dinheiro, e o botão fica desabilitado — em vez de mandar `NaN` para uma rota
  // que lança venda.
  const cents = parseReaisToCents(preco, moeda);
  const podeIncluir = descricao.trim().length > 0 && cents !== null && !pendente;

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!podeIncluir) return;
        onIncluir({
          description: descricao.trim(),
          unit_price_cents: cents,
          event_type_id: tipoId || null,
          quantity: 1,
        });
        setDescricao("");
        setPreco("");
        setTipoId("");
      }}
    >
      <label className={cn(ROTULO_DO_CAMPO, "max-sm:basis-full")}>
        {t("Serviço")}
        <select
          value={tipoId}
          data-testid="item-servico"
          onChange={(e) => {
            setTipoId(e.target.value);
            // A descrição acompanha o serviço escolhido, e continua editável: o
            // que vai para a linha da venda é o TEXTO, congelado, porque o nome
            // do serviço muda e a venda de ontem não.
            const escolhido = tipos.find((x) => x.id === e.target.value);
            if (escolhido?.name) setDescricao(escolhido.name);
            // O preço padrão é SEMENTE, e por isso só preenche quando existe e
            // não sobrescreve o que alguém já digitou: quem digitou um valor
            // antes de escolher o serviço tinha um motivo.
            if (escolhido?.default_price_cents != null && preco.trim() === "") {
              setPreco((escolhido.default_price_cents / 100).toFixed(2));
            }
          }}
          className={SELETOR}
        >
          <option value="">{t("Avulso")}</option>
          {tipos.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>

      <label className={cn(ROTULO_DO_CAMPO, "min-w-40 flex-1")}>
        {t("Descrição")}
        <Input
          value={descricao}
          data-testid="item-descricao"
          onChange={(e) => setDescricao(e.target.value)}
        />
      </label>

      <label className={cn(ROTULO_DO_CAMPO, "w-28")}>
        {t("Valor")}
        <Input
          value={preco}
          inputMode="decimal"
          placeholder="0,00"
          data-testid="item-valor"
          onChange={(e) => setPreco(e.target.value)}
        />
      </label>

      <Button type="submit" variant="secondary" disabled={!podeIncluir} data-testid="incluir-item">
        <Plus aria-hidden /> {t("Incluir")}
      </Button>
    </form>
  );
}

function Fechamento({
  formas,
  onFinalizar,
  onCancelar,
  pendente,
  temContato,
}: {
  formas: Forma[];
  onFinalizar: (corpo: Record<string, unknown>) => void;
  onCancelar: () => void;
  pendente: boolean;
  temContato: boolean;
}) {
  const t = useT();
  const [formaId, setFormaId] = useState("");
  const [pontos, setPontos] = useState("");
  const escolhida = formas.find((f) => f.id === formaId);

  // O ponto de fidelidade só existe se a comanda tem cliente: `loyalty_ledger`
  // exige `contact_id`, e oferecer o campo numa comanda avulsa seria um controle
  // que aceita número e não guarda nada.
  const pontosNumero = Number(pontos);
  const pontosValidos = pontos === "" || (Number.isInteger(pontosNumero) && pontosNumero >= 0);

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-end gap-3">
        {/* A forma de pagamento é escolhida num toque: uma opção por forma
            cadastrada em Configurações › Financeiro. */}
        <div className="flex min-w-0 flex-col gap-1.5" data-testid="forma-de-pagamento">
          <span className="text-[13px] font-medium text-foreground">{t("Forma de pagamento")}</span>
          <ControleSegmentado
            rotulo={t("Forma de pagamento")}
            valor={formaId}
            onMudar={setFormaId}
            opcoes={formas.map((f) => ({ id: f.id, rotulo: f.name }))}
          />
        </div>

        {temContato ? (
          <label className={cn(ROTULO_DO_CAMPO, "w-36")}>
            {t("Pontos de fidelidade")}
            <Input
              value={pontos}
              inputMode="numeric"
              placeholder="0"
              data-testid="pontos-de-fidelidade"
              onChange={(e) => setPontos(e.target.value)}
            />
          </label>
        ) : null}
      </div>

      {/*
        O aviso ANTES do erro. Uma forma sem conta faz a finalização recusar com
        `forma_sem_conta`, e a pessoa no balcão descobriria isso com a cliente na
        frente. Aqui ela vê antes de tentar, e o texto diz onde resolver.
      */}
      {escolhida && !escolhida.account_id ? (
        <p
          className="rounded-lg bg-error-bg px-3 py-2 text-[13px] leading-snug text-error-fg"
          data-testid="aviso-forma-sem-conta"
        >
          {t(
            "Esta forma de pagamento ainda não tem conta de destino. Defina em Configurações › Financeiro.",
          )}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onCancelar} data-testid="cancelar-comanda">
          {t("Cancelar comanda")}
        </Button>
        <Button
          onClick={() =>
            onFinalizar({
              payment_method_id: formaId,
              loyalty_points: temContato && pontos !== "" ? pontosNumero : 0,
            })
          }
          disabled={!formaId || pendente || !pontosValidos}
          data-testid="finalizar-comanda"
        >
          {t("Finalizar")}
        </Button>
      </div>
    </div>
  );
}

function Estorno({
  onEstornar,
  pendente,
}: {
  onEstornar: (motivo: string) => void;
  pendente: boolean;
}) {
  const t = useT();
  const [motivo, setMotivo] = useState("");

  return (
    <form
      className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (motivo.trim().length < 3) return;
        onEstornar(motivo.trim());
        setMotivo("");
      }}
    >
      <label className={cn(ROTULO_DO_CAMPO, "min-w-40 flex-1")}>
        {/*
          O motivo é obrigatório na rota, e o rótulo diz por quê: um estorno sem
          motivo é um buraco no caixa que ninguém explica três meses depois.
        */}
        {t("Motivo do estorno")}
        <Input
          value={motivo}
          data-testid="motivo-do-estorno"
          onChange={(e) => setMotivo(e.target.value)}
        />
      </label>
      <Button
        type="submit"
        variant="destructive"
        disabled={motivo.trim().length < 3 || pendente}
        data-testid="estornar-comanda"
      >
        {t("Estornar")}
      </Button>
    </form>
  );
}
