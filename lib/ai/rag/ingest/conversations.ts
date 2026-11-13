/**
 * Conversations RAG ingestion (S-06.07, LGPD-critical L-08).
 *
 * Pipeline (per org, per batch run):
 *   1. List conversations where usable_for_rag=true AND status='resolved'
 *      AND o momento de ELEGIBILIDADE (a marcação OU a resolução, o que veio
 *      por último) está dentro de `sinceTs` — ver o comentário da query.
 *   2. For each conversation:
 *      a. Load messages (filtered by org_id), build "Cliente: ...\nAtendente: ..."
 *      b. Run anonymize() (CPF / email / phone / CEP / PT-BR first names)
 *      c. Validador false-negative: if msgs >= 10 and hits == 0 -> mark
 *         rag_review_status='pending_review' and SKIP ingest
 *      d. Chunk anonymized text
 *      e. Final PII leak guard on each chunk -> skip conversation if any hit
 *      f. Embed each chunk; re-check that the conversation is still
 *         eligible; insert into ai_chunks under a fresh
 *         ai_knowledge_versions row (one per batch run, status -> ready);
 *         mark `ingested` only if it is still marked and unreviewed
 *      g. Activate version when at least one chunk made it through
 *
 * Tenant isolation: every query filters organization_id from a trusted source
 * (function arg). Service role bypasses RLS so this MUST be explicit.
 */

import { embedText } from "@/lib/ai/embed";
import { modeloDeEmbedding, resolverChaveDeEmbedding } from "@/lib/ai/embeddings/chave";
import { anonymize, detectResidualPii, padroesDaIngestao } from "@/lib/ai/anonymize";
import { perfilDaOrganizacao } from "@/lib/legal/perfil-do-pais";
import { chunkText, computeContentHash } from "@/lib/ai/rag/chunker";
import {
  activateVersion,
  createKnowledgeVersion,
  markVersionFailed,
  markVersionReady,
} from "@/lib/ai/rag/version";
import { createAdminClient } from "@/lib/supabase/admin";

const CONV_MAX_CHARS = 1600;
const CONV_OVERLAP_CHARS = 200;
const VALIDATOR_MIN_MSGS = 10;

export interface IngestConversationsArgs {
  organizationId: string;
  agentId: string;
  /**
   * A janela do lote: a conversa entra se o momento em que ficou ELEGÍVEL
   * (marcada em `usable_for_rag` e resolvida) está depois disto.
   */
  sinceTs: Date;
  /** Max conversations processed per call. Default 50. */
  cap?: number;
}

export interface IngestConversationsResult {
  processed: number;
  flaggedReview: number;
  skipped: number;
  embeddingSkipped: boolean;
}

/**
 * A fonte de conversas da ORGANIZAÇÃO, criada no primeiro lote.
 *
 * Era por AGENTE, e com o índice único `(agent_id, source_type)` isso dava uma
 * fonte de conversas por assistente — o mesmo acervo anonimizado indexado e pago
 * N vezes. Desde a 0181 o acervo é da organização e quem lê o quê é escolha da
 * versão publicada de cada agente.
 *
 * `maybeSingle` sobre a busca antiga estourava quando havia mais de uma linha
 * (duas ficavam ativas ao mesmo tempo se dois agentes rodassem o lote). Agora a
 * busca é ordenada e pega a primeira.
 */
async function ensureConversationsSource(
  organizationId: string,
  agentId: string,
): Promise<string | null> {
  const admin = createAdminClient();

  const { data: existentes } = await admin
    .from("ai_knowledge_sources")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("source_type", "conversas")
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1);

  const primeira = (existentes ?? [])[0] as { id: string } | undefined;
  if (primeira) return primeira.id;

  const { data: inserted, error } = await admin
    .from("ai_knowledge_sources")
    .insert({
      organization_id: organizationId,
      // Histórico: de qual assistente partiu o primeiro lote. Não é dono.
      agent_id: agentId,
      source_type: "conversas",
      name: "Conversas anteriores",
      status: "ready",
      source_metadata: { criada_automaticamente: true, origem: "conversas_anonimizadas" },
      is_active: true,
      ingested_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error || !inserted) {
    console.error(
      "[kb-conversations] não consegui criar a fonte de conversas",
      error?.message,
    );
    return null;
  }
  return (inserted as { id: string }).id;
}

interface ConvRow {
  id: string;
  organization_id: string;
  contact_id: string;
}

interface MsgRow {
  body: string | null;
  direction: string;
  sent_at: string;
}

