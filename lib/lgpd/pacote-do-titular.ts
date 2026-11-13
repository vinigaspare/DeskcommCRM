/**
 * O PRAZO DE VIDA do pacote do titular.
 *
 * O pedido de dados entrega dois arquivos em `lgpd-exports`: o `report.pdf` e o
 * `data.json` (`workers/lgpd-export-worker.ts`), a cópia completa do que a
 * empresa sabe da pessoa. Sem prazo, eles ficavam no bucket para sempre, e a
 * tela do pedido continuava assinando novos links. Aqui, passado o prazo depois
 * da entrega (`LGPD_EXPORT_RETENTION_DAYS`, padrão 30 e piso 7), os dois vão
 * para a fila de remoção e o pedido ganha a marca `result.pacote_expirado_em`,
 * que a rota do pedido lê para não assinar mais nada.
 *
 * O atestado de anonimização, que mora na mesma pasta, fica: ele é a prova de
 * que a empresa cumpriu um pedido, e a fila nem aceita o nome dele
 * (`objetoDaEmpresa`).
 *
 * Quem chama é o cron diário `data-retention`, com o cliente de serviço. A
 * organização de cada linha da fila sai da própria linha do pedido.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { RETENCAO_PACOTE_DO_TITULAR_DIAS_PISO } from "@/lib/retencao/politica";

import { enfileirarMidiaNaFila } from "./redact-cascade";
import { arquivosDoPacoteDoTitular, BUCKET_DO_PACOTE_DO_TITULAR } from "./storage-redaction-queue";

export interface PacoteExpirado {
  organizationId: string;
  pedidoId: string;
}

export interface ResultadoDaExpiracao {
  expirados: PacoteExpirado[];
  /** O lote encheu: há mais pedidos vencidos para a próxima rodada. */
  temResto: boolean;
}

/** O pedido diz que o pacote dele já saiu do Storage? */
export function pacoteExpirado(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  return typeof (result as Record<string, unknown>).pacote_expirado_em === "string";
}

export async function expirarPacotesDoTitular(
  admin: SupabaseClient,
  opcoes: { dias: number; agora: Date; limite: number },
): Promise<ResultadoDaExpiracao> {
  // O piso vale aqui também: quem chamar sem passar pelo interpretador não
  // apaga o pacote de um pedido entregue há menos de uma semana.
  const dias = Math.max(opcoes.dias, RETENCAO_PACOTE_DO_TITULAR_DIAS_PISO);
  const corte = new Date(opcoes.agora.getTime() - dias * 86_400_000).toISOString();
  const { data, error } = await admin
    .from("lgpd_requests")
    .select("id, organization_id, result")
    .eq("request_type", "data_request")
    .eq("status", "completed")
    .lt("completed_at", corte)
    .is("result->>pacote_expirado_em", null)
    .order("completed_at", { ascending: true })
    .limit(opcoes.limite);
  if (error) throw new Error(`pacote do titular: leitura dos pedidos falhou: ${error.message}`);

  const expirados: PacoteExpirado[] = [];
  const linhas = (data ?? []) as Array<{ id: string; organization_id: string; result: unknown }>;
  for (const pedido of linhas) {
    for (const caminho of arquivosDoPacoteDoTitular(pedido.organization_id, pedido.id)) {
      await enfileirarMidiaNaFila(admin as never, {
        organizationId: pedido.organization_id,
        requestId: pedido.id,
        bucket: BUCKET_DO_PACOTE_DO_TITULAR,
        objectPath: caminho,
      });
    }
    const resultado =
      pedido.result && typeof pedido.result === "object" ? (pedido.result as Record<string, unknown>) : {};
    const { error: marcaErro } = await admin
      .from("lgpd_requests")
      .update({ result: { ...resultado, pacote_expirado_em: opcoes.agora.toISOString() } })
      .eq("organization_id", pedido.organization_id)
      .eq("id", pedido.id);
    if (marcaErro) throw new Error(`pacote do titular: marca do pedido falhou: ${marcaErro.message}`);
    expirados.push({ organizationId: pedido.organization_id, pedidoId: pedido.id });
  }
  return { expirados, temResto: linhas.length >= opcoes.limite };
}
