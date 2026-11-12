/**
 * NAUTILUS: A RODADA DAS ESPERAS — chamada 1×/min por `cron/automation-waits`.
 *
 * Pega as execuções paradas num passo "esperar" cuja hora chegou, trava cada uma
 * (`pendente → retomando`, condicional no banco: duas rodadas nunca retomam a
 * mesma) e continua do caminho gravado, com os passos guardados no começo da
 * execução e o lead e o contato relidos agora. Os resultados entram na MESMA
 * linha da Atividade.
 *
 * Não retoma (e diz por quê, na linha da Atividade):
 * - a regra foi desligada ou apagada: quem pausa uma automação espera que ela pare;
 * - a empresa está parada (suspensa, arquivada);
 * - o contato virou pessoal.
 *
 * Uma linha presa em `retomando` (a rodada caiu no meio) NÃO roda de novo: os
 * passos antes da queda podem ter saído, e repetir mandaria a mensagem duas
 * vezes. Ela é encerrada como `execucao_interrompida`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ServiceBoundary } from "@/lib/atendimento/fronteira";
import type { EventRow } from "@/lib/event-log/dispatcher";
import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";

import { buildContext, statusDaExecucao } from "./engine";
import { acoesQueRodamAgora, executarFluxo } from "./fluxo";
import { getAction } from "./actions";
import { caminhoDaChave, chaveDoCaminho, PASSO_ESPERAR, type AcaoCrua } from "./passos";
import { resultadosParaRecibo } from "./resultado-para-recibo";
import type { ActionResultDetail } from "./types";

/** Depois disto em `retomando`, a rodada que travou a linha caiu. */
export const PRESA_EM_RETOMADA_MS = 10 * 60_000;

interface Espera {
  id: string;
  organization_id: string;
  rule_id: string;
  run_id: string | null;
  contact_id: string | null;
  evento: EventRow & { created_at?: string };
  acoes: AcaoCrua[];
  caminho: string;
  status: string;
  retomando_em: string | null;
}

const COLUNAS = "id, organization_id, rule_id, run_id, contact_id, evento, acoes, caminho, status, retomando_em";

export interface ResultadoDaRodadaDeEsperas {
  retomadas: number;
  canceladas: number;
  reagendadas: number;
  erros: string[];
}

type MotivoDoCancelamento =
  | "regra_desligada"
  | "empresa_parada"
  | "contato_pessoal"
  | "contato_anonimizado"
  | "execucao_interrompida";

export async function rodarEsperas(
  admin: SupabaseClient,
  opts: { agora?: Date; limite?: number } = {},
): Promise<ResultadoDaRodadaDeEsperas> {
  const agora = opts.agora ?? new Date();
  const limite = opts.limite ?? 30;
  const r: ResultadoDaRodadaDeEsperas = { retomadas: 0, canceladas: 0, reagendadas: 0, erros: [] };

  const presaDesde = new Date(agora.getTime() - PRESA_EM_RETOMADA_MS).toISOString();
  // A VEZ DE CADA EMPRESA: o lote vem do banco na ordem "a primeira vencida de
  // cada empresa, depois a segunda...", e dentro da mesma empresa pela hora,
  // como sempre (`fn_lote_justo_de_esperas`, migration 9969).
  const { data: vez, error: erroDaVez } = await admin.rpc("fn_lote_justo_de_esperas", {
    p_agora: agora.toISOString(),
    p_presa_desde: presaDesde,
    p_limite: limite,
  });
  if (erroDaVez) {
    r.erros.push(`leitura:${erroDaVez.message.slice(0, 120)}`);
    return r;
  }
  const ordem = ((vez ?? []) as Array<{ id: string }>).map((v) => v.id);
  if (ordem.length === 0) return r;
  const { data, error } = await admin.from("automation_rule_waits").select(COLUNAS).in("id", ordem);
  if (error) {
    r.erros.push(`leitura:${error.message.slice(0, 120)}`);
    return r;
  }
  const posicao = new Map(ordem.map((id, i) => [id, i]));
  const linhas = ((data ?? []) as Espera[]).sort((a, b) => (posicao.get(a.id) ?? 0) - (posicao.get(b.id) ?? 0));
  const paradas = linhas.length > 0 ? new Set(await idsDeOrgsParadas(admin)) : new Set<string>();

  for (const linha of linhas) {
    try {
      if (linha.status === "retomando") {
        if (await encerrar(admin, linha, "cancelada", "execucao_interrompida", "retomando")) r.canceladas++;
        continue;
      }
      if (!(await travar(admin, linha, agora))) continue;
      if (paradas.has(linha.organization_id)) {
        await encerrar(admin, linha, "cancelada", "empresa_parada");
        r.canceladas++;
        continue;
      }
      const desfecho = await retomar(admin, linha, agora);
      if (desfecho === "retomada") r.retomadas++;
      else if (desfecho === "reagendada") r.reagendadas++;
      else r.canceladas++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      r.erros.push(`${linha.id}:${msg.slice(0, 120)}`);
      logger.warn("[automation-waits] retomada interrompida", { wait_id: linha.id, error: msg.slice(0, 200) });
    }
  }
  return r;
}

