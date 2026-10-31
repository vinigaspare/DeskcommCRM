/**
 * NAUTILUS: O PERCURSO DOS PASSOS — a fila de sempre, agora com espera e "se".
 *
 * `executarFluxo` roda os passos a partir de um caminho e devolve onde parou:
 * no fim, ou numa espera (com o caminho do passo seguinte e a hora de voltar).
 * O motor (`engine.ts`) chama a partir de `[0]` quando o evento chega; a rodada
 * das esperas (`esperas.ts`) chama a partir do caminho gravado. As ações em si
 * passam pelos MESMOS executores e pela MESMA trava de laço de antes.
 *
 * Cada resultado ganha `detail.caminho` ("2.sim.0"): é por ele que a Atividade
 * sabe de que ramo veio cada linha. Quando o caminho do "se" acaba, a execução
 * sobe e segue no passo seguinte ao "se" (a junção dos dois caminhos).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ServiceBoundary } from "@/lib/atendimento/fronteira";
import { getAction } from "@/lib/automation/actions";
import { evaluateConditions, type Conditions, type RuleCondition } from "@/lib/automation/conditions";
import type { EventRow } from "@/lib/event-log/dispatcher";
import { logger } from "@/lib/logger";
import { acoesQueFechamLaco } from "@/lib/schemas/webhooks";

import {
  PASSO_ESPERAR,
  PASSO_SE,
  cadaPasso,
  caminhosDoSe,
  chaveDoCaminho,
  listaDoCaminho,
  minutosDaEspera,
  textoDaEspera,
  type AcaoCrua,
  type Caminho,
} from "./passos";
import { falhaDeExecucaoParaRecibo } from "./resultado-para-recibo";
import type { ActionResultDetail } from "./types";

export interface ExecucaoDoFluxo {
  admin: SupabaseClient;
  serviceBoundaries: Map<string, Promise<ServiceBoundary>>;
  row: EventRow;
  rule: { id: string; name: string };
  /** A árvore inteira de passos — a da regra, ou a guardada na espera. */
  acoes: AcaoCrua[];
  context: Record<string, unknown>;
  /** Quando a execução começou: a régua de "o cliente respondeu desde então". */
  inicio: string;
  agora?: () => Date;
}

export type DesfechoDoFluxo = { tipo: "fim" } | { tipo: "espera"; caminho: Caminho; ate: string };

/** O índice de cada passo na leitura em ordem da árvore (o topo antes do "se" fica igual ao de antes). */
function ordemDosPassos(acoes: ReadonlyArray<AcaoCrua>): Map<string, number> {
  const ordem = new Map<string, number>();
  cadaPasso(acoes, (_a, caminho) => ordem.set(chaveDoCaminho(caminho), ordem.size));
  return ordem;
}

function comCaminho(resultado: ActionResultDetail, chave: string): ActionResultDetail {
  return { ...resultado, detail: { ...(resultado.detail ?? {}), caminho: chave } };
}

/**
 * `fluxo.cliente_respondeu` ("sim"/"nao"): o contato mandou mensagem desde que a
 * execução começou? É a condição que o "se" depois de uma espera mais pergunta.
 * Lida na hora, só quando alguma condição do passo a usa.
 */
async function hidratarFluxo(exec: ExecucaoDoFluxo): Promise<void> {
  const contato = (exec.context.contact as { id?: unknown } | undefined)?.id;
  let respondeu = false;
  if (typeof contato === "string") {
    const { data, error } = await exec.admin
      .from("messages")
      .select("id")
      .eq("organization_id", exec.row.organization_id)
      .eq("contact_id", contato)
      .eq("direction", "inbound")
      .gt("created_at", exec.inicio)
      .limit(1);
    if (error) logger.warn("[automation.fluxo] não deu para ler se o cliente respondeu", { error: error.message });
    respondeu = Array.isArray(data) && data.length > 0;
  }
  // Nautilus (9916): `fluxo.clicou_no_link` ("sim"/"nao"): o contato tocou num
  // link rastreado DESTA automação desde que a execução começou?
  let clicou = false;
  if (typeof contato === "string") {
    const { data, error } = await exec.admin
      .from("cliques_em_links")
      .select("id")
      .eq("organization_id", exec.row.organization_id)
      .eq("contact_id", contato)
      .eq("rule_id", exec.rule.id)
      .gt("clicado_em", exec.inicio)
      .limit(1);
    if (error) logger.warn("[automation.fluxo] não deu para ler se o cliente clicou no link", { error: error.message });
    clicou = Array.isArray(data) && data.length > 0;
  }
  exec.context.fluxo = {
    ...((exec.context.fluxo as object) ?? {}),
    cliente_respondeu: respondeu ? "sim" : "nao",
    clicou_no_link: clicou ? "sim" : "nao",
  };
}

