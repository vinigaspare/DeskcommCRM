"use client";

import { useT } from "@/hooks/i18n/useT";
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { AcervoSearch } from "@/components/inbox/AcervoSearch";
import { useRealtimeChannel } from "@/hooks/realtime/useRealtimeChannel";
import {
  chaveQueryKey,
  sourcesQueryKey,
  useArquivarSource,
  useEstadoDaChave,
  useKnowledgeSources,
  useReindexAll,
  useReindexSource,
  type SourceRow,
} from "@/hooks/ai/useKnowledgeSources";
import { KnowledgeSourceCard } from "@/components/ai/KnowledgeSourceCard";
import { NovoMaterialDialog } from "@/components/ai/NovoMaterialDialog";
import {
  ChaveDeConhecimento,
  type EstadoDaChave,
} from "@/components/ai/ChaveDeConhecimento";
import { StatusDaBase } from "@/components/ai/StatusDaBase";
import type { AgenteQueUsa } from "@/lib/ai/knowledge/agentes-que-usam";
import { Plus, ArrowsClockwise, BookOpen, UploadSimple } from "@/lib/ui/icons";

export type { AgenteQueUsa };

interface Props {
  /** A fileira Materiais, Revisão e Memória, já desenhada pela página de servidor. */
  fileira?: ReactNode;
  initialSources: SourceRow[];
  initialChave: EstadoDaChave;
  agentes: AgenteQueUsa[];
  /** Trechos de conversa esperando revisão antes de o agente usar (migration 9974). */
  pendentesDeRevisao?: number;
}

