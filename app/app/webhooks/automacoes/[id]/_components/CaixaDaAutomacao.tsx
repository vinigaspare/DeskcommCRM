"use client";

import { useQuery } from "@tanstack/react-query";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";

import { apiClient } from "@/lib/api/client";
import { GATILHO_DE_DATA_DO_FUNIL } from "@/lib/automation/gatilho-de-data-do-funil";
import { GATILHO_ETAPA_PARADA, GATILHO_SILENCIO } from "@/lib/automation/gatilhos-de-tempo";
import {
  GATILHO_DE_BOTAO,
  GATILHO_DE_COMENTARIO,
  GATILHO_DE_DM,
} from "@/lib/automation/gatilhos-do-instagram";
import { botoesDeFluxo, palavrasDoTexto } from "@/lib/automation/tela-do-gatilho-do-instagram";
import { useAutomationRules } from "@/hooks/webhooks/useAutomationRules";
import { OPERADORES_SEM_VALOR } from "@/lib/automation/conditions";
import { PASSO_ESPERAR, PASSO_SE, textoDaEspera } from "@/lib/automation/passos";
import { ROTULO_DO_MOTIVO, type MotivoDaLigacao } from "@/lib/voice/ligacao-ia/missao";
import {
  SAIDA_DEPOIS,
  type DadosDaCaixa,
  type ExtrasDaTela,
  type TipoDeCaixa,
} from "@/lib/automation/desenho-da-regra";
import { camposDoFunil } from "@/lib/leads/campos-do-funil";
import { cn } from "@/lib/utils";
import { useT } from "@/hooks/i18n/useT";
import { useAgentsList } from "@/hooks/ai/useAgents";
import type { FollowupFlowPointerRow } from "@/hooks/followup/useFollowupFlows";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import {
  usePipelineStages,
  usePipelines,
  useWebhookSources,
} from "@/hooks/webhooks/useWebhookSources";
import type { PlanoDeTarefas } from "@/lib/tarefas/plano";
import {
  CAMPOS_DO_FLUXO,
  CURATED_FIELDS,
  OP_LABELS,
  type Op,
} from "@/app/app/webhooks/_components/RuleEditor";
import {
  ACTION_LABELS,
  TRIGGER_LABELS,
  type ActionType,
  type TriggerEvent,
} from "@/app/app/webhooks/_components/labels";
import { ROTULO_DA_ORIGEM } from "@/app/app/webhooks/_components/ConfigDoGatilhoDoInstagram";

import { TextoComVariaveis } from "@/app/app/campaigns/_components/TextoComVariaveis";

import {
  VISUAL_DAS_CONDICOES,
  VISUAL_DO_GATILHO,
  fraseDoGatilhoSemQuando,
  visualDaAcao,
} from "./visual";

/**
 * O que o canvas põe em cada caixa: os dados da regra mais o que é só de tela —
 * `etapa` ("Quando", "Se", "Então · Ação 2") e `eventoDaRegra`, que a caixa de
 * condições precisa para nomear o campo.
 */
export type DadosNaTela = DadosDaCaixa & ExtrasDaTela;
export type NoDaAutomacao = Node<DadosNaTela, TipoDeCaixa>;

const cfg = (c: Record<string, unknown>, k: string) =>
  typeof c[k] === "string" ? (c[k] as string) : "";

/* ───────────── descrições que dependem de nomes cadastrados ───────────── */

function DescricaoDoMover({ config }: { config: Record<string, unknown> }) {
  const t = useT();
  const { data: funis } = usePipelines();
  const { data: quadro } = usePipelineStages(cfg(config, "pipeline_id") || null);
  const funil = funis?.data?.find((p) => p.id === config.pipeline_id);
  const etapa = quadro?.data?.stages.find((s) => s.id === config.stage_id);
  if (!funil || !etapa) return <>{t("Escolha o funil e a etapa")}</>;
  return <>{`${funil.name} › ${etapa.name}`}</>;
}