async function travar(admin: SupabaseClient, linha: Espera, agora: Date): Promise<boolean> {
  const { data } = await admin
    .from("automation_rule_waits")
    .update({ status: "retomando", retomando_em: agora.toISOString() })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id)
    .eq("status", "pendente")
    .select("id")
    .maybeSingle();
  return data !== null;
}

/** Os resultados já gravados na linha da Atividade desta execução. */
async function resultadosDaExecucao(admin: SupabaseClient, linha: Espera): Promise<ActionResultDetail[]> {
  if (!linha.run_id) return [];
  const { data } = await admin
    .from("automation_rule_runs")
    .select("actions_result")
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.run_id)
    .maybeSingle();
  const lista = (data as { actions_result?: unknown } | null)?.actions_result;
  return Array.isArray(lista) ? (lista as ActionResultDetail[]) : [];
}

/**
 * A espera que esta linha representa, na Atividade: a última `esperar` ainda
 * `postponed`. Ao retomar ela vira `success`; ao cancelar, `skipped` com o motivo.
 */
function fecharAEspera(results: ActionResultDetail[], desfecho: Pick<ActionResultDetail, "status" | "error">, quando: string) {
  for (let i = results.length - 1; i >= 0; i--) {
    const r = results[i]!;
    if (r.type === PASSO_ESPERAR && r.status === "postponed") {
      results[i] = {
        ...r,
        status: desfecho.status,
        ...(desfecho.error ? { error: desfecho.error } : {}),
        detail: { ...(r.detail ?? {}), retomada_em: quando },
      };
      return;
    }
  }
}

async function gravarExecucao(
  admin: SupabaseClient,
  linha: Espera,
  results: ActionResultDetail[],
  status: string,
): Promise<void> {
  if (!linha.run_id) return;
  const { error } = await admin
    .from("automation_rule_runs")
    .update({ status, actions_result: resultadosParaRecibo(results) })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.run_id);
  if (error) logger.error("[automation-waits] não foi possível atualizar a execução", { run_id: linha.run_id, error: error.message });
}

async function encerrar(
  admin: SupabaseClient,
  linha: Espera,
  status: "cancelada" | "concluida",
  motivo: MotivoDoCancelamento | null,
  de: "retomando" | null = null,
): Promise<boolean> {
  let q = admin
    .from("automation_rule_waits")
    .update({ status, motivo })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id);
  if (de) q = q.eq("status", de).eq("retomando_em", linha.retomando_em ?? "");
  const { data } = await q.select("id").maybeSingle();
  if (data === null) return false;
  if (status === "cancelada" && motivo) {
    const results = await resultadosDaExecucao(admin, linha);
    fecharAEspera(results, { status: "skipped", error: motivo }, new Date().toISOString());
    await gravarExecucao(admin, linha, results, statusDaExecucao(results, { tipo: "fim" }));
  }
  return true;
}

