"use client";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TableCell, TableRow } from "@/components/ui/table";
import { useT } from "@/hooks/i18n/useT";
import type { AgentRow } from "@/hooks/ai/useAgent";
import { Eye, PencilSimple, Play, Sparkle } from "@/lib/ui/icons";
import { AgentStatusBadge, deriveAgentStatus } from "./AgentStatusBadge";
import { AgentRowMenu } from "./AgentRowMenu";

interface Props {
  agent: AgentRow;
  canWrite: boolean;
}

/**
 * A linha do modelo, dizendo o que está EM VIGOR.
 *
 * Três casos, e cada um existe por um motivo medido:
 *
 *  1. versão publicada → é ela que o runtime lê (`agent-config.ts`), então é ela
 *     que a lista mostra. `ai_agents.model` não é sincronizado ao publicar.
 *  2. `provedor/modelo` → o formato do `rag_bot` legado, onde a coluna É a fonte.
 *  3. id nu → como todo `mcp_agent` nasce (`createMcpAgentAction` grava o id do
 *     catálogo). Antes, o `split("/")[0]` devolvia o próprio modelo e a lista
 *     renderizava "claude-sonnet-4-6 · claude-sonnet-4-6".
 */
/**
 * De ONDE saiu a linha acima — para a tela poder dizer isso a quem olha.
 *
 * Enxertado do PR #267 (@Lucas-BritoDev), que trazia a mesma informação num
 * módulo próprio. A regra ficou a desta função (é a que está em vigor e trata o
 * id nu do `mcp_agent` recém-criado); o que veio de lá é a EXPLICAÇÃO, que aqui
 * não existia: "anthropic · claude-sonnet-5" sozinho não diz se é o que atende
 * o cliente ou o que ficou no rascunho — e essa é exatamente a confusão que
 * custou uma depuração no modelo errado.
 */
export function origemDoModelo(agent: AgentRow): "versao_publicada" | "cadastro" {
  return agent.versao_publicada?.model ? "versao_publicada" : "cadastro";
}

export function modeloEmVigor(agent: AgentRow): string {
  const publicada = agent.versao_publicada;
  if (publicada?.model) {
    return publicada.provider ? `${publicada.provider} · ${publicada.model}` : publicada.model;
  }
  const cadastro = agent.model?.trim() ?? "";
  if (cadastro === "") return "—";
  if (!cadastro.includes("/")) return cadastro;
  const [provedor, ...resto] = cadastro.split("/");
  return `${provedor} · ${resto.join("/")}`;
}

/**
 * "Testar" só aparece para quem tem versão publicada: é o caso em que a lista
 * SABE que a aba de teste do agente abre. A lista não recebe os rascunhos, e um
 * botão que caísse na aba de configuração seria um botão que não cumpre o nome.
 */
function podeTestar(agent: AgentRow): boolean {
  return Boolean(agent.published_version_id);
}

/** As ações de uma linha: testar, editar (ou só ver) e o menu com o resto. */
function AcoesDoAgente({ agent, canWrite }: Props) {
  const t = useT();
  return (
    <>
      {podeTestar(agent) ? (
        <Button asChild variant="outline" size="sm">
          <Link href={`/app/ai/agents/${agent.id}?aba=teste`}>
            <Play aria-hidden /> {t("Testar")}
          </Link>
        </Button>
      ) : null}
      <Button asChild variant="outline" size="sm">
        <Link href={`/app/ai/agents/${agent.id}`}>
          {canWrite ? <PencilSimple aria-hidden /> : <Eye aria-hidden />}
          {canWrite ? t("Editar") : t("Visualizar")}
        </Link>
      </Button>
    </>
  );
}

function LinhaDoModelo({ agent, className }: { agent: AgentRow; className?: string }) {
  const t = useT();
  return (
    <p
      className={className}
      title={
        origemDoModelo(agent) === "versao_publicada"
          ? t("Modelo da versão publicada, o que atende o cliente.")
          : t("Modelo do cadastro; nenhuma versão publicada ainda.")
      }
    >
      {modeloEmVigor(agent)}
    </p>
  );
}

function Selos({ agent }: { agent: AgentRow }) {
  const t = useT();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <AgentStatusBadge status={deriveAgentStatus(agent)} />
      {agent.is_default ? (
        <Badge variant="neutral" className="whitespace-nowrap">
          {t("default")}
        </Badge>
      ) : null}
    </span>
  );
}

/** O agente como cartão: é assim que a lista aparece no celular. */
export function AgentCard({ agent, canWrite }: Props) {
  const t = useT();

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-700"
        >
          <Sparkle size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="ds-titulo-de-cartao truncate" title={agent.name}>
            {agent.name}
          </h3>
          <LinhaDoModelo agent={agent} className="truncate text-[13px] text-muted-foreground" />
          <div className="mt-1.5">
            <Selos agent={agent} />
          </div>
        </div>
        {canWrite ? <AgentRowMenu agent={agent} /> : null}
      </div>
      {agent.description ? (
        <p className="line-clamp-2 text-[13px] text-muted-foreground">{agent.description}</p>
      ) : null}
      <dl className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-[13px]">
        <div>
          <dt className="text-muted-foreground">{t("Tipo")}</dt>
          {/* O nome do tipo, não o código (`mcp_agent`, `rag_bot`): passo 1.5 do pós-virada. */}
          <dd>{agent.kind === "mcp_agent" ? t("Atende e age") : t("Só responde")}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("Prioridade")}</dt>
          <dd className="tabular-nums">{agent.priority ?? "—"}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <AcoesDoAgente agent={agent} canWrite={canWrite} />
      </div>
    </Card>
  );
}

/** O agente como linha da tabela: é assim que a lista aparece no computador. */
export function LinhaDoAgente({ agent, canWrite }: Props) {
  const t = useT();

  return (
    <TableRow data-agente={agent.id}>
      <TableCell className="max-w-0 w-[38%] py-3.5">
        <p className="truncate text-[15px] font-semibold text-foreground" title={agent.name}>
          {agent.name}
        </p>
        <LinhaDoModelo agent={agent} className="truncate text-[13px] text-muted-foreground" />
      </TableCell>
      <TableCell>
        <Selos agent={agent} />
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {agent.kind === "mcp_agent" ? t("Atende e age") : t("Só responde")}
      </TableCell>
      <TableCell numerico>{agent.priority ?? "—"}</TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-2">
          <AcoesDoAgente agent={agent} canWrite={canWrite} />
          {canWrite ? <AgentRowMenu agent={agent} /> : null}
        </div>
      </TableCell>
    </TableRow>
  );
}
