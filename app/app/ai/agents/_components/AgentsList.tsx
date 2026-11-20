"use client";
import { useMemo, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@/components/empty/EmptyState";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MagnifyingGlass, Plus, Robot } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";
import { useAgentsList } from "@/hooks/ai/useAgents";
import type { AgentRow } from "@/hooks/ai/useAgent";
import { AgentCard, LinhaDoAgente } from "./AgentCard";
import { AgentsListFilters, type StatusFilter } from "./AgentsListFilters";
import { deriveAgentStatus } from "./AgentStatusBadge";

interface Props {
  initialData: AgentRow[];
  canWrite: boolean;
}

const NOVO_AGENTE = "/app/ai/agents/new";

/**
 * O esqueleto ocupa o lugar do que vai chegar: três linhas da tabela no
 * computador e três cartões no celular, com a altura de cada um.
 */
function EsqueletoDaLista() {
  return (
    <div aria-hidden data-testid="agentes-carregando">
      <Card className="hidden flex-col gap-2 p-3 md:flex">
        <Skeleton className="h-10 w-full rounded-lg" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[68px] w-full rounded-lg" />
        ))}
      </Card>
      <div className="flex flex-col gap-3 md:hidden">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[212px] w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function AgentsList({ initialData, canWrite }: Props) {
  const t = useT();
  const { data, isLoading } = useAgentsList({ initialData });
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const agents = useMemo(() => data ?? [], [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents.filter((a) => {
      const s = deriveAgentStatus(a);
      // Filtrar por "Arquivado" já é pedir os arquivados: sem isso a situação
      // devolvia lista vazia até a pessoa marcar a caixa também.
      if (!showArchived && status !== "archived" && s === "archived") return false;
      if (status !== "all" && s !== status) return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [agents, status, query, showArchived]);

  function limparFiltros() {
    setStatus("all");
    setQuery("");
  }

  // O botão principal da tela mora no cabeçalho da casca. No celular fica só o
  // ícone, ao lado do título; o nome acessível é o mesmo.
  const noCabecalho = canWrite ? (
    <NoCabecalho>
      <Button asChild aria-label={t("Novo agente")} className="max-md:w-11 max-md:px-0">
        <Link href={NOVO_AGENTE} data-testid="novo-agente">
          <Plus weight="bold" aria-hidden />{" "}
          <span className="max-md:sr-only">{t("Novo agente")}</span>
        </Link>
      </Button>
    </NoCabecalho>
  ) : null;

  if (isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <h2 className="sr-only">{t("Agentes")}</h2>
        {noCabecalho}
        <Skeleton className="h-11 w-full rounded-full md:w-80 lg:h-9" />
        <EsqueletoDaLista />
      </div>
    );
  }

  if (agents.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <h2 className="sr-only">{t("Agentes")}</h2>
        {noCabecalho}
        <Card data-testid="agentes-vazio">
          <EmptyState
            icon={Robot}
            headline={t("Nenhum agente configurado")}
            subcopy={t(
              "Crie um agente para responder a conversas no WhatsApp com IA. Você configura prompt, tools, gatilhos e janela de contexto.",
            )}
            primary={canWrite ? { label: t("Novo agente"), href: NOVO_AGENTE } : undefined}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <h2 className="sr-only">{t("Agentes")}</h2>
      {noCabecalho}
      <AgentsListFilters
        status={status}
        onStatusChange={setStatus}
        query={query}
        onQueryChange={setQuery}
        showArchived={showArchived}
        onShowArchivedChange={setShowArchived}
      />

      {filtered.length === 0 ? (
        <Card data-testid="agentes-sem-resultado">
          <EmptyState
            icon={MagnifyingGlass}
            headline={t("Nenhum agente corresponde aos filtros atuais.")}
            primary={{ label: t("Limpar filtros"), onClick: limparFiltros }}
          />
        </Card>
      ) : (
        <>
          {/* Computador: uma tabela num cartão só. */}
          <Card className="hidden p-2 md:block" data-testid="agentes-tabela">
            <Table>
              {/* Cabeçalho numa faixa cinza arredondada dentro do cartão, texto
                  em cor de corpo, como no desenho. */}
              <TableHeader className="[&_th]:text-[13px] [&_th]:font-medium [&_th]:text-foreground [&_th:first-child]:rounded-l-lg [&_th:last-child]:rounded-r-lg [&_tr]:border-0">
                <TableRow className="bg-surface-elevated hover:bg-surface-elevated">
                  <TableHead>{t("Agente")}</TableHead>
                  <TableHead>{t("Situação")}</TableHead>
                  <TableHead>{t("Tipo")}</TableHead>
                  <TableHead numerico>{t("Prioridade")}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t("Ações")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((agent) => (
                  <LinhaDoAgente key={agent.id} agent={agent} canWrite={canWrite} />
                ))}
              </TableBody>
            </Table>
          </Card>
          {/* Celular: um cartão por agente. */}
          <ul className="flex flex-col gap-3 md:hidden" data-testid="agentes-cartoes">
            {filtered.map((agent) => (
              <li key={agent.id}>
                <AgentCard agent={agent} canWrite={canWrite} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