async function executarAcao(exec: ExecucaoDoFluxo, acao: AcaoCrua, indice: number): Promise<ActionResultDetail> {
  const executor = getAction(acao.type);
  if (!executor) return { type: acao.type, status: "failed", error: "unknown_action" };
  // Defesa em profundidade do veto de #1528: a regra pode ter chegado por
  // outra porta que não o schema (SQL, import). Regravar o lead aqui
  // reemitiria o próprio gatilho, sem marca de anti-laço.
  if (acoesQueFechamLaco(exec.row.event_type, [acao]).length) {
    return { type: acao.type, status: "skipped", error: "acao_fecharia_laco" };
  }
  try {
    return await executor.execute(
      {
        admin: exec.admin,
        serviceBoundaries: exec.serviceBoundaries,
        organizationId: exec.row.organization_id,
        ruleId: exec.rule.id,
        ruleName: exec.rule.name,
        event: exec.row,
        context: exec.context,
        requestId: exec.row.id,
        // O índice na leitura em ordem da árvore: único entre os ramos, e igual
        // ao de antes para as ações de topo que vêm antes de um "se". Compõe o
        // id da entrega do webhook (#1529).
        actionIndex: indice,
        ruleActions: exec.acoes as Array<{ type: string; config?: Record<string, unknown> }>,
      },
      acao.config ?? {},
    );
  } catch (err) {
    return falhaDeExecucaoParaRecibo(acao.type, err);
  }
}

/** Roda os passos a partir de `desde` e diz onde parou. Os resultados entram em `results`. */
export async function executarFluxo(
  exec: ExecucaoDoFluxo,
  desde: Caminho,
  results: ActionResultDetail[],
): Promise<DesfechoDoFluxo> {
  const alvo = listaDoCaminho(exec.acoes, desde);
  if (!alvo) return { tipo: "fim" };
  const prefixo = desde.slice(0, -1);
  const ordem = ordemDosPassos(exec.acoes);
  const agora = exec.agora ?? (() => new Date());
  for (let i = alvo.indice; i < alvo.lista.length; i++) {
    const acao = alvo.lista[i]!;
    const caminho: Caminho = [...prefixo, i];
    const chave = chaveDoCaminho(caminho);

    if (acao.type === PASSO_ESPERAR) {
      const minutos = minutosDaEspera(acao.config);
      if (minutos === null) {
        results.push({ type: PASSO_ESPERAR, status: "failed", error: "config_invalida", detail: { caminho: chave } });
        return { tipo: "fim" };
      }
      const ate = new Date(agora().getTime() + minutos * 60_000).toISOString();
      results.push({
        type: PASSO_ESPERAR,
        status: "postponed",
        detail: { caminho: chave, espera: textoDaEspera(acao.config), retomar_em: ate },
      });
      return { tipo: "espera", caminho: [...prefixo, i + 1], ate };
    }

    if (acao.type === PASSO_SE) {
      const condicoes = Array.isArray(acao.config?.condicoes) ? (acao.config.condicoes as RuleCondition[]) : [];
      if (condicoes.some((c) => typeof c?.field === "string" && c.field.startsWith("fluxo."))) {
        await hidratarFluxo(exec);
      }
      const grupo: Conditions = acao.config?.combinar === "qualquer" ? { any: condicoes } : { all: condicoes };
      // Sem condição nenhuma (só por outra porta que não o schema) o "se" não
      // afirma nada: segue pelo "não", o caminho de quem não atendeu.
      const saida = condicoes.length > 0 && evaluateConditions(grupo, exec.context) ? "sim" : "nao";
      results.push({ type: PASSO_SE, status: "success", detail: { caminho: chave, saida } });
      // Caminho escolhido vazio: segue direto para o que vem depois do "se".
      if (caminhosDoSe(acao)[saida].length === 0) continue;
      // O caminho escolhido roda e, quando acaba, a subida abaixo continua no
      // passo seguinte a este "se" (a junção dos dois caminhos).
      return executarFluxo(exec, [...caminho, saida, 0], results);
    }

    results.push(comCaminho(await executarAcao(exec, acao, ordem.get(chave) ?? i), chave));
  }
  return executarFluxo(exec, ...depoisDoCaminho(prefixo), results);
}