function DescricaoDoAtendente({ config }: { config: Record<string, unknown> }) {
  const t = useT();
  const { data: membros } = useAssignableMembers(true);
  const nomeDe = (userId: unknown) => {
    const membro = membros?.find((m) => m.user_id === userId);
    return membro ? (membro.full_name ?? membro.user_id.slice(0, 8)) : null;
  };
  // #2041 — no rodízio, a caixa mostra a fila na ordem em vez de uma pessoa só.
  if (config.modo === "rodizio") {
    const fila = Array.isArray(config.fila) ? (config.fila as Array<{ user_id?: unknown }>) : [];
    const nomes = fila.map((p) => nomeDe(p.user_id)).filter((n): n is string => n !== null);
    return (
      <>
        {nomes.length ? `${t("Rodízio")}: ${nomes.join(", ")}` : t("Escolha quem entra no rodízio")}
      </>
    );
  }
  return <>{nomeDe(config.user_id) ?? t("Escolha o atendente")}</>;
}

function DescricaoDaMensagemPelaIa({ config }: { config: Record<string, unknown> }) {
  const t = useT();
  const { data: agentes } = useAgentsList();
  const agente = agentes?.find((a) => a.id === config.agent_id);
  const instrucao = cfg(config, "instruction").trim();
  return (
    <>{`${agente ? agente.name : t("Escolha o agente")}${instrucao ? ` · ${instrucao}` : ""}`}</>
  );
}

/** Mesma chave e mesma busca do seletor de fluxo do editor: o cache é um só. */
function DescricaoDoFluxo({ config }: { config: Record<string, unknown> }) {
  const t = useT();
  const { data } = useQuery({
    queryKey: ["followup", "flows", "list"],
    queryFn: async () => {
      const res = await apiClient.get<{ data: FollowupFlowPointerRow[] }>(
        "/api/v1/ai/followup-flows",
      );
      return res.data;
    },
  });
  const fluxo = (data ?? []).find((f) => f.id === config.flow_pointer_id);
  return <>{fluxo ? fluxo.name : t("Escolha o fluxo de follow-up")}</>;
}

/** Mesma chave e mesma busca do seletor de plano do editor. */
function DescricaoDoPlano({ config }: { config: Record<string, unknown> }) {
  const t = useT();
  const { data } = useQuery({
    queryKey: ["settings", "task-plans"],
    queryFn: async () =>
      (await apiClient.get<{ data: { planos: PlanoDeTarefas[] } }>("/api/v1/settings/task-plans"))
        .data,
  });
  const plano = data?.planos.find((p) => p.id === config.plano_id);
  return <>{plano ? plano.nome : t("Escolha o plano de tarefas")}</>;
}

