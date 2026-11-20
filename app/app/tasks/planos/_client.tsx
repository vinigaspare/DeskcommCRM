"use client";
/**
 * TAREFAS › PLANOS — onde o plano nasce, cresce e morre (#1752).
 *
 * ═══ Por que esta tela existe ═══
 *
 * Sem ela, gravar um plano exigia editar `organizations.settings.task_plans`
 * à mão no banco: o motor já lia, mas ninguém numa VPS conseguia CADASTRAR.
 * A tela só fala com a rota `settings/task-plans`, que valida com o mesmo
 * `planosSchema` do motor — o que aparece aqui é exatamente o que
 * `apply_task_plan` vai aplicar, e o que não passa daqui jamais chega ao
 * settings.
 *
 * ═══ O que ela NÃO faz ═══
 *
 * Não aplica o plano a negócio nenhum: aplicar é ação de regra (ou do card do
 * lead, quando ele existir). Aqui se monta a sequência; quem dispara é quem
 * decide o momento — misturar os dois ensinaria o operador a aplicar plano na
 * mão e a confiar na marca de idempotência só metade das vezes.
 */
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EmptyState } from "@/components/empty/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { randomId } from "@/lib/random-id";
import { ListChecks, Plus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { LIMITES_DO_PLANO } from "@/lib/tarefas/limites-do-plano";
import type { PassoDePlano, PlanoDeTarefas } from "@/lib/tarefas/plano";
import { explicarRecusaDoPlano, frasePrazoDoPasso } from "@/lib/tarefas/recusa-do-plano";
import { PRIORIDADES_DA_TAREFA, type PrioridadeDaTarefa } from "@/lib/tarefas/tipos";

const CHAVE_DA_CONSULTA = ["settings", "task-plans"] as const;

function rotuloDaPrioridade(t: (s: string) => string, p: string): string {
  if (p === "low") return t("Baixa");
  if (p === "high") return t("Alta");
  if (p === "urgent") return t("Urgente");
  return t("Média");
}

/** "5 tarefas em 15 dias": quantos passos e em quanto tempo o último vence. */
export function resumoDoPlano(
  t: (s: string) => string,
  plano: Pick<PlanoDeTarefas, "passos">,
): string {
  const n = plano.passos.length;
  const dias = plano.passos.reduce((maior, p) => Math.max(maior, p.vence_em_dias), 0);
  const quantas = n === 1 ? t("1 tarefa") : t("{n} tarefas").replace("{n}", String(n));
  const prazo =
    dias === 0
      ? t("no mesmo dia")
      : dias === 1
        ? t("em 1 dia")
        : t("em {n} dias").replace("{n}", String(dias));
  return `${quantas} ${prazo}`;
}

function novoPlano(): PlanoDeTarefas {
  return { id: randomId(), nome: "", descricao: null, passos: [novoPasso()] };
}

function novoPasso(): PassoDePlano {
  return {
    ordem: 1,
    titulo: "",
    descricao: null,
    vence_em_dias: 1,
    prioridade: "medium",
    atribuir_a: "dono_do_lead",
  };
}

export function PlanosDeTarefa({
  podeVerEquipe = true,
}: {
  /**
   * A lista de responsáveis é `agent`+ na rota: quem só lê tomaria 403 (e um
   * `authz.denied` na auditoria) a cada visita. Sem ela, o passo de uma pessoa
   * específica aparece como "Pessoa da equipe".
   */
  podeVerEquipe?: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [rascunho, setRascunho] = useState<PlanoDeTarefas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  // Só para dizer o nome de quem recebe o passo; sem a lista, fica o genérico.
  const { data: membros } = useAssignableMembers(podeVerEquipe);
  const nomes = new Map((membros ?? []).map((m) => [m.user_id, m.full_name]));

  const q = useQuery({
    queryKey: CHAVE_DA_CONSULTA,
    queryFn: async () =>
      (await apiClient.get<{ data: { planos: PlanoDeTarefas[] } }>("/api/v1/settings/task-plans"))
        .data,
  });

  const salvar = useMutation({
    mutationFn: async (planos: PlanoDeTarefas[]) =>
      (
        await apiClient.patch<{ data: { planos: PlanoDeTarefas[] } }>(
          "/api/v1/settings/task-plans",
          { planos },
        )
      ).data,
    onSuccess: () => {
      // Fechar aqui e não em `guardar`: a mutação é assíncrona, e ler
      // `isError` logo após `mutate()` mediria o estado do turno ANTERIOR.
      setErro(null);
      setRascunho(null);
      void qc.invalidateQueries({ queryKey: CHAVE_DA_CONSULTA });
    },
    // O 422 diz QUAL campo passou do teto; "Dados inválidos." sozinho não
    // deixava a pessoa saber o que corrigir.
    onError: (e: Error) =>
      setErro((e instanceof ApiError ? explicarRecusaDoPlano(e.details, t) : null) ?? e.message),
  });

  // O PATCH substitui a lista INTEIRA. Sem a lista lida (carregando ou com erro),
  // `[]` fingiria "não há planos" e salvar apagaria os que existem: tudo que
  // grava fica desativado até `q.data` chegar.
  const listaLida = q.data !== undefined;
  const planos = q.data?.planos ?? [];

  function guardar() {
    if (!rascunho || !listaLida) return;
    const nome = rascunho.nome.trim();
    if (!nome) {
      setErro(t("Dê um nome ao plano."));
      return;
    }
    if (rascunho.passos.length === 0) {
      setErro(t("O plano precisa de pelo menos um passo."));
      return;
    }
    if (rascunho.passos.some((p) => !p.titulo.trim())) {
      setErro(t("Escreva o título de todos os passos."));
      return;
    }
    const prazoTorto = rascunho.passos.findIndex(
      (p) =>
        !Number.isInteger(p.vence_em_dias) ||
        p.vence_em_dias < 0 ||
        p.vence_em_dias > LIMITES_DO_PLANO.venceEmDias,
    );
    if (prazoTorto >= 0) {
      setErro(frasePrazoDoPasso(t, prazoTorto + 1));
      return;
    }
    const pronto: PlanoDeTarefas = {
      ...rascunho,
      nome,
      descricao: rascunho.descricao?.trim() ? rascunho.descricao.trim() : null,
      passos: rascunho.passos.map((p, i) => ({ ...p, ordem: i + 1 })),
    };
    const outraVez = planos.some((p) => p.id === pronto.id);
    salvar.mutate(
      outraVez ? planos.map((p) => (p.id === pronto.id ? pronto : p)) : [...planos, pronto],
    );
  }

  function excluir(plano: PlanoDeTarefas) {
    if (!listaLida) return;
    salvar.mutate(planos.filter((p) => p.id !== plano.id));
  }

  // O plano à mostra no cartão da direita. Sem escolha (ou com o escolhido
  // apagado), vale o primeiro: a tela nunca abre com o detalhe vazio.
  const aberto = planos.find((p) => p.id === escolhido) ?? planos[0] ?? null;

  function abrirNovo() {
    setErro(null);
    setRascunho(novoPlano());
  }

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
      {/* Sem o "‹ Tarefas" que ficava aqui (revisão de 19/11/2026): o caminho
          "Mais › Planos de tarefa" do cabeçalho já é a volta, e dois links de
          volta empilhados apontavam para pais diferentes. */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {/* No celular o caminho "Clientes › Planos de tarefa" do cabeçalho já
              diz o nome da tela: o h2 fica só para o leitor de tela. */}
          <h2 className="ds-titulo-de-cartao text-foreground max-md:sr-only">
            {t("Planos de tarefa")}
          </h2>
          <p className="mt-1 max-w-2xl text-[15px] leading-snug text-muted-foreground max-md:mt-0 lg:text-sm">
            {t(
              "Monte a sequência uma vez e aplique ao negócio pela ação “Aplicar um plano de tarefas ao negócio” das automações.",
            )}
          </p>
        </div>
      </header>
      {/* O botão principal mora no cabeçalho da casca, como nas telas irmãs
          (revisão de 18/11/2026). Era um link de texto dentro da tela, e o lado
          direito do cabeçalho ficava vazio. No celular fica só o "+". */}
      <NoCabecalho>
        <Button
          type="button"
          disabled={!listaLida}
          onClick={abrirNovo}
          aria-label={t("Novo plano")}
          className="max-md:w-11 max-md:px-0"
        >
          <Plus weight="bold" aria-hidden />
          <span className="max-md:hidden">{t("Novo plano")}</span>
        </Button>
      </NoCabecalho>

      {erro ? (
        <p role="alert" className="rounded-xl bg-error-bg p-3 text-sm text-error-fg">
          {erro}
        </p>
      ) : null}

      {q.isLoading ? (
        // O esqueleto tem as duas colunas do que chega, na mesma altura.
        <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" aria-busy>
          <div className="space-y-3">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      ) : null}

      {q.isError && !listaLida ? (
        <Card role="alert" className="space-y-3 p-5 text-[15px] leading-snug lg:text-sm">
          <p>
            {t(
              "Não foi possível carregar os planos. Para não apagar os que já existem, criar e salvar ficam desativados até a lista carregar.",
            )}
          </p>
          <Button type="button" variant="outline" onClick={() => void q.refetch()}>
            {t("Tentar de novo")}
          </Button>
        </Card>
      ) : null}

      {listaLida && planos.length === 0 && !rascunho ? (
        <Card>
          <EmptyState
            icon={ListChecks}
            headline="Nenhum plano cadastrado ainda."
            // Secundário: o principal ("Novo plano") já está no cabeçalho, e
            // dois botões azuis numa tela vazia disputavam o mesmo clique.
            secondary={{ label: t("Criar o primeiro plano"), onClick: abrirNovo }}
          />
        </Card>
      ) : null}

      {listaLida && (planos.length > 0 || rascunho) ? (
        <div
          className={cn(
            "grid items-start gap-4",
            planos.length > 0 && "lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]",
          )}
        >
          {planos.length > 0 ? (
            // No celular o editor ocupa a tela: a lista volta ao cancelar ou salvar.
            <ul
              className={cn("space-y-3", rascunho && "max-lg:hidden")}
              aria-label={t("Planos de tarefa")}
            >
              {planos.map((plano) => {
                const selecionado = !rascunho && aberto?.id === plano.id;
                return (
                  <li key={plano.id}>
                    <button
                      type="button"
                      aria-pressed={selecionado}
                      onClick={() => {
                        setEscolhido(plano.id);
                        setRascunho(null);
                        setErro(null);
                      }}
                      className={cn(
                        "block w-full rounded-xl bg-surface p-4 text-left shadow-sm transition-[box-shadow,scale] duration-fast ease-out hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden active:scale-[0.99]",
                        selecionado && "ring-2 ring-accent-500",
                      )}
                    >
                      <span className="block truncate text-[15px] leading-snug font-semibold text-foreground lg:text-sm">
                        {plano.nome}
                      </span>
                      <span className="mt-1 block text-[15px] leading-snug text-muted-foreground lg:text-sm">
                        {resumoDoPlano(t, plano)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {rascunho ? (
            <Editor
              plano={rascunho}
              onChange={setRascunho}
              onCancelar={() => {
                setRascunho(null);
                setErro(null);
              }}
              onGuardar={guardar}
              ocupado={salvar.isPending || !listaLida}
            />
          ) : aberto ? (
            <Card className="p-5 sm:p-6" data-testid="plano-aberto">
              <h3 className="ds-titulo-de-cartao break-words text-foreground">{aberto.nome}</h3>
              {aberto.descricao ? (
                <p className="mt-1 text-[15px] leading-snug break-words text-muted-foreground lg:text-sm">
                  {aberto.descricao}
                </p>
              ) : null}

              {/* A sequência em linha do tempo: o ponto, o dia em que vence
                  (contado de quando o plano é aplicado), o passo e de quem é. */}
              <ol className="mt-5">
                {aberto.passos.map((passo) => (
                  <li key={passo.ordem} className="group/passo relative flex gap-3 pb-5 last:pb-0">
                    <span
                      aria-hidden
                      className="absolute top-4 bottom-0 left-[5px] w-0.5 rounded-full bg-surface-elevated group-last/passo:hidden"
                    />
                    <span
                      aria-hidden
                      className="relative mt-2 size-3 shrink-0 rounded-full bg-accent-500"
                    />
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="shrink-0 rounded-full bg-surface-elevated px-3 py-1 text-[13px] font-medium text-foreground tabular-nums">
                        {t("Dia {n}").replace("{n}", String(passo.vence_em_dias))}
                      </span>
                      <span className="min-w-0 flex-1 basis-40 text-[15px] leading-snug font-semibold break-words text-foreground lg:text-sm">
                        {passo.titulo}
                      </span>
                      {passo.prioridade !== "medium" ? (
                        <Badge
                          variant={
                            passo.prioridade === "low"
                              ? "neutral"
                              : passo.prioridade === "high"
                                ? "warning"
                                : "error"
                          }
                        >
                          {rotuloDaPrioridade(t, passo.prioridade)}
                        </Badge>
                      ) : null}
                      <span className="shrink-0 rounded-full bg-surface-elevated px-3 py-1 text-[13px] text-muted-foreground">
                        {typeof passo.atribuir_a === "object"
                          ? (nomes.get(passo.atribuir_a.usuario_id) ?? t("Pessoa da equipe"))
                          : t("Dono do negócio")}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                <Button type="button" variant="ghost" onClick={() => excluir(aberto)}>
                  {t("Excluir")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setErro(null);
                    setRascunho({
                      ...aberto,
                      descricao: aberto.descricao,
                      passos: aberto.passos.map((p) => ({ ...p })),
                    });
                  }}
                >
                  {t("Editar")}
                </Button>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Editor({
  plano,
  onChange,
  onCancelar,
  onGuardar,
  ocupado,
}: {
  plano: PlanoDeTarefas;
  onChange: (p: PlanoDeTarefas) => void;
  onCancelar: () => void;
  onGuardar: () => void;
  ocupado: boolean;
}) {
  const t = useT();
  const { data: members } = useAssignableMembers(true);

  function mudarPasso(indice: number, campo: Partial<PassoDePlano>) {
    onChange({
      ...plano,
      passos: plano.passos.map((p, i) => (i === indice ? { ...p, ...campo } : p)),
    });
  }

  return (
    <Card className="space-y-4 p-5 sm:p-6" data-testid="editor-do-plano">
      <div className="space-y-1">
        <Label htmlFor="plano-nome">{t("Nome do plano")}</Label>
        <Input
          id="plano-nome"
          value={plano.nome}
          onChange={(e) => onChange({ ...plano, nome: e.target.value })}
          placeholder={t("Proposta enviada")}
          maxLength={LIMITES_DO_PLANO.nome}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="plano-descricao">{t("Descrição (opcional)")}</Label>
        <Textarea
          id="plano-descricao"
          value={plano.descricao ?? ""}
          onChange={(e) => onChange({ ...plano, descricao: e.target.value })}
          maxLength={LIMITES_DO_PLANO.descricao}
          aria-describedby="plano-descricao-contador"
        />
        <p id="plano-descricao-contador" className="text-right text-xs text-muted-foreground">
          {(plano.descricao ?? "").length}/{LIMITES_DO_PLANO.descricao}
        </p>
      </div>

      <div className="space-y-3">
        <h3 className="text-[15px] font-semibold text-foreground lg:text-sm">
          {t("Passos do plano")}
        </h3>
        {plano.passos.map((passo, indice) => (
          <div key={indice} className="space-y-2 rounded-lg bg-surface-elevated/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {t("Passo")} {indice + 1}
              </span>
              <Button
                type="button"
                variant="ghost"
                onClick={() =>
                  onChange({ ...plano, passos: plano.passos.filter((_, i) => i !== indice) })
                }
              >
                {t("Remover passo")}
              </Button>
            </div>

            <div className="space-y-1">
              <Label htmlFor={`passo-titulo-${indice}`}>{t("Título")}</Label>
              <Input
                id={`passo-titulo-${indice}`}
                value={passo.titulo}
                onChange={(e) => mudarPasso(indice, { titulo: e.target.value })}
                placeholder={t("Ligar para {{contact.name}} sobre {{lead.title}}")}
                maxLength={LIMITES_DO_PLANO.tituloDoPasso}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor={`passo-prazo-${indice}`}>{t("Vence em (dias)")}</Label>
                <Input
                  id={`passo-prazo-${indice}`}
                  type="number"
                  min={0}
                  max={LIMITES_DO_PLANO.venceEmDias}
                  step={1}
                  value={passo.vence_em_dias}
                  onChange={(e) => mudarPasso(indice, { vence_em_dias: Number(e.target.value) })}
                />
              </div>

              <div className="space-y-1">
                <Label>{t("Prioridade")}</Label>
                <Select
                  value={passo.prioridade}
                  onValueChange={(v) => mudarPasso(indice, { prioridade: v as PrioridadeDaTarefa })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={rotuloDaPrioridade(t, passo.prioridade)} />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORIDADES_DA_TAREFA.map((p) => (
                      <SelectItem key={p} value={p}>
                        {rotuloDaPrioridade(t, p)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label>{t("Atribuir a")}</Label>
                <Select
                  value={
                    typeof passo.atribuir_a === "object"
                      ? passo.atribuir_a.usuario_id
                      : "dono_do_lead"
                  }
                  onValueChange={(v) =>
                    mudarPasso(indice, {
                      atribuir_a: v === "dono_do_lead" ? "dono_do_lead" : { usuario_id: v },
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Dono do negócio")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dono_do_lead">{t("Dono do negócio")}</SelectItem>
                    {(members ?? []).map((m) => (
                      <SelectItem key={m.user_id} value={m.user_id}>
                        {m.full_name ?? m.user_id.slice(0, 8)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        ))}

        <Button
          type="button"
          variant="outline"
          disabled={plano.passos.length >= LIMITES_DO_PLANO.passos}
          onClick={() => onChange({ ...plano, passos: [...plano.passos, novoPasso()] })}
        >
          {t("Adicionar passo")}
        </Button>
      </div>

      <p className="text-[13px] leading-snug text-muted-foreground">
        {t(
          "O que é salvo aqui é o que o editor de regras oferece na ação Aplicar um plano de tarefas.",
        )}
      </p>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancelar}>
          {t("Cancelar")}
        </Button>
        <Button type="button" onClick={onGuardar} disabled={ocupado}>
          {ocupado ? t("Salvando…") : t("Salvar plano")}
        </Button>
      </div>
    </Card>
  );
}