export function AcervoClient({ fileira, initialSources, initialChave, agentes, pendentesDeRevisao = 0 }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const [novoAberto, setNovoAberto] = useState(false);

  const { data: sources } = useKnowledgeSources({ initialData: initialSources });
  const { data: chave } = useEstadoDaChave(initialChave);
  const reindex = useReindexSource();
  const reindexAll = useReindexAll();
  const arquivar = useArquivarSource();

  const recarregar = useCallback(() => {
    qc.invalidateQueries({ queryKey: sourcesQueryKey() });
    qc.invalidateQueries({ queryKey: chaveQueryKey() });
  }, [qc]);

  // Pelo hook compartilhado: `.channel()` cru assina como ANÔNIMO (o cookie de
  // sessão é httpOnly) — recebe "ok" e nunca entrega. Aqui o efeito era a lista
  // não atualizar sozinha quando o worker terminava de preparar o material, que
  // é justamente o momento em que a pessoa está olhando para a tela.
  useRealtimeChannel({
    name: "acervo-de-conhecimento",
    postgresChanges: { event: "*", schema: "public", table: "ai_knowledge_sources" },
    onChange: recarregar,
  });

  const lista = (sources ?? []).filter((s) => s.status !== "archived");
  const arquivados = (sources ?? []).filter((s) => s.status === "archived");
  const estado = chave ?? initialChave;

  function usadoPor(sourceId: string): string[] {
    return agentes.filter((a) => a.materiais.includes(sourceId)).map((a) => a.nome);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Os dois botões da tela moram no cabeçalho da casca. No celular ficam só
          com o ícone, ao lado do título. */}
      <NoCabecalho>
        {lista.length > 0 ? (
          <Button
            variant="secondary"
            onClick={() => reindexAll.mutate()}
            disabled={reindexAll.isPending || !estado.pode_indexar}
            aria-label={t("Preparar tudo de novo")}
            className="max-md:w-11 max-md:px-0"
            data-testid="acervo-reindexar-tudo"
          >
            <ArrowsClockwise className={reindexAll.isPending ? "animate-spin" : undefined} aria-hidden />
            <span className="max-md:sr-only">
              {reindexAll.isPending ? t("Preparando…") : t("Preparar tudo de novo")}
            </span>
          </Button>
        ) : null}
        <Button
          onClick={() => setNovoAberto(true)}
          aria-label={t("Adicionar material")}
          className="max-md:w-11 max-md:px-0"
          data-testid="acervo-adicionar"
        >
          <Plus weight="bold" aria-hidden />
          <span className="max-md:sr-only">{t("Adicionar material")}</span>
        </Button>
      </NoCabecalho>

      {/* A contagem só aparece quando há material: sem nenhum, o estado vazio
          logo abaixo já diz isso, e a frase solta repetia. */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {fileira}
        {lista.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {`${lista.length} ${lista.length === 1 ? t("material") : t("materiais")} ${t("no acervo.")}`}
          </p>
        ) : null}
      </div>

      <ChaveDeConhecimento estado={estado} onChaveCadastrada={recarregar} />
      <StatusDaBase materiais={lista} podeIndexar={estado.pode_indexar} />

      {pendentesDeRevisao > 0 ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warning-bg px-4 py-3 text-sm text-warning-fg"
          data-testid="acervo-revisao-pendente"
        >
          <p>
            {pendentesDeRevisao}{" "}
            {pendentesDeRevisao === 1
              ? t("trecho de conversa espera revisão antes de o agente usar.")
              : t("trechos de conversa esperam revisão antes de o agente usar.")}
          </p>
          <Link
            href="/app/ai/knowledge/revisao"
            className="inline-flex min-h-11 items-center font-semibold underline-offset-2 hover:underline focus-visible:underline lg:min-h-0"
          >
            {t("Revisar agora")}
          </Link>
        </div>
      ) : null}

      <NovoMaterialDialog
        aberto={novoAberto}
        onFechar={() => setNovoAberto(false)}
        onCriado={recarregar}
        podeIndexar={estado.pode_indexar}
      />

      {lista.length === 0 ? (
        <Card data-testid="acervo-vazio">
          <EmptyState
            icon={BookOpen}
            headline={t("O agente ainda não conhece o seu negócio")}
            subcopy={t(
              "Comece pelo que ele mais vai precisar: as perguntas que se repetem, e a política que você mais explica. Ele passa a consultar isso antes de responder, em vez de improvisar.",
            )}
            // Secundário: "Adicionar material" já é o principal do cabeçalho
            // (DESIGN.md, seção 6, regra 12).
            secondary={{ label: t("Adicionar o primeiro material"), onClick: () => setNovoAberto(true) }}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {/* Cada cartão LINKAR para a leitura do material: era o que faltava
                para a equipe não precisar de um sistema externo para consultar o
                que já está guardado aqui. */}
            {lista.map((s) => (
              <KnowledgeSourceCard
                key={s.id}
                source={s}
                usadoPor={usadoPor(s.id)}
                href={`/app/ai/knowledge/sources/${s.id}`}
                isReindexing={reindex.isPending && reindex.variables === s.id}
                onReindex={() => reindex.mutate(s.id)}
                onArquivar={() => arquivar.mutate(s.id)}
                onMudou={recarregar}
              />
            ))}
            {/* O último cartão da grade convida a pôr mais um. Abre o mesmo
                diálogo do botão do cabeçalho; arrastar arquivo não existe. */}
            <button
              type="button"
              onClick={() => setNovoAberto(true)}
              data-testid="acervo-adicionar-cartao"
              className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-accent-500/50 bg-accent-soft/40 p-5 text-center text-sm text-muted-foreground transition-colors duration-fast ease-out hover:bg-accent-soft focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <UploadSimple className="size-6 text-accent-500" aria-hidden />
              {t("Adicione um PDF, uma planilha em CSV ou um texto")}
            </button>
          </div>

          {/* A mesma busca que a IA faz, ao lado dos materiais: quem acabou de
              subir um documento pergunta e vê de onde a resposta sairia. */}
          <Card className="flex flex-col gap-3 p-4 sm:p-5" data-testid="acervo-teste">
            <div className="space-y-1">
              <h3 className="ds-titulo-de-cartao">{t("Teste o que a IA sabe")}</h3>
              <p className="text-sm text-muted-foreground">
                {t("Pergunte como um cliente perguntaria e veja os trechos que o agente encontra.")}
              </p>
            </div>
            <AcervoSearch />
          </Card>
        </div>
      )}

      {arquivados.length > 0 ? (
        <Card className="p-4 sm:p-5">
          <details data-testid="acervo-arquivados">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium lg:min-h-0">
              {arquivados.length}{" "}
              {arquivados.length === 1 ? t("arquivado") : t("arquivados")}
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              {t(
                "Material arquivado não é consultado por nenhum assistente, e não é apagado — o histórico do que o agente já soube continua existindo.",
              )}
            </p>
            <ul className="mt-3 space-y-1 text-sm">
              {arquivados.map((s) => (
                <li key={s.id} className="text-muted-foreground">
                  {s.name}
                </li>
              ))}
            </ul>
          </details>
        </Card>
      ) : null}
    </div>
  );
}
