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

/** Sigla que se escreve em maiúsculas no nome do modelo. */
const SIGLAS_DE_MODELO = new Set(["gpt", "ai", "llm", "r1", "v3"]);

/**
 * O nome do modelo como se lê: "claude-sonnet-4-6" vira "Claude Sonnet 4.6",
 * "gemini-2.5-flash" vira "Gemini 2.5 Flash". O provedor sai (o nome do modelo
 * já diz de quem é) e a data de versão no fim ("-20241022") também. É só
 * apresentação: `modeloEmVigor` segue devolvendo o valor gravado, que vai no
 * `title` para quem precisa conferir.
 */
export function nomeLegivelDoModelo(bruto: string): string {
  const semProvedor = (bruto.includes(" · ") ? bruto.split(" · ").pop() : bruto) ?? "";
  const id = (semProvedor.includes("/") ? semProvedor.split("/").pop() : semProvedor)?.trim() ?? "";
  if (id === "" || id === "—") return "—";
  const pedacos = id
    .split(/[-_\s]+/)
    .filter((p) => p !== "" && !/^\d{8}$/.test(p) && p !== "latest");
  const palavras: string[] = [];
  for (const pedaco of pedacos) {
    const anterior = palavras[palavras.length - 1];
    // "4-6" é "4.6": dois números seguidos são uma versão.
    if (/^\d+$/.test(pedaco) && anterior && /^\d+(\.\d+)*$/.test(anterior)) {
      palavras[palavras.length - 1] = `${anterior}.${pedaco}`;
      continue;
    }
    if (SIGLAS_DE_MODELO.has(pedaco.toLowerCase())) {
      palavras.push(pedaco.toUpperCase());
      continue;
    }
    // "o3", "o4" são nomes da OpenAI em minúscula.
    palavras.push(
      /^[a-z]/.test(pedaco) && !/^o\d/.test(pedaco)
        ? pedaco[0]!.toUpperCase() + pedaco.slice(1)
        : pedaco,
    );
  }
  return palavras.length > 0 ? palavras.join(" ") : id;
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
      title={`${modeloEmVigor(agent)}. ${
        origemDoModelo(agent) === "versao_publicada"
          ? t("Modelo da versão publicada, o que atende o cliente.")
          : t("Modelo do cadastro; nenhuma versão publicada ainda.")
      }`}
    >
      {nomeLegivelDoModelo(modeloEmVigor(agent))}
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
          {t("Padrão")}
        </Badge>
      ) : null}
    </span>
  );
}

/**
 * O agente como cartão: é assim que a lista aparece no celular. Curto, como no
 * desenho: ícone, nome, o modelo com o selo na mesma linha, e tipo e prioridade
 * numa linha secundária; a descrição fica na tela do agente.
 *
 * O cartão inteiro é o link para o agente (o nome estica o alvo por cima do
 * cartão), então o "Editar" sozinho deixou de ocupar uma linha cheia: os
 * botões só aparecem quando há dois caminhos, o de testar e o de editar. Antes
 * eram 190px por agente e cabiam três e meio na tela.
 */
export function AgentCard({ agent, canWrite }: Props) {
  const t = useT();

  return (
    <Card className="relative flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-700"
        >
          <Sparkle size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            className="truncate text-[15px] leading-snug font-bold text-foreground lg:text-sm"
            title={agent.name}
          >
            <Link
              href={`/app/ai/agents/${agent.id}`}
              className="rounded-sm after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {agent.name}
            </Link>
          </h3>
          <div className="flex min-w-0 items-center gap-2">
            <LinhaDoModelo
              agent={agent}
              className="min-w-0 truncate text-[13px] text-muted-foreground"
            />
            <span className="shrink-0">
              <Selos agent={agent} />
            </span>
          </div>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {/* O nome do tipo, não o código (`mcp_agent`, `rag_bot`): passo 1.5 do pós-virada. */}
            {agent.kind === "mcp_agent" ? t("Atende e age") : t("Só responde")}
            {" · "}
            {t("Prioridade")} <span className="tabular-nums">{agent.priority ?? "—"}</span>
          </p>
        </div>
        {/* Por cima do link que cobre o cartão: o menu segue sendo dele. */}
        {canWrite ? (
          <span className="relative z-10">
            <AgentRowMenu agent={agent} />
          </span>
        ) : null}
      </div>
      {podeTestar(agent) ? (
        <div className="relative z-10 grid grid-cols-2 gap-2">
          <AcoesDoAgente agent={agent} canWrite={canWrite} />
        </div>
      ) : null}
    </Card>
  );
}

/** O agente como linha da tabela: é assim que a lista aparece no computador. */
export function LinhaDoAgente({ agent, canWrite }: Props) {
  const t = useT();

  return (
    <TableRow data-agente={agent.id}>
      <TableCell className="w-[38%] max-w-0 py-3.5">
        <p className="truncate text-[15px] font-bold text-foreground lg:text-sm" title={agent.name}>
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