async function retomar(
  admin: SupabaseClient,
  linha: Espera,
  agora: Date,
): Promise<"retomada" | "reagendada" | "cancelada"> {
  const { data: regra } = await admin
    .from("automation_rules")
    .select("id, name, is_active")
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.rule_id)
    .maybeSingle();
  const r = regra as { id: string; name: string; is_active: boolean } | null;
  if (!r || !r.is_active) {
    await encerrar(admin, linha, "cancelada", "regra_desligada");
    return "cancelada";
  }

  // Pelo id da linha, antes do contexto: a anonimização zera o payload do evento,
  // e há evento que só acha o contato por ele.
  if (linha.contact_id) {
    const { data: contato } = await admin
      .from("contacts")
      .select("is_anonymized")
      .eq("organization_id", linha.organization_id)
      .eq("id", linha.contact_id)
      .maybeSingle();
    if ((contato as { is_anonymized?: boolean } | null)?.is_anonymized === true) {
      await encerrar(admin, linha, "cancelada", "contato_anonimizado");
      return "cancelada";
    }
  }

  const caminho = caminhoDaChave(linha.caminho);
  const row = linha.evento as EventRow;
  const context = await buildContext(admin, row);
  if ((context.contact as { is_personal?: boolean } | undefined)?.is_personal === true) {
    await encerrar(admin, linha, "cancelada", "contato_pessoal");
    return "cancelada";
  }
  if (!caminho) {
    await encerrar(admin, linha, "concluida", null);
    return "retomada";
  }

  const serviceBoundaries = new Map<string, Promise<ServiceBoundary>>();
  // A mesma pré-checagem do motor (janela do número, teto diário), sobre o que
  // roda agora. Pedido de adiamento: a espera volta para a hora que o canal deu.
  for (const acao of acoesQueRodamAgora(linha.acoes, caminho)) {
    const executor = getAction(acao.type);
    if (!executor?.postponeUntil) continue;
    const ate = await executor.postponeUntil(
      {
        admin,
        serviceBoundaries,
        organizationId: linha.organization_id,
        ruleId: r.id,
        ruleName: r.name,
        event: row,
        context,
        requestId: row.id,
      },
      acao.config ?? {},
    );
    if (ate) {
      await admin
        .from("automation_rule_waits")
        .update({ status: "pendente", retomar_em: ate, retomando_em: null })
        .eq("organization_id", linha.organization_id)
        .eq("id", linha.id)
        .eq("status", "retomando");
      return "reagendada";
    }
  }

  const results = await resultadosDaExecucao(admin, linha);
  fecharAEspera(results, { status: "success" }, agora.toISOString());
  const inicio = linha.evento.created_at ?? agora.toISOString();
  const desfecho = await executarFluxo(
    {
      admin,
      serviceBoundaries,
      row,
      rule: { id: r.id, name: r.name },
      acoes: linha.acoes,
      context,
      inicio,
      agora: () => agora,
    },
    caminho,
    results,
  );
  await gravarExecucao(admin, linha, results, statusDaExecucao(results, desfecho));

  if (desfecho.tipo === "espera") {
    // Outra espera mais adiante: a mesma linha segue, apontando para o novo caminho.
    await admin
      .from("automation_rule_waits")
      .update({
        status: "pendente",
        caminho: chaveDoCaminho(desfecho.caminho),
        retomar_em: desfecho.ate,
        retomando_em: null,
      })
      .eq("organization_id", linha.organization_id)
      .eq("id", linha.id);
    return "retomada";
  }
  await encerrar(admin, linha, "concluida", null);
  return "retomada";
}