function buildTranscript(messages: MsgRow[]): string {
  const lines: string[] = [];
  for (const m of messages) {
    const body = (m.body ?? "").trim();
    if (!body) continue;
    const speaker = m.direction === "inbound" ? "Cliente" : "Atendente";
    lines.push(`${speaker}: ${body}`);
  }
  return lines.join("\n");
}

/**
 * Tira do lote as conversas de contatos pessoais (spec 21, etapa 9) e de
 * contatos anonimizados.
 *
 * Uma leitura a mais por lote, e não por conversa: os contatos do lote são
 * poucos (teto `cap`) e a pergunta é uma só.
 */
async function semConversasDePessoal(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  convs: ConvRow[],
): Promise<ConvRow[]> {
  if (convs.length === 0) return convs;
  const ids = [...new Set(convs.map((c) => c.contact_id))];
  const { data } = await admin
    .from("contacts")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("is_personal", true)
    .in("id", ids);
  const { data: anonimizados } = await admin
    .from("contacts")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("is_anonymized", true)
    .in("id", ids);
  const fora = new Set(
    [...((data ?? []) as Array<{ id: string }>), ...((anonimizados ?? []) as Array<{ id: string }>)].map((c) => c.id),
  );
  if (fora.size === 0) return convs;
  return convs.filter((c) => !fora.has(c.contact_id));
}

/**
 * A conversa ainda pode entrar no acervo, AGORA?
 *
 * O lote escolhe as conversas no começo e embeda uma a uma, o que leva tempo.
 * No meio, alguém pode desmarcar a conversa (a rota tira os trechos e zera
 * `rag_review_status`) ou marcar o contato como pessoal. Sem reler, o lote
 * gravava os trechos depois da remoção e a conversa saía da fila com o
 * material ativo. Relida logo antes de gravar.
 */
async function aindaElegivel(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  conversationId: string,
): Promise<boolean> {
  const { data: conversa } = await admin
    .from("conversations")
    .select("usable_for_rag, rag_review_status, contact_id")
    .eq("organization_id", organizationId)
    .eq("id", conversationId)
    .maybeSingle();
  const c = conversa as { usable_for_rag?: boolean; rag_review_status?: string | null; contact_id?: string } | null;
  if (!c || c.usable_for_rag !== true || c.rag_review_status != null) return false;
  if (!c.contact_id) return true;
  const { data: contato } = await admin
    .from("contacts")
    .select("is_personal, is_anonymized")
    .eq("organization_id", organizationId)
    .eq("id", c.contact_id)
    .maybeSingle();
  const k = contato as { is_personal?: boolean | null; is_anonymized?: boolean | null } | null;
  return !(k?.is_personal || k?.is_anonymized);
}