function DescricaoDaAcao({ tipo, config }: { tipo: string; config: Record<string, unknown> }) {
  const t = useT();
  switch (tipo as ActionType) {
    case "create_or_move_lead":
      return <DescricaoDoMover config={config} />;
    case "assign_owner":
      return <DescricaoDoAtendente config={config} />;
    case "send_ai_message":
      return <DescricaoDaMensagemPelaIa config={config} />;
    case "start_message_flow":
      return <DescricaoDoFluxo config={config} />;
    case "apply_task_plan":
      return <DescricaoDoPlano config={config} />;
    case "send_whatsapp_message": {
      const texto = cfg(config, "template").trim();
      // As variáveis saem legíveis ("Primeiro nome"), não como o código digitado.
      return texto ? (
        <>
          “<TextoComVariaveis texto={texto} className="bg-surface-elevated" />”
        </>
      ) : (
        <>{t("Escreva a mensagem")}</>
      );
    }
    // O e-mail de saída não tinha caso: o cartão caía no `tipo` cru e dizia « send_email » em todo idioma.
    case "send_email": {
      const assunto = cfg(config, "assunto").trim();
      return <>{assunto ? `“${assunto}”` : t("Escreva o e-mail")}</>;
    }
    // #2642 — mesmo defeito do e-mail: sem caso, o cartão dizia « notify_team » cru.
    case "notify_team":
      return <>{t("WhatsApp da equipe")}</>;
    // Nautilus (9922): o nome da regra só existe no servidor; o cartão diz o que falta.
    case "send_platform_event":
      return <>{cfg(config, "regra_id") ? t("Regra de evento escolhida") : t("Escolha a regra")}</>;
    // Nautilus 6.6: o motivo da ligação, e quanto antes do horário quando é confirmação.
    case "call_with_ai": {
      const motivo = cfg(config, "motivo") as MotivoDaLigacao;
      const horas = typeof config.horas_antes === "number" ? config.horas_antes : null;
      return (
        <>
          {t(ROTULO_DO_MOTIVO[motivo] ?? "Escolha o motivo")}
          {horas ? ` · ${horas}h ${t("antes")}` : ""}
        </>
      );
    }
    case "add_tag": {
      const tags = Array.isArray(config.tags) ? (config.tags as unknown[]).map(String) : [];
      return <>{tags.length ? tags.join(", ") : t("Escreva pelo menos uma tag")}</>;
    }
    case "call_webhook":
      return <>{cfg(config, "url").trim() || t("Informe o endereço")}</>;
    // Nautilus (9915): a primeira resposta, e quantas mais são sorteadas com ela.
    case "instagram_reply_comment": {
      const respostas = Array.isArray(config.respostas)
        ? (config.respostas as unknown[]).map(String).filter((r) => r.trim())
        : [];
      if (respostas.length === 0) return <>{t("Escreva pelo menos uma resposta")}</>;
      return (
        <>
          {respostas.length > 1
            ? `“${respostas[0]}” +${respostas.length - 1}`
            : `“${respostas[0]}”`}
        </>
      );
    }
    case "instagram_send_dm": {
      const texto = cfg(config, "mensagem").trim();
      // Nautilus (9916): quantos botões a DM leva.
      const botoes = Array.isArray(config.botoes) ? config.botoes.length : 0;
      const frase = texto ? `“${texto}”` : t("Escreva a mensagem");
      if (botoes === 0) return <>{frase}</>;
      return <>{`${frase} · ${botoes} ${botoes === 1 ? t("botão") : t("botões")}`}</>;
    }
    case "create_task": {
      const titulo = cfg(config, "titulo").trim() || t("Sem título");
      const dias = typeof config.vence_em_dias === "number" ? config.vence_em_dias : 0;
      // O título da tarefa pode trazer variável ("Remarcar com {{contact.name}}"):
      // sai em pastilha legível, como na mensagem.
      return (
        <>
          <TextoComVariaveis texto={titulo} className="bg-surface-elevated" />
          {` · ${dias ? `${t("vence em")} ${dias} ${dias === 1 ? t("dia") : t("dias")}` : t("vence hoje")}`}
        </>
      );
    }
  }
  return <>{tipo}</>;
}

/** Nautilus: a frase do "se" — a primeira condição, e quantas mais. */
function DescricaoDoSe({ config, evento }: { config: Record<string, unknown>; evento: string }) {
  const t = useT();
  const condicoes = Array.isArray(config.condicoes)
    ? (config.condicoes as Array<{ field?: string; op?: string; value?: string }>)
    : [];
  const primeira = condicoes[0];
  if (!primeira?.field) return <>{t("Escolha as condições")}</>;
  const campo = [...(CURATED_FIELDS[evento as TriggerEvent] ?? []), ...CAMPOS_DO_FLUXO].find(
    (c) => c.value === primeira.field,
  );
  const op = primeira.op
    ? t(campo?.lista && primeira.op === "contains" ? "tem a tag" : OP_LABELS[primeira.op as Op])
    : "";
  const valor =
    campo?.kind === "sim_nao"
      ? primeira.value === "sim"
        ? t("sim")
        : t("não")
      : (primeira.value ?? "");
  const alvo = `${campo ? t(campo.label) : primeira.field} ${op}`;
  const frase = OPERADORES_SEM_VALOR.has(primeira.op as Op) ? alvo : `${alvo} “${valor}”`;
  const juncao = config.combinar === "qualquer" ? t("ou") : t("e");
  return <>{condicoes.length > 1 ? `${frase} ${juncao} +${condicoes.length - 1}` : frase}</>;
}

