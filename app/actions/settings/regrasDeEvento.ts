"use server";

/**
 * Gravar, excluir e testar as regras de "Eventos para as plataformas"
 * (Nautilus, Bloco 5 telas, 9922).
 *
 * Mesmo gate das regras antigas e da conexão: quem administra a empresa, fora
 * do modo de suporte, com a verificação em duas etapas em dia. A chave do
 * livro-razão nasce na criação (`Regra:<id>`) e NUNCA muda na edição: mudar a
 * chave faria todo negócio já enviado sair de novo.
 */
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { audit } from "@/lib/audit";
import type { AuditAction } from "@/lib/audit/actions";
import { podeAdministrarEmpresa } from "@/lib/auth/pode-administrar-empresa";
import { loadAuthUser, mfaEmDivida, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import {
  chaveDaRegra,
  linhaDaEntrada,
  regraDeEventoSchema,
  type RegraDeEventoEntrada,
} from "@/lib/conversoes/regras-de-evento";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";
import { supportWriteError } from "@/lib/impersonate/support";
import { lerCredencial } from "@/lib/plataformas-de-anuncio/credenciais";
import {
  lerConexaoGoogleParaApi,
  listarAcoesDeConversao,
} from "@/lib/plataformas-de-anuncio/google/api-google-ads";
import { transporteDe } from "@/lib/plataformas-de-anuncio/registry";
import type { PlataformaDeAnuncio } from "@/lib/plataformas-de-anuncio/types";
import { createAdminClient } from "@/lib/supabase/admin";

type ErroDeAcesso =
  | "validation_failed"
  | "unauthenticated"
  | "forbidden_tenant"
  | "forbidden_role"
  | "mfa_required";

export type ResultadoDaRegra =
  | { ok: true; id: string }
  | { ok: false; error: ErroDeAcesso | "etapa_invalida" | "nao_encontrada" | "erro_ao_gravar" };

async function autorizar() {
  const authUser = await loadAuthUser();
  if (!authUser) return { ok: false as const, error: "unauthenticated" as const };
  if (supportWriteError(authUser.support))
    return { ok: false as const, error: "forbidden_role" as const };
  const activeOrg = await resolveActiveOrg(authUser);
  if (!activeOrg) return { ok: false as const, error: "forbidden_tenant" as const };
  if (!podeAdministrarEmpresa(authUser, activeOrg))
    return { ok: false as const, error: "forbidden_role" as const };
  if (await mfaEmDivida()) return { ok: false as const, error: "mfa_required" as const };
  return { ok: true as const, authUser, orgId: activeOrg.orgId };
}

async function auditar(
  action: Extract<AuditAction, `ad_event_rules.${string}`>,
  actorUserId: string,
  organizationId: string,
  regraId: string | null,
  metadata: Record<string, unknown>,
) {
  const hdrs = await headers();
  await audit({
    action,
    actorUserId,
    organizationId,
    resourceType: "ad_event_rules",
    resourceId: regraId,
    requestId: hdrs.get("x-request-id") ?? undefined,
    ip: ipDoCliente(hdrs) ?? undefined,
    userAgent: hdrs.get("user-agent") ?? undefined,
    metadata,
  });
}

const idSchema = z.uuid();

/**
 * As regras com o gatilho "Uma automação pediu", para o editor de automação.
 * Leitura só: quem monta automação (gerente para cima) vê o nome e o id, nunca
 * a configuração da conta de mídia.
 */
export async function listarRegrasDaAutomacao(): Promise<
  { ok: true; regras: Array<{ id: string; nome: string }> } | { ok: false }
> {
  const authUser = await loadAuthUser();
  if (!authUser) return { ok: false };
  const activeOrg = await resolveActiveOrg(authUser);
  if (!activeOrg) return { ok: false };
  if (!podeAdministrarEmpresa(authUser, activeOrg) && ROLE_RANK[activeOrg.role] < ROLE_RANK.manager)
    return { ok: false };
  const { data, error } = await createAdminClient()
    .from("ad_event_rules")
    .select("id, name")
    .eq("organization_id", activeOrg.orgId)
    .eq("trigger", "automacao")
    .order("name");
  if (error) return { ok: false };
  return {
    ok: true,
    regras: ((data ?? []) as Array<{ id: string; name: string }>).map((r) => ({ id: r.id, nome: r.name })),
  };
}

/** Cria (sem `id`) ou muda (com `id`) uma regra. */
export async function salvarRegraDeEvento(
  id: string | null,
  input: z.input<typeof regraDeEventoSchema>,
): Promise<ResultadoDaRegra> {
  const parsed = regraDeEventoSchema.safeParse(input);
  if (!parsed.success || (id !== null && !idSchema.safeParse(id).success))
    return { ok: false, error: "validation_failed" };
  const acesso = await autorizar();
  if (!acesso.ok) return acesso;
  const entrada: RegraDeEventoEntrada = parsed.data;
  const admin = createAdminClient();

  // A etapa precisa ser desta organização e estar aberta: ganho e perdido têm
  // gatilho próprio, e a etapa de outra empresa nunca dispararia.
  if (entrada.gatilho === "etapa") {
    const { data, error } = await admin
      .from("crm_stages")
      .select("id")
      .eq("organization_id", acesso.orgId)
      .eq("id", entrada.etapa_id ?? "")
      .eq("is_won", false)
      .eq("is_lost", false)
      .maybeSingle();
    if (error) return { ok: false, error: "erro_ao_gravar" };
    if (!data) return { ok: false, error: "etapa_invalida" };
  }

  const linha = { ...linhaDaEntrada(entrada), updated_by: acesso.authUser.id };
  let regraId: string;
  if (id === null) {
    regraId = randomUUID();
    const { error } = await admin.from("ad_event_rules").insert({
      ...linha,
      id: regraId,
      organization_id: acesso.orgId,
      event_name: chaveDaRegra(regraId),
    });
    if (error) return { ok: false, error: "erro_ao_gravar" };
  } else {
    const { data: antes, error: erroLeitura } = await admin
      .from("ad_event_rules")
      .select("enabled, trigger, stage_id, tag")
      .eq("organization_id", acesso.orgId)
      .eq("id", id)
      .maybeSingle();
    if (erroLeitura) return { ok: false, error: "erro_ao_gravar" };
    if (!antes) return { ok: false, error: "nao_encontrada" };
    const a = antes as { enabled: boolean; trigger: string; stage_id: string | null; tag: string | null };
    // Ligar de novo, ou trocar o fato que dispara, conta como configurar agora:
    // sem isto o histórico entre a regra desligada e a religada seria despejado.
    const reconfigurou =
      (!a.enabled && linha.enabled) ||
      a.trigger !== linha.trigger ||
      a.stage_id !== linha.stage_id ||
      a.tag !== linha.tag;
    const { error } = await admin
      .from("ad_event_rules")
      .update({ ...linha, ...(reconfigurou ? { configured_at: new Date().toISOString() } : {}) })
      .eq("organization_id", acesso.orgId)
      .eq("id", id);
    if (error) return { ok: false, error: "erro_ao_gravar" };
    regraId = id;
  }

  await auditar(
    id === null ? "ad_event_rules.created" : "ad_event_rules.updated",
    acesso.authUser.id,
    acesso.orgId,
    regraId,
    {
      gatilho: entrada.gatilho,
      ligada: entrada.ligada,
      meta: entrada.meta.ligada ? entrada.meta.evento : null,
      google: entrada.google.ligada ? entrada.google.acao_id : null,
      tiktok: entrada.tiktok.ligada ? entrada.tiktok.evento : null,
      valor: entrada.modo_de_valor,
    },
  );
  revalidatePath("/app/settings/conversoes");
  return { ok: true, id: regraId };
}

/** Apaga a regra. O que ela já enviou continua no Histórico. */
export async function excluirRegraDeEvento(id: string): Promise<ResultadoDaRegra> {
  if (!idSchema.safeParse(id).success) return { ok: false, error: "validation_failed" };
  const acesso = await autorizar();
  if (!acesso.ok) return acesso;
  const { data, error } = await createAdminClient()
    .from("ad_event_rules")
    .delete()
    .eq("organization_id", acesso.orgId)
    .eq("id", id)
    .select("id, name");
  if (error) return { ok: false, error: "erro_ao_gravar" };
  if (!data?.length) return { ok: false, error: "nao_encontrada" };
  await auditar("ad_event_rules.deleted", acesso.authUser.id, acesso.orgId, id, {
    nome: (data[0] as { name: string }).name,
  });
  revalidatePath("/app/settings/conversoes");
  return { ok: true, id };
}

export type ResultadoDoTeste =
  | { ok: true; mensagem: string }
  | {
      ok: false;
      error:
        | ErroDeAcesso
        | "sem_conexao"
        | "sem_codigo_de_teste"
        | "sem_transporte"
        | "recusado"
        | "acao_nao_encontrada";
      detalhe?: string;
    };

const testeSchema = z.object({
  plataforma: z.enum(["meta_ads", "google_ads", "tiktok_ads"]),
  evento: z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,49}$/).optional(),
  acao_id: z.string().trim().regex(/^[0-9]{1,32}$/).optional(),
});