export async function ingestConversationsBatch(
  args: IngestConversationsArgs,
): Promise<IngestConversationsResult> {
  const { organizationId, agentId, sinceTs } = args;
  const cap = args.cap ?? 50;
  const admin = createAdminClient();

  // A chave é resolvida UMA vez por lote, e POR ORGANIZAÇÃO: a versão anterior
  // perguntava ao `process.env`, então uma organização que tivesse cadastrado a
  // chave pela tela era tratada como se não tivesse nenhuma.
  const chave = await resolverChaveDeEmbedding(organizationId, "embedding_indexar");
  if (!chave) {
    console.warn(
      "[kb-conversations] organização sem chave de embedding; lote adiado",
      organizationId,
    );
    return { processed: 0, flaggedReview: 0, skipped: 0, embeddingSkipped: true };
  }

  const sourceId = await ensureConversationsSource(organizationId, agentId);
  if (!sourceId) {
    return { processed: 0, flaggedReview: 0, skipped: 0, embeddingSkipped: false };
  }

  // 1. Pull eligible conversations.
  //
  // A janela olha o momento em que a conversa ficou ELEGÍVEL — marcada
  // (`usable_for_rag`) E resolvida — e não só a hora da marcação (issue #3044).
  // Marcar uma conversa ABERTA e resolvê-la mais de 24 h depois deixava o selo
  // "Exemplo para a IA" nela e nenhum lote a pegava nunca: quando o status virava
  // `resolved`, `usable_for_rag_marked_at` já estava fora da janela.
  //
  // `status_changed_at` é o instante da ÚLTIMA transição de status; como o filtro
  // exige `status='resolved'`, ele é o momento da resolução (`fn_service_status`
  // o carimba em toda transição). O `or` cobre as duas ordens: resolvida depois
  // de marcada entra por `status_changed_at`; marcada depois de resolvida entra
  // por `usable_for_rag_marked_at`. O portão de reingestão segue sendo só
  // `rag_review_status is null`.
  const since = sinceTs.toISOString();
  const { data: convRows, error: convErr } = await admin
    .from("conversations")
    .select("id, organization_id, contact_id")
    .eq("organization_id", organizationId)
    .eq("usable_for_rag", true)
    .eq("status", "resolved")
    .is("rag_review_status", null)
    .or(`usable_for_rag_marked_at.gt.${since},status_changed_at.gt.${since}`)
    .limit(cap);

  if (convErr) {
    console.error("[kb-conversations] list query failed", convErr.message);
    return { processed: 0, flaggedReview: 0, skipped: 0, embeddingSkipped: false };
  }

  // Contato pessoal nunca é ingerido (spec 21, etapa 9): a conversa some do
  // acervo junto com o resto. O lote que já passou continua respondível se
  // nada for feito — por isso o marcar zera `usable_for_rag` na hora
  // (`contacts/[id]/personal/route.ts`); aqui cai quem é pessoal agora.
  const conversations = await semConversasDePessoal(
    admin,
    organizationId,
    (convRows ?? []) as ConvRow[],
  );
  if (conversations.length === 0) {
    return { processed: 0, flaggedReview: 0, skipped: 0, embeddingSkipped: false };
  }

  // 2. Single batch version per run.
  let versionId: string | null = null;
  try {
    const v = await createKnowledgeVersion({
      organizationId,
      knowledgeSourceId: sourceId,
      agentId,
      sourceType: "conversas",
      embeddingModel: modeloDeEmbedding(chave.provedor),
    });
    versionId = v.versionId;
  } catch (err) {
    console.error(
      "[kb-conversations] createKnowledgeVersion failed",
      err instanceof Error ? err.message : String(err),
    );
    return { processed: 0, flaggedReview: 0, skipped: 0, embeddingSkipped: false };
  }

  let processed = 0;
  let flaggedReview = 0;
  let skipped = 0;
  let totalChunkInserts = 0;
  // A próxima posição livre na versão. Anda com todo trecho gravado, inclusive
  // o de conversa que a remoção alcançou depois, para nunca repetir posição.
  let proximaPosicao = 0;

  // O perfil do PAÍS da organização (issue #1033): o mesmo conjunto de padrões
  // anonimiza e vigia. Resolvido UMA vez por rodada — ler por conversa daria o
  // mesmo resultado e uma consulta por conversa. O Brasil vai por baixo de
  // qualquer país: ver `padroesDaIngestao`.
  const padroes = padroesDaIngestao(await perfilDaOrganizacao(admin, organizationId));

  for (const conv of conversations) {
    // Defense in depth: re-check org id.
    if (conv.organization_id !== organizationId) {
      console.error(
        "[kb-conversations] org_id mismatch on conv",
        conv.id,
        "expected",
        organizationId,
      );
      skipped++;
      continue;
    }

    // a. Load messages (filter org).
    const { data: msgRows, error: msgErr } = await admin
      .from("messages")
      .select("body, direction, sent_at")
      .eq("organization_id", organizationId)
      .eq("conversation_id", conv.id)
      .order("sent_at", { ascending: true });

    if (msgErr) {
      console.warn(
        "[kb-conversations] messages query failed for conv",
        conv.id,
        msgErr.message,
      );
      skipped++;
      continue;
    }

    const msgs = (msgRows ?? []) as MsgRow[];
    const transcript = buildTranscript(msgs);
    if (!transcript) {
      skipped++;
      continue;
    }

    // b. Anonymize.
    const { anonymized, hits } = anonymize(transcript, padroes);

    // c. False-negative guard: long conversation with zero PII signal is
    //    suspicious -> route to manual review, do NOT ingest.
    if (msgs.length >= VALIDATOR_MIN_MSGS && hits.length === 0) {
      await admin
        .from("conversations")
        .update({ rag_review_status: "pending_review" })
        .eq("id", conv.id)
        .eq("organization_id", organizationId);
      flaggedReview++;
      continue;
    }

    // d. Chunk anonymized output.
    const chunks = chunkText(anonymized, {
      maxChars: CONV_MAX_CHARS,
      overlapChars: CONV_OVERLAP_CHARS,
    });

    if (chunks.length === 0) {
      skipped++;
      continue;
    }

    // e. Final leak guard.
    let leaked = false;
    for (const chunk of chunks) {
      const residual = detectResidualPii(chunk, padroes);
      if (residual) {
        console.error(
          `[kb-conversations] PII LEAK detected (${residual}) -- skipping conversation`,
          { conv_id: conv.id, organization_id: organizationId },
        );
        leaked = true;
        break;
      }
    }
    if (leaked) {
      await admin
        .from("conversations")
        .update({ rag_review_status: "skipped" })
        .eq("id", conv.id)
        .eq("organization_id", organizationId);
      skipped++;
      continue;
    }

    // f. Embed (todos os trechos da conversa) antes de gravar qualquer um.
    const embutidos: Array<{ content: string; contentHash: string; embedding: number[] }> = [];
    let convFailed = false;
    for (let i = 0; i < chunks.length; i++) {
      const content = chunks[i] ?? "";
      if (!content) continue;
      try {
        const embedded = await embedText(content, { organizationId, chave });
        embutidos.push({ content, contentHash: computeContentHash(content), embedding: embedded.embedding });
      } catch (err) {
        console.error(
          "[kb-conversations] embed failed for conv",
          conv.id,
          "chunk",
          i,
          err instanceof Error ? err.message : String(err),
        );
        convFailed = true;
        break;
      }
    }

    if (convFailed) {
      skipped++;
      continue;
    }

    // A remoção pode ter chegado durante o embed: relê antes de gravar.
    if (!(await aindaElegivel(admin, organizationId, conv.id))) {
      skipped++;
      continue;
    }

    let convChunkInserts = 0;
    const base = proximaPosicao;
    for (let i = 0; i < embutidos.length; i++) {
      const { content, contentHash, embedding } = embutidos[i]!;
      const { error: upsertErr } = await admin.from("ai_chunks").upsert(
        {
          organization_id: organizationId,
          kb_version_id: versionId,
          knowledge_source_id: sourceId,
          position: base + i,
          content,
          content_hash: contentHash,
          token_count: Math.ceil(content.length / 4),
          embedding: embedding as unknown as string,
          metadata: {
            source_type: "conversas",
            conversation_id: conv.id,
            anonymizer_hits: hits.length,
          },
        },
        {
          // A constraint que EXISTE é `ai_chunks_position_unique`
          // (knowledge_source_id, kb_version_id, position). O alvo antigo
          // (organization_id, kb_version_id, content_hash) NUNCA existiu, e o
          // Postgres respondia "there is no unique or exclusion constraint
          // matching the ON CONFLICT specification" — TODO chunk de conversa
          // falhava ao gravar, e a conversa era marcada 'ingested' assim mesmo.
          onConflict: "knowledge_source_id,kb_version_id,position",
          ignoreDuplicates: true,
        },
      );

      if (upsertErr) {
        console.warn(
          "[kb-conversations] chunk upsert error conv",
          conv.id,
          "pos",
          i,
          upsertErr.message,
        );
      } else {
        convChunkInserts++;
      }
    }
    proximaPosicao += embutidos.length;

    // `ingested` é IRREVERSÍVEL: o filtro do lote é `rag_review_status is null`,
    // então marcar sem ter gravado nada tira a conversa da fila para sempre. Era
    // exatamente o que acontecia — o upsert falhava em todos os trechos e a
    // marcação vinha assim mesmo.
    if (convChunkInserts === 0) {
      skipped++;
      continue;
    }

    // A marca só vale se a conversa ainda está como foi relida: marcada e sem
    // revisão. Zero linhas quer dizer que a remoção chegou entre a releitura e
    // aqui; o que acabou de ser gravado sai pela mesma função da rota que
    // desmarca.
    const { data: marcadas } = await admin
      .from("conversations")
      .update({ rag_review_status: "ingested" })
      .eq("id", conv.id)
      .eq("organization_id", organizationId)
      .eq("usable_for_rag", true)
      .is("rag_review_status", null)
      .select("id");
    if (!marcadas || marcadas.length === 0) {
      const { error: remocaoErro } = await admin.rpc("fn_conversa_remove_trechos_do_rag", {
        p_org: organizationId,
        p_conversation: conv.id,
      });
      if (remocaoErro) {
        console.error("[kb-conversations] trechos de conversa removida não saíram", conv.id, remocaoErro.message);
      }
      skipped++;
      continue;
    }

    totalChunkInserts += convChunkInserts;
    processed++;
  }

  // g. Finalize version.
  try {
    if (totalChunkInserts > 0) {
      await markVersionReady(versionId, organizationId, totalChunkInserts);
      await activateVersion({ organizationId, knowledgeSourceId: sourceId, versionId });
    } else {
      await markVersionFailed(versionId, organizationId, "no_chunks_ingested");
    }
  } catch (err) {
    console.error(
      "[kb-conversations] version finalize failed",
      err instanceof Error ? err.message : String(err),
    );
  }

  return { processed, flaggedReview, skipped, embeddingSkipped: false };
}