function DescricaoDoGatilho({ dados }: { dados: Extract<DadosDaCaixa, { kind: "gatilho" }> }) {
  const t = useT();
  const { data: regras } = useAutomationRules();
  const { data: fontes } = useWebhookSources();
  const { data: funis } = usePipelines();
  const evento = dados.evento as TriggerEvent | "";
  if (!evento) return <>{t("Escolha o que dispara a automação")}</>;
  // A frase do evento é o TÍTULO da caixa (`tituloDoGatilho`); aqui sobra o
  // detalhe. Repeti-la embaixo fazia a caixa dizer "Quando" três vezes.
  let detalhe = "";
  if (evento === "lead.created") {
    const fonte = fontes?.data?.find((f) => f.id === dados.tela.fonte);
    detalhe = dados.tela.fonte ? (fonte ? fonte.name : t("Fonte removida")) : t("Qualquer fonte");
  } else if (evento === GATILHO_DE_DATA_DO_FUNIL) {
    const funil = funis?.data?.find((p) => p.id === dados.tela.data.pipeline_id);
    const campo = funil
      ? camposDoFunil(funil.settings ?? null).find((c) => c.key === dados.tela.data.campo)
      : undefined;
    detalhe = campo
      ? `${campo.label} · N = ${dados.tela.data.dias}`
      : t("Escolha o funil e o campo de data");
  } else if (evento === GATILHO_SILENCIO || evento === GATILHO_ETAPA_PARADA) {
    detalhe = `N = ${dados.tela.tempo.dias}`;
  } else if (evento === GATILHO_DE_BOTAO) {
    // Nautilus (9916): o título do botão escolhido, lido da automação que o tem.
    const { regra_id, botao_id } = dados.tela.instagram;
    const regraDoBotao = regras?.data?.find((r) => r.id === regra_id);
    const botao = regraDoBotao
      ? botoesDeFluxo(regraDoBotao.actions).find((b) => b.id === botao_id)
      : undefined;
    detalhe =
      !regra_id || !botao_id
        ? t("Escolha a automação e o botão")
        : botao
          ? `“${botao.titulo}”`
          : t("Botão escolhido");
  } else if (evento === GATILHO_DE_COMENTARIO || evento === GATILHO_DE_DM) {
    // Nautilus (9915): de onde vem (posts ou origem) e as palavras, se houver.
    const { posts, palavras, origem } = dados.tela.instagram;
    const onde =
      evento === GATILHO_DE_COMENTARIO
        ? posts.length === 0
          ? t("Qualquer post")
          : `${posts.length} ${posts.length === 1 ? t("post") : t("posts")}`
        : t(ROTULO_DA_ORIGEM[origem]);
    const lista = palavrasDoTexto(palavras);
    detalhe = lista.length ? `${onde} · “${lista.join(", ")}”` : onde;
  }
  return detalhe ? <>{detalhe}</> : null;
}

/** O título da caixa do gatilho: a frase do evento, sem o "Quando" que o rótulo de cima já diz. */
function tituloDoGatilho(evento: string, t: (texto: string) => string): string {
  if (!evento) return t("Gatilho");
  return fraseDoGatilhoSemQuando(t(TRIGGER_LABELS[evento as TriggerEvent] ?? evento));
}

/** O gatilho tem descrição só quando há detalhe (fonte, campo, botão...) ou falta escolher o evento. */
function gatilhoTemDetalhe(dados: Extract<DadosDaCaixa, { kind: "gatilho" }>): boolean {
  const evento = dados.evento;
  if (!evento) return true;
  return (
    evento === "lead.created" ||
    evento === GATILHO_DE_DATA_DO_FUNIL ||
    evento === GATILHO_SILENCIO ||
    evento === GATILHO_ETAPA_PARADA ||
    evento === GATILHO_DE_BOTAO ||
    evento === GATILHO_DE_COMENTARIO ||
    evento === GATILHO_DE_DM
  );
}

