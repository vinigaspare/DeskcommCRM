/**
 * Storage redaction queue — drains `storage_redaction_queue` rows enqueued by
 * the cascade RPC and removes the underlying objects from Supabase Storage.
 *
 * Idempotent: rows are claimed by status transition pending → processing
 * (we set processed_at + attempts++) and finalized to deleted | failed |
 * skipped. Re-runs ignore terminal rows.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

export interface DrainStats {
  attempted: number;
  deleted: number;
  failed: number;
  skipped: number;
  /** Linhas recusadas por apontar fora do bucket ou da pasta da própria empresa. */
  foraDaEmpresa: number;
}

/**
 * Os buckets em que a fila remove. São os três que as cascatas de redação, a
 * retenção e o cron de avatares enfileiram: mídia do canal, mídia de nota
 * interna e PDF de proposta. Bucket fora desta lista nunca é tocado pela fila.
 */
export const BUCKETS_DA_FILA_DE_REMOCAO = ["whatsapp-media", "internal-media", "propostas"] as const;

/**
 * O bucket do pacote do titular (`report.pdf` e `data.json` da exportação). Ele
 * guarda também o atestado de anonimização (`atestado.pdf`), que é a prova de
 * que a empresa cumpriu o pedido e precisa ficar. Por isso a fila só alcança
 * ali os dois arquivos do pacote, pelo nome exato, e nunca outro objeto.
 */
export const BUCKET_DO_PACOTE_DO_TITULAR = "lgpd-exports";
export const ARQUIVOS_DO_PACOTE_DO_TITULAR = ["report.pdf", "data.json"] as const;

/** Os caminhos do pacote de um pedido: os mesmos que o worker de exportação grava. */
export function arquivosDoPacoteDoTitular(organizationId: string, pedidoId: string): string[] {
  return ARQUIVOS_DO_PACOTE_DO_TITULAR.map((nome) => `${organizationId}/${pedidoId}/${nome}`);
}

/** Marca gravada em `error_message` da linha recusada, para quem contar depois. */
export const MOTIVO_FORA_DA_EMPRESA = "fora_do_bucket_ou_da_pasta_da_empresa";

/**
 * O objeto é da empresa dona da linha?
 *
 * Todo arquivo desses buckets nasce em `<organization_id>/...` (mídia, nota,
 * avatar, proposta). A fila guarda o par (bucket, caminho) e a chave de serviço
 * remove qualquer objeto de qualquer bucket, então a linha só é obedecida quando
 * o bucket é um dos três (ou o do pacote do titular, só nos dois nomes do
 * pacote) e o primeiro segmento do caminho é a própria empresa.
 * Segmento vazio, `.` ou `..` e barra invertida também recusam: não há caminho
 * legítimo assim, e eles são a forma de sair da pasta.
 */
export function objetoDaEmpresa(row: { organization_id: string; bucket: string; object_path: string }): boolean {
  const doPacote = row.bucket === BUCKET_DO_PACOTE_DO_TITULAR;
  if (!doPacote && !(BUCKETS_DA_FILA_DE_REMOCAO as readonly string[]).includes(row.bucket)) return false;
  const caminho = row.object_path ?? "";
  if (caminho.includes("\\")) return false;
  const partes = caminho.split("/");
  if (partes.length < 2) return false;
  if (partes.some((p) => p === "" || p === "." || p === "..")) return false;
  // No bucket do pacote, só `<org>/<pedido>/report.pdf` e `<org>/<pedido>/data.json`.
  if (
    doPacote &&
    (partes.length !== 3 ||
      !(ARQUIVOS_DO_PACOTE_DO_TITULAR as readonly string[]).includes(partes[2] ?? ""))
  ) {
    return false;
  }
  return (partes[0] ?? "").toLowerCase() === String(row.organization_id).toLowerCase();
}

interface QueueRow {
  id: string;
  organization_id: string;
  bucket: string;
  object_path: string;
  attempts: number;
}

const MAX_ATTEMPTS = 3;
const DEFAULT_BATCH = 50;

/**
 * Pull up to `limit` pending rows and process them sequentially.
 *
 * Caller responsibility: throttle invocation via cron. The function returns
 * after one batch — repeat invocation drains the rest.
 */
export async function drainStorageRedactionQueue(
  opts: { limit?: number } = {},
): Promise<DrainStats> {
  const admin = createAdminClient();
  const limit = opts.limit ?? DEFAULT_BATCH;

  const stats: DrainStats = { attempted: 0, deleted: 0, failed: 0, skipped: 0, foraDaEmpresa: 0 };

  const { data: rows, error } = await admin
    .from("storage_redaction_queue")
    .select("id, organization_id, bucket, object_path, attempts")
    .eq("status", "pending")
    .order("enqueued_at", { ascending: true })
    .limit(limit);

  if (error) {
    logger.error("[lgpd-redact-worker] queue select failed", {
      error_message: error.message,
    });
    return stats;
  }

  const queueRows = (rows ?? []) as QueueRow[];

  for (const row of queueRows) {
    stats.attempted++;
    const nextAttempts = row.attempts + 1;

    // Linha que aponta para fora da empresa fica na fila, marcada, e é contada.
    // Nunca é removida: a remoção é com a chave de serviço, que alcança tudo.
    if (!objetoDaEmpresa(row)) {
      await admin
        .from("storage_redaction_queue")
        .update({
          status: "skipped",
          attempts: nextAttempts,
          processed_at: new Date().toISOString(),
          error_message: MOTIVO_FORA_DA_EMPRESA,
        })
        .eq("id", row.id);
      stats.foraDaEmpresa++;
      logger.warn("[lgpd-redact-worker] linha fora do bucket ou da pasta da empresa; não removida", {
        queue_id: row.id,
        organization_id: row.organization_id,
        bucket: row.bucket,
      });
      continue;
    }

    try {
      const { error: removeErr } = await admin.storage
        .from(row.bucket)
        .remove([row.object_path]);

      if (removeErr) {
        // Treat "not found" as deleted (idempotent / object already gone).
        const msg = removeErr.message ?? "";
        const notFound = /not\s+found|not_found|no such/i.test(msg);
        if (notFound) {
          await admin
            .from("storage_redaction_queue")
            .update({
              status: "skipped",
              attempts: nextAttempts,
              processed_at: new Date().toISOString(),
              error_message: "object_not_found",
            })
            .eq("id", row.id);
          stats.skipped++;
          continue;
        }
        throw new Error(msg || "storage_remove_failed");
      }

      await admin
        .from("storage_redaction_queue")
        .update({
          status: "deleted",
          attempts: nextAttempts,
          processed_at: new Date().toISOString(),
          error_message: null,
        })
        .eq("id", row.id);
      stats.deleted++;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const terminal = nextAttempts >= MAX_ATTEMPTS;
      await admin
        .from("storage_redaction_queue")
        .update({
          status: terminal ? "failed" : "pending",
          attempts: nextAttempts,
          processed_at: terminal ? new Date().toISOString() : null,
          error_message: detail.slice(0, 500),
        })
        .eq("id", row.id);
      if (terminal) stats.failed++;
      logger.warn("[lgpd-redact-worker] media remove failed", {
        queue_id: row.id,
        organization_id: row.organization_id,
        attempts: nextAttempts,
        terminal,
      });
    }
  }

  return stats;
}