/**
 * Acabou a lista de um caminho do "se": o próximo passo é o que vem depois do
 * "se" na lista de cima. No topo não há de onde subir, e a execução termina.
 * Devolve os argumentos de `executarFluxo` (o caminho), ou um caminho que não
 * existe quando é o fim.
 */
function depoisDoCaminho(prefixo: Caminho): [Caminho] {
  if (prefixo.length < 2) return [[]];
  const indiceDoSe = prefixo[prefixo.length - 2] as number;
  return [[...prefixo.slice(0, -2), indiceDoSe + 1]];
}

/**
 * As ações que podem rodar AGORA a partir de `desde`: até a primeira espera de
 * cada caminho, descendo nos dois lados do "se" (ainda não se sabe qual vai).
 * É sobre elas que a pré-checagem de adiamento (janela do número) pergunta: uma
 * mensagem que só sai daqui a dois dias não pode segurar o evento de agora.
 */
export function acoesQueRodamAgora(acoes: ReadonlyArray<AcaoCrua>, desde: Caminho): AcaoCrua[] {
  const saida: AcaoCrua[] = [];
  let caminho: Caminho = desde;
  // Sobe de caminho em caminho até o topo, ou até uma espera parar tudo.
  for (;;) {
    const alvo = listaDoCaminho(acoes, caminho);
    if (!alvo) return saida;
    const { acoes: daLista, esperou } = agoraNaLista(alvo.lista, alvo.indice);
    saida.push(...daLista);
    const prefixo = caminho.slice(0, -1);
    if (esperou || prefixo.length < 2) return saida;
    [caminho] = depoisDoCaminho(prefixo);
  }
}

/** As ações de uma lista até a primeira espera; `esperou` diz se ela parou ali. */
function agoraNaLista(lista: ReadonlyArray<AcaoCrua>, desde: number): { acoes: AcaoCrua[]; esperou: boolean } {
  const acoes: AcaoCrua[] = [];
  for (let i = desde; i < lista.length; i++) {
    const acao = lista[i]!;
    if (acao.type === PASSO_ESPERAR) return { acoes, esperou: true };
    if (acao.type === PASSO_SE) {
      // Ainda não se sabe qual caminho vai: entram os dois. O que vem depois do
      // "se" só roda agora se algum dos dois chega até lá sem esperar.
      let algumSemEspera = false;
      for (const lado of ["sim", "nao"] as const) {
        const r = agoraNaLista(caminhosDoSe(acao)[lado], 0);
        acoes.push(...r.acoes);
        if (!r.esperou) algumSemEspera = true;
      }
      if (!algumSemEspera) return { acoes, esperou: true };
      continue;
    }
    acoes.push(acao);
  }
  return { acoes, esperou: false };
}

/** Guarda a execução parada numa espera. Devolve o erro, se houve, para quem chamou registrar. */
export async function gravarEspera(
  admin: SupabaseClient,
  entrada: {
    row: EventRow;
    ruleId: string;
    runId: string | null;
    contactId: string | null;
    acoes: ReadonlyArray<AcaoCrua>;
    caminho: Caminho;
    ate: string;
    inicio: string;
  },
): Promise<string | null> {
  const { row } = entrada;
  const { error } = await admin.from("automation_rule_waits").insert({
    organization_id: row.organization_id,
    rule_id: entrada.ruleId,
    run_id: entrada.runId,
    contact_id: entrada.contactId,
    evento: {
      id: row.id,
      organization_id: row.organization_id,
      event_type: row.event_type,
      entity_kind: row.entity_kind,
      entity_id: row.entity_id,
      payload: row.payload ?? {},
      metadata: row.metadata ?? {},
      created_at: entrada.inicio,
    },
    acoes: entrada.acoes,
    caminho: chaveDoCaminho(entrada.caminho),
    retomar_em: entrada.ate,
  });
  return error ? error.message : null;
}