function DescricaoDasCondicoes({
  dados,
  evento,
}: {
  dados: Extract<DadosDaCaixa, { kind: "condicoes" }>;
  evento: string;
}) {
  const t = useT();
  const { data: funis } = usePipelines();
  const padrao = funis?.data?.find((p) => p.is_default) ?? funis?.data?.[0] ?? null;
  const { data: quadro } = usePipelineStages(padrao?.id ?? null);
  // `is_empty`/`is_not_empty` não pedem valor: contá-los por `value.trim()`
  // dizia "nenhuma condição completa" para uma caixa que TEM condição — e a
  // caixa passava a prometer "roda em todo evento" para a regra que só dispara
  // quando o campo está vazio (#2727).
  const completas = dados.linhas.filter(
    (l) => l.field.trim() && (OPERADORES_SEM_VALOR.has(l.op) || l.value.trim()),
  );
  // O grupo do topo não é desenhável: a caixa diz o que é, em vez de mentir.
  if (dados.grupoPreservado) return <>{t("Grupo de condições que este desenho não edita")}</>;
  if (completas.length === 0) return <>{t("Nenhuma condição completa: roda em todo evento")}</>;
  const campos = CURATED_FIELDS[evento as TriggerEvent] ?? [];
  const primeira = completas[0]!;
  const campo = campos.find((c) => c.value === primeira.field);
  const op = t(
    campo?.lista && primeira.op === "contains" ? "tem a tag" : OP_LABELS[primeira.op as Op],
  );
  const valor =
    campo?.kind === "stage"
      ? (quadro?.data?.stages.find((s) => s.id === primeira.value)?.name ?? primeira.value)
      : primeira.value;
  // `esta vazio`/`esta preenchido` não pedem valor: a frase termina no operador,
  // sem o trecho do valor — montá-lo dizia « Nome do lead está vazio “” » (#2727).
  const alvo = `${campo ? t(campo.label) : primeira.field} ${op}`;
  const frase = OPERADORES_SEM_VALOR.has(primeira.op) ? alvo : `${alvo} “${valor}”`;
  return <>{completas.length > 1 ? `${frase} (+${completas.length - 1})` : frase}</>;
}

/* ───────────── a caixa ───────────── */

/**
 * O cartão de uma caixa do designer: o MESMO desenho do cartão do construtor de
 * follow-up (`NodeCard`), com a etapa da fila em cima do título. Entrada em
 * cima, saída embaixo — numa automação a ordem é a fila, então cada caixa tem
 * uma de cada (o gatilho só tem saída).
 */
