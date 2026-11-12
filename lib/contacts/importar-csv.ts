/**
 * O miolo da importação de contatos por CSV, sem HTTP: quem chama decide de
 * onde vem o texto e como a resposta sai. Usado pela rota da tela
 * (`app/api/v1/contacts/import`) e pela ferramenta do MCP de implantação
 * (Nautilus 6.7). A regra de cada linha mora aqui, uma vez só.
 *
 * Desfecho POR LINHA, nunca do lote inteiro: linha inválida é pulada com
 * motivo, contato que já existe conta como duplicado, e as demais seguem. O
 * insert é linha a linha porque os índices únicos de `contacts` são parciais e
 * um lote viraria tudo ou nada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { contatosDonosDosExtras } from "@/lib/channels/contato-por-telefone";
import { phoneLookupVariants } from "@/lib/channels/phone-variants";
import { abrirConversaDoContatoNovo } from "@/lib/contacts/conversa-ao-criar";
import { camposCpfParaGravar } from "@/lib/contacts/cpf";
import { CSV_MAX_DATA_ROWS, mapHeader, mapLinha, parseCsv } from "@/lib/contacts/csv";
import { perfilDaOrganizacao } from "@/lib/legal/perfil-do-pais";
import { titularApagadoAPedido } from "@/lib/lgpd/marca-de-apagamento";
import { contactCreateSchemaDoPais } from "@/lib/schemas";
import { createAdminClient } from "@/lib/supabase/admin";

const SOURCE_IMPORT_CSV = "import_csv";

export interface LinhaErro {
  linha: number;
  motivo: string;
}

export interface ImportSummary {
  total_linhas: number;
  imported: number;
  skipped_duplicates: number;
  /**
   * Linhas de titular apagado a pedido (LGPD): a marca de apagamento barra a
   * volta pela planilha. Só aparece quando houve alguma.
   */
  skipped_erased?: number;
  errors: LinhaErro[];
}

export type ResultadoDaImportacao =
  | { ok: true; resumo: ImportSummary }
  | { ok: false; status: number; mensagem: string; details?: Record<string, unknown> };

export interface EntradaDaImportacao {
  orgId: string;
  texto: string;
  /** `contacts.created_by_user_id`: a pessoa que importou, ou quem emitiu o token. */
  criadoPor: string | null;
  ator: { tipo: "user" | "api_token"; userId: string | null; apiTokenId?: string | null };
  requestId: string;
  t: (texto: string) => string;
}