/**
 * "Enviar um teste".
 *
 * Meta e TikTok: o evento sai SÓ com o código de teste da conexão preenchido,
 * e aparece em "Eventos de teste" do gerenciador sem contar para a otimização.
 * Sem o código, o teste é recusado aqui: um evento real com telefone inventado
 * envenenaria o otimizador.
 *
 * Google: não existe evento de teste para conversão offline. O teste confere a
 * conexão e se a ação de conversão escolhida existe na conta, sem gravar nada.
 */
export async function enviarEventoDeTeste(
  input: z.input<typeof testeSchema>,
): Promise<ResultadoDoTeste> {
  const parsed = testeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "validation_failed" };
  const acesso = await autorizar();
  if (!acesso.ok) return acesso;
  const admin = createAdminClient();
  const plataforma: PlataformaDeAnuncio = parsed.data.plataforma;

  if (plataforma === "google_ads") {
    const conexao = await lerConexaoGoogleParaApi(admin, acesso.orgId);
    if (!conexao.ok) return { ok: false, error: "sem_conexao", detalhe: conexao.detalhe };
    const acoes = await listarAcoesDeConversao(conexao.dados);
    if (!acoes.ok) return { ok: false, error: "recusado", detalhe: acoes.detalhe };
    const alvo = parsed.data.acao_id;
    if (alvo && !acoes.dados.some((a) => a.id === alvo))
      return { ok: false, error: "acao_nao_encontrada" };
    await auditar("ad_event_rules.test_sent", acesso.authUser.id, acesso.orgId, null, {
      plataforma,
      acao: alvo ?? null,
    });
    return { ok: true, mensagem: "conexao_google_ok" };
  }

  const credencial = await lerCredencial(admin, acesso.orgId, plataforma, {
    exigirAcaoDeVenda: false,
  });
  if (!credencial.ok) return { ok: false, error: "sem_conexao", detalhe: credencial.motivo };
  if (!credencial.credencial.testEventCode) return { ok: false, error: "sem_codigo_de_teste" };
  const transporte = transporteDe(plataforma);
  if (!transporte) return { ok: false, error: "sem_transporte" };

  const id = randomUUID();
  const resultado = await transporte.enviar(credencial.credencial, {
    organizationId: acesso.orgId,
    leadId: null,
    evento: chaveDaRegra(id),
    eventoId: `teste:${id}`,
    ocorridoEm: new Date(),
    cliqueDeOrigem: "",
    // Telefone de mentira, em hash, aceito só porque o evento vai com o código
    // de teste e não conta para a otimização.
    telefone: "5511900000000",
    valorCentavos: null,
    moeda: "BRL",
    eventoNaPlataforma: parsed.data.evento ?? "Lead",
  });
  await auditar("ad_event_rules.test_sent", acesso.authUser.id, acesso.orgId, null, {
    plataforma,
    evento: parsed.data.evento ?? "Lead",
    resultado: resultado.tipo,
  });
  if (resultado.tipo === "ok") return { ok: true, mensagem: "evento_de_teste_enviado" };
  return {
    ok: false,
    error: "recusado",
    detalhe: "detalhe" in resultado ? resultado.detalhe : undefined,
  };
}