export function CaixaDaAutomacao({ id, data, selected }: NodeProps<NoDaAutomacao>) {
  // Nautilus (Etapa 8): a caixa lê melhor (título e texto maiores, etapa sem
  // caixa alta). A largura não muda: o arranjo das caixas depende dela.
  const t = useT();
  const problemas = data.problemas ?? [];
  const temProblema = problemas.length > 0;
  const visual =
    data.kind === "gatilho"
      ? VISUAL_DO_GATILHO
      : data.kind === "condicoes"
        ? VISUAL_DAS_CONDICOES
        : visualDaAcao(data.acao.type);
  const Icone = visual.icon;
  const titulo =
    data.kind === "gatilho"
      ? tituloDoGatilho(data.evento, t)
      : data.kind === "condicoes"
        ? t("Condições")
        : data.acao.type === "ai_decide"
          ? t("A IA decide")
          : data.acao.type === PASSO_ESPERAR
            ? t("Esperar")
            : data.acao.type === PASSO_SE
              ? t("Se")
              : t(ACTION_LABELS[data.acao.type as ActionType] ?? data.acao.type);
  const ehSe = data.kind === "acao" && data.acao.type === PASSO_SE;
  const opcoes =
    data.kind === "acao" && data.acao.type === "ai_decide" && Array.isArray(data.acao.config.opcoes)
      ? (data.acao.config.opcoes as Array<{ rotulo?: unknown; acao?: { type?: unknown } | null }>)
      : null;

  return (
    <div
      className={cn(
        // Base E: caixa branca, canto arredondado e sombra, sem borda dura. A cor
        // do tipo fica no quadrado do ícone. A largura não muda (o arranjo
        // das caixas depende dela).
        "w-56 rounded-xl bg-surface shadow-md transition-shadow",
        selected && "ring-2 ring-accent-500 ring-offset-2 ring-offset-bg",
        temProblema && "ring-2 ring-error ring-offset-2 ring-offset-bg",
      )}
      data-testid={`caixa-${id}`}
      title={temProblema ? problemas.map((p) => t(p.mensagem)).join("; ") : undefined}
    >
      {data.kind !== "gatilho" && <Handle type="target" position={Position.Top} />}
      <div className="flex items-start gap-2.5 p-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            visual.chipClassName,
          )}
        >
          <Icone size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          {data.etapa ? (
            <p className="text-[11px] font-medium text-text-muted">{data.etapa}</p>
          ) : null}
          <p className="line-clamp-2 text-[15px] leading-snug font-semibold break-words text-text lg:text-sm">
            {titulo}
          </p>
          {data.kind === "gatilho" && !gatilhoTemDetalhe(data) ? null : (
            <p className="mt-0.5 line-clamp-3 text-[13px] leading-snug break-words text-text-muted">
              {data.kind === "gatilho" ? (
                <DescricaoDoGatilho dados={data} />
              ) : data.kind === "condicoes" ? (
                <DescricaoDasCondicoes dados={data} evento={data.eventoDaRegra ?? ""} />
              ) : data.acao.type === "ai_decide" ? (
                t("Hoje este passo só se edita pela API")
              ) : data.acao.type === PASSO_ESPERAR ? (
                `${t("Por")} ${t(textoDaEspera(data.acao.config))}`
              ) : data.acao.type === PASSO_SE ? (
                <DescricaoDoSe config={data.acao.config} evento={data.eventoDaRegra ?? ""} />
              ) : (
                <DescricaoDaAcao tipo={data.acao.type} config={data.acao.config} />
              )}
            </p>
          )}
        </div>
      </div>
      {data.kind === "condicoes" && (
        <p className="border-t border-border/60 px-3 py-1.5 text-xs text-text-muted italic">
          {t("Se não atender, nada acontece.")}
        </p>
      )}
      {opcoes && (
        <ul className="border-t border-border/60 px-3 py-1.5" data-testid={`caixa-${id}-opcoes`}>
          {opcoes.map((o, i) => (
            <li key={i} className="line-clamp-2 text-xs break-words text-text-muted">
              {`${typeof o.rotulo === "string" ? o.rotulo : "—"} → ${
                typeof o.acao?.type === "string"
                  ? t(ACTION_LABELS[o.acao.type as ActionType] ?? o.acao.type)
                  : "—"
              }`}
            </li>
          ))}
        </ul>
      )}
      {temProblema && (
        <p
          className="border-t border-error/30 px-3 py-1.5 text-xs leading-snug text-error-fg"
          data-testid={`caixa-${id}-problema`}
        >
          {t(problemas[0]!.mensagem)}
          {problemas.length > 1 ? ` (+${problemas.length - 1})` : ""}
        </p>
      )}
      {ehSe ? (
        // Nautilus: o "se" tem as duas saídas dele e, do lado, a saída "depois"
        // (o passo que roda quando qualquer um dos dois caminhos acaba). O id da
        // alça é a saída que a ligação leva (`LigacaoDoDesenho.saida`); a
        // "depois" é a ligação comum, sem saída.
        <div className="relative flex border-t border-border/60 text-xs font-medium">
          <span className="flex-1 py-1 text-center text-success-fg">{t("Sim")}</span>
          <span className="flex-1 border-l border-border/60 py-1 text-center text-error-fg">
            {t("Não")}
          </span>
          <Handle id="sim" type="source" position={Position.Bottom} style={{ left: "25%" }} />
          <Handle id="nao" type="source" position={Position.Bottom} style={{ left: "75%" }} />
          <Handle
            id={SAIDA_DEPOIS}
            type="source"
            position={Position.Right}
            title={t("Depois dos dois caminhos")}
            aria-label={t("Depois dos dois caminhos")}
          />
        </div>
      ) : (
        <Handle type="source" position={Position.Bottom} />
      )}
    </div>
  );
}