export async function importarContatosDoCsv(
  supabase: SupabaseClient,
  entrada: EntradaDaImportacao,
): Promise<ResultadoDaImportacao> {
  const { orgId, requestId, t } = entrada;
  // O documento do titular, na régua do PAÍS da organização (issue #1033).
  const perfil = await perfilDaOrganizacao(supabase, orgId);
  const doc = perfil.documento;
  const schemaDoPais = contactCreateSchemaDoPais(perfil);

  const text = entrada.texto;
  const rows = parseCsv(text);
  if (rows.length < 2) {
    return { ok: false, status: 422, mensagem: t("CSV vazio ou sem linhas de dados.") };
  }
  const header = rows[0]!;
  const mapeado = mapHeader(header, t, doc);
  if (mapeado.motivo !== null) {
    return {
      ok: false,
      status: 422,
      mensagem: `${t("Cabeçalho inválido:")} ${mapeado.motivo}.`,
      details: { header: header.join(", ") },
    };
  }
  const indices = mapeado.indices;

  const dataRows = rows.slice(1);
  if (dataRows.length > CSV_MAX_DATA_ROWS) {
    return {
      ok: false,
      status: 422,
      mensagem: `${t("Máximo de")} ${CSV_MAX_DATA_ROWS} ${t("linhas por importação — divida a planilha.")}`,
    };
  }

  const candidatos: Array<{ linha: number; contato: Record<string, unknown> }> = [];
  const errors: LinhaErro[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const linha = i + 2; // 1-based contando o cabeçalho — bate com o editor de planilhas.
    const { contato, motivo } = mapLinha(dataRows[i]!, indices, t, doc, perfil.telefoneExemplo);
    if (motivo !== null) {
      errors.push({ linha, motivo });
      continue;
    }
    if (contato.cpf && !doc.valida(contato.cpf)) {
      // O texto sai do PERFIL: no Brasil continua "CPF inválido: …" (a mesma
      // chave do dicionário), e país sem checksum público diz na mensagem que a
      // conferência é de FORMA — prometer dígito verificado que não existe é o
      // que a issue #1033 proíbe.
      errors.push({ linha, motivo: t(doc.mensagemInvalido + ": ") + `"${contato.cpf}"` });
      continue;
    }
    const parsed = schemaDoPais.safeParse({ ...contato, source: SOURCE_IMPORT_CSV });
    if (!parsed.success) {
      const primeiro = parsed.error.issues[0];
      errors.push({ linha, motivo: primeiro?.message ?? t("dados inválidos") });
      continue;
    }
    candidatos.push({ linha, contato: parsed.data as Record<string, unknown> });
  }

  if (candidatos.length === 0) {
    const resumo: ImportSummary = {
      total_linhas: dataRows.length,
      imported: 0,
      skipped_duplicates: 0,
      errors,
    };
    return { ok: true, resumo };
  }

  // ─── Pré-filtro de duplicados contra o banco (uma query por identificador) ──
  //
  // Os índices únicos são parciais (excluem mesclados), então a
  // busca espelha o WHERE do índice — filtrar pelo que o índice não cobre
  // produziria "duplicado" imaginário.
  const phones = candidatos
    .map((c) => c.contato.phone_number as string | undefined)
    .filter((p): p is string => typeof p === "string");
  const emails = candidatos
    .map((c) => c.contato.email as string | undefined)
    .filter((e): e is string => typeof e === "string");

  const existentes = new Set<string>();
  if (phones.length > 0) {
    const lookup = [...new Set(phones.flatMap((p) => phoneLookupVariants(p)))];
    const { data } = await supabase
      .from("contacts")
      .select("phone_number")
      .eq("organization_id", orgId)
      .is("is_merged_into", null)
      .not("phone_number", "is", null)
      .in("phone_number", lookup);
    for (const r of data ?? []) {
      for (const v of phoneLookupVariants((r as { phone_number: string }).phone_number)) {
        existentes.add(`tel:${v}`);
      }
    }
    // Número que é EXTRA de uma ficha viva já é contato da org: conta como
    // duplicado aqui, em vez de chegar ao insert e cair no 23505 do banco.
    const donosDosExtras = await contatosDonosDosExtras(supabase, orgId, lookup);
    for (const numero of donosDosExtras.keys()) {
      for (const v of phoneLookupVariants(numero)) existentes.add(`tel:${v}`);
    }
  }
  if (emails.length > 0) {
    const { data } = await supabase
      .from("contacts")
      .select("email_normalized")
      .eq("organization_id", orgId)
      .is("is_merged_into", null)
      .in("email_normalized", emails.map((e) => e.toLowerCase()));
    for (const r of data ?? []) existentes.add(`email:${(r as { email_normalized: string }).email_normalized}`);
  }

  // ─── Insert linha a linha com desfecho individual ─────────────────────────
  let imported = 0;
  let skippedDuplicates = 0;
  let skippedErased = 0;
  // A marca de apagamento só a chave de serviço pergunta; o cliente nasce na
  // primeira linha com telefone que chega até aqui.
  let servico: ReturnType<typeof createAdminClient> | null = null;

  for (const { linha, contato } of candidatos) {
    const phone = contato.phone_number as string | undefined;
    const email = contato.email as string | undefined;
    // Só contatos existentes ou gravados com sucesso reservam identificadores.
    // Cada repetição chega aqui para ter desfecho; uma linha inválida ou que
    // falhou no insert não pode descartar outra válida do mesmo arquivo.
    if (
      (phone && phoneLookupVariants(phone).some((v) => existentes.has(`tel:${v}`))) ||
      (email && existentes.has(`email:${email.toLowerCase()}`))
    ) {
      skippedDuplicates += 1;
      continue;
    }

    // Titular apagado a pedido não volta pela planilha (LGPD): a anonimização
    // zera o telefone do cadastro, então o pré-filtro de duplicados não o acha e
    // o insert criaria a ficha de novo. A planilha é entrada em lote, sem a
    // pessoa agir; o cadastro manual e a mensagem dela seguem criando. Na dúvida
    // (erro na pergunta), a linha não é gravada.
    if (phone) {
      let apagado: boolean;
      try {
        servico ??= createAdminClient();
        apagado = await titularApagadoAPedido(servico, { organizationId: orgId, telefone: phone });
      } catch {
        errors.push({ linha, motivo: t("não foi possível conferir a marca de apagamento deste número") });
        continue;
      }
      if (apagado) {
        skippedErased += 1;
        continue;
      }
    }

    const insertRow: Record<string, unknown> = {
      organization_id: orgId,
      created_by_user_id: entrada.criadoPor,
      name: contato.name ?? null,
      display_name: contato.display_name ?? null,
      email: contato.email ?? null,
      phone_number: contato.phone_number ?? null,
      birthdate: contato.birthdate ?? null,
      tags: contato.tags ?? [],
      source: SOURCE_IMPORT_CSV,
      source_metadata: {},
      consent: {},
    };
    if (contato.cpf) {
      // LGPD: hash (dedupe) e versão cifrada nascem JUNTOS — o CHECK
      // `contacts_cpf_consistency` recusa a linha se só um dos dois existir
      // (#2522). Sem cifra disponível a linha segue SEM CPF, em vez de voltar
      // em `errors` e parar a reimportação inteira.
      Object.assign(insertRow, await camposCpfParaGravar(supabase, contato.cpf as string));
    }

    const { data: criado, error: insErr } = await supabase
      .from("contacts")
      .insert(insertRow)
      .select("id, display_name, phone_number")
      .single();

    if (insErr) {
      // Conflito de corrida com os índices únicos = duplicado, não erro.
      if (insErr.code === "23505") {
        skippedDuplicates += 1;
        continue;
      }
      errors.push({ linha, motivo: insErr.message });
      continue;
    }

    imported += 1;
    if (phone) existentes.add(`tel:${phone}`);
    if (email) existentes.add(`email:${email.toLowerCase()}`);

    // ── CRIAR CONTATO ABRE CONVERSA? AQUI, NÃO (#3718) ─────────────────────
    //
    // A criação unitária abre a conversa do contato novo; esta porta não abre, e
    // isso é REGRA, não esquecimento. A decisão é uma só e mora em
    // `lib/contacts/conversa-ao-criar.ts` — as duas portas chamam a MESMA
    // função e só declaram qual porta são; aqui o desfecho é `porta_nao_abre`.
    //
    // O preço, medido: o arquivo aceita até `CSV_MAX_DATA_ROWS` (500) contatos.
    // Abrir conversa para todos seria, por linha, `sessaoProntaParaEnvio` (1–2
    // SELECT em `channel_sessions`) + RPC `fn_service_begin` (advisory lock +
    // SELECT em `contacts` + SELECT … FOR NO KEY UPDATE em `conversations` +
    // SELECT em `channel_sessions` + INSERT em `conversations`) — ~2.500
    // statements neste request, que já faz 500 INSERTs e 500 `emit_event`. E o
    // que sobra não é o custo: é a caixa de entrada com 500 conversas `open`
    // que ninguém pediu e ninguém vai atender.
    //
    // A chamada é por linha de propósito (uma porta, um lugar para a regra), mas
    // ela responde ANTES de qualquer leitura: zero consulta ao banco por este
    // caminho, medido em `./route.test.ts`.
    await abrirConversaDoContatoNovo(supabase, {
      porta: "importacao_csv",
      organizationId: orgId,
      contactId: (criado as { id: string }).id,
      phoneNumber: phone ?? null,
      requestId,
    });

    // Mesmo evento do create unitário — quem consome `contact.created`
    // (workers, métricas) trata importado e manual igual.
    await supabase
      .rpc("emit_event", {
        p_event_type: "contact.created",
        p_entity_kind: "contact",
        p_entity_id: (criado as { id: string }).id,
        p_payload: {
          source: SOURCE_IMPORT_CSV,
          has_email: !!contato.email,
          has_phone: !!contato.phone_number,
          has_cpf: !!contato.cpf,
        },
        p_metadata: { request_id: requestId, actor_type: entrada.ator.tipo },
        p_organization_id: orgId,
      })
      .then(({ error }) => {
        if (error) console.error("[contacts.import] emit_event failed", error.message);
      });
  }

  await audit({
    action: "contacts.imported",
    actorUserId: entrada.ator.userId,
    actorApiTokenId: entrada.ator.apiTokenId ?? null,
    organizationId: orgId,
    resourceType: "contact",
    resourceId: null,
    requestId,
    metadata: {
      actor_type: entrada.ator.tipo,
      total_linhas: dataRows.length,
      imported,
      skipped_duplicates: skippedDuplicates,
      ...(skippedErased > 0 ? { skipped_erased: skippedErased } : {}),
      erros: errors.length,
    },
  });

  const resumo: ImportSummary = {
    total_linhas: dataRows.length,
    imported,
    skipped_duplicates: skippedDuplicates,
    ...(skippedErased > 0 ? { skipped_erased: skippedErased } : {}),
    errors,
  };
  return { ok: true, resumo };
}
