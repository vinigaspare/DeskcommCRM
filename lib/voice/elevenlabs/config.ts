/**
 * NAUTILUS (6.6, parte 1): a ElevenLabs da empresa, guardada na linha do tronco.
 *
 * - `guardarChaveDaElevenLabs`: confere a chave na ElevenLabs e grava cifrada.
 * - `lerConfigDaElevenLabs`: devolve chave, ramal e ids já decifrados, só no servidor.
 * - `ligarElevenLabs`: cadastra o ramal como tronco de saída e cria (ou atualiza)
 *   o agente a partir do agente de voz ativo da empresa, e grava os ids.
 *
 * A linha do tronco precisa existir antes: é nela que o ramal mora.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { audit } from "@/lib/audit";
import { bufToBytea, byteaToBuffer, decryptKey, encryptKey } from "@/lib/crypto/aes_gcm";

import { configuracaoDoAgente } from "./agente";
import { ErroDaElevenLabs, salvarAgente, salvarNumero, validarChave } from "./cliente";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;
type Fetch = typeof fetch;

export interface ConfigDaElevenLabs {
  chave: string;
  agenteId: string | null;
  numeroId: string | null;
  ramal: { host: string; porta: number | null; usuario: string; senha: string };
}

const contextoDaChave = (orgId: string) => ({
  proposito: "voip_trunk_settings.elevenlabs_key" as const,
  organizacao: orgId,
  linha: orgId,
});

export type ResultadoDeGuardar =
  | { ok: true; last4: string }
  | { ok: false; motivo: "sem_tronco" | "chave_recusada" | "cifragem" | "banco" | "elevenlabs"; detalhe?: string };

export async function guardarChaveDaElevenLabs(p: {
  admin: Admin;
  orgId: string;
  userId: string;
  chave: string;
  fetch?: Fetch;
}): Promise<ResultadoDeGuardar> {
  const { data: linha, error } = await p.admin
    .from("voip_trunk_settings")
    .select("organization_id")
    .eq("organization_id", p.orgId)
    .maybeSingle();
  if (error) return { ok: false, motivo: "banco", detalhe: error.message };
  if (!linha) return { ok: false, motivo: "sem_tronco" };

  try {
    if (!(await validarChave(p.chave, p.fetch))) return { ok: false, motivo: "chave_recusada" };
  } catch (err) {
    return { ok: false, motivo: "elevenlabs", detalhe: err instanceof Error ? err.message : undefined };
  }

  let cifrada;
  try {
    cifrada = encryptKey(p.chave, contextoDaChave(p.orgId));
  } catch (err) {
    return { ok: false, motivo: "cifragem", detalhe: err instanceof Error ? err.message : undefined };
  }
  const { error: erroDeGravar } = await p.admin
    .from("voip_trunk_settings")
    .update({
      elevenlabs_key_encrypted: bufToBytea(cifrada.ciphertext),
      elevenlabs_key_iv: bufToBytea(cifrada.iv),
      elevenlabs_key_tag: bufToBytea(cifrada.tag),
      elevenlabs_key_last4: cifrada.last4,
      updated_by: p.userId,
    })
    .eq("organization_id", p.orgId);
  if (erroDeGravar) return { ok: false, motivo: "banco", detalhe: erroDeGravar.message };

  await audit({
    action: "voip_trunk.elevenlabs_key_saved",
    actorUserId: p.userId,
    organizationId: p.orgId,
    resourceType: "voip_trunk_settings",
    resourceId: p.orgId,
    metadata: { last4: cifrada.last4 },
  });
  return { ok: true, last4: cifrada.last4 };
}

export async function lerConfigDaElevenLabs(admin: Admin, orgId: string): Promise<ConfigDaElevenLabs | null> {
  const { data } = await admin
    .from("voip_trunk_settings")
    .select(
      "host, port, username, password_encrypted, password_iv, password_tag, is_active, elevenlabs_key_encrypted, elevenlabs_key_iv, elevenlabs_key_tag, elevenlabs_agent_id, elevenlabs_phone_number_id",
    )
    .eq("organization_id", orgId)
    .maybeSingle();
  const l = data as Record<string, unknown> | null;
  if (!l || !l.is_active || !l.elevenlabs_key_encrypted || !l.password_encrypted) return null;
  try {
    const chave = decryptKey(
      { ciphertext: byteaToBuffer(l.elevenlabs_key_encrypted), iv: byteaToBuffer(l.elevenlabs_key_iv), tag: byteaToBuffer(l.elevenlabs_key_tag) },
      contextoDaChave(orgId),
    );
    const senha = decryptKey(
      { ciphertext: byteaToBuffer(l.password_encrypted), iv: byteaToBuffer(l.password_iv), tag: byteaToBuffer(l.password_tag) },
      { proposito: "voip_trunk_settings.password", organizacao: orgId, linha: orgId },
    );
    return {
      chave,
      agenteId: (l.elevenlabs_agent_id as string | null) ?? null,
      numeroId: (l.elevenlabs_phone_number_id as string | null) ?? null,
      ramal: { host: String(l.host), porta: typeof l.port === "number" ? l.port : null, usuario: String(l.username), senha },
    };
  } catch {
    // Segredo que não abre: tratado como não configurado, sem ecoar detalhe.
    return null;
  }
}

export type ResultadoDeLigar =
  | { ok: true; agenteId: string; numeroId: string }
  | { ok: false; motivo: "sem_config" | "sem_agente_de_voz" | "elevenlabs" | "banco"; detalhe?: string };

export async function ligarElevenLabs(p: { admin: Admin; orgId: string; userId: string | null; agora?: Date; fetch?: Fetch }): Promise<ResultadoDeLigar> {
  const cfg = await lerConfigDaElevenLabs(p.admin, p.orgId);
  if (!cfg) return { ok: false, motivo: "sem_config" };

  const [{ data: agente }, { data: org }] = await Promise.all([
    p.admin
      .from("ai_agents")
      .select("id, name, system_prompt, config")
      .eq("organization_id", p.orgId)
      .eq("channel", "voice")
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    p.admin.from("organizations").select("display_name").eq("id", p.orgId).maybeSingle(),
  ]);
  const a = agente as { id: string; name: string | null; system_prompt: string | null; config: Record<string, unknown> | null } | null;
  if (!a) return { ok: false, motivo: "sem_agente_de_voz" };
  const empresa = (org as { display_name?: string } | null)?.display_name ?? "empresa";
  const minutos = typeof a.config?.voice_max_minutes === "number" ? a.config.voice_max_minutes : null;

  let agenteId: string;
  let numeroId: string;
  try {
    numeroId = await salvarNumero(cfg.chave, cfg.numeroId, cfg.ramal, `Ramal ${cfg.ramal.usuario} (${empresa})`, p.fetch);
    agenteId = await salvarAgente(
      cfg.chave,
      cfg.agenteId,
      configuracaoDoAgente({
        nome: `${a.name ?? "Agente de voz"} (${empresa})`,
        systemPrompt: a.system_prompt ?? "",
        duracaoMaximaS: minutos ? minutos * 60 : null,
      }),
      p.fetch,
    );
  } catch (err) {
    const detalhe = err instanceof ErroDaElevenLabs ? `${err.message}${err.codigo ? ` (${err.codigo})` : ""}` : undefined;
    return { ok: false, motivo: "elevenlabs", detalhe };
  }

  const { error } = await p.admin
    .from("voip_trunk_settings")
    .update({
      elevenlabs_agent_id: agenteId,
      elevenlabs_phone_number_id: numeroId,
      elevenlabs_synced_at: (p.agora ?? new Date()).toISOString(),
      ...(p.userId ? { updated_by: p.userId } : {}),
    })
    .eq("organization_id", p.orgId);
  if (error) return { ok: false, motivo: "banco", detalhe: error.message };

  await audit({
    action: "voip_trunk.elevenlabs_synced",
    ...(p.userId ? { actorUserId: p.userId } : {}),
    organizationId: p.orgId,
    resourceType: "voip_trunk_settings",
    resourceId: p.orgId,
    metadata: { agente_id: agenteId, numero_id: numeroId, agente_de_voz_id: a.id },
  });
  return { ok: true, agenteId, numeroId };
}

/** As empresas com a ElevenLabs ligada (chave e ids gravados, tronco ativo): a fila delas é do cron. */
export async function empresasComElevenLabs(admin: Admin): Promise<string[]> {
  return (await empresasComElevenLabsESincronia(admin)).map((e) => e.organizationId);
}

/** As mesmas empresas, com a data em que o agente foi enviado à ElevenLabs. */
export async function empresasComElevenLabsESincronia(admin: Admin): Promise<Array<{ organizationId: string; sincronizadoEm: string | null }>> {
  const { data, error } = await admin
    .from("voip_trunk_settings")
    .select("organization_id, elevenlabs_synced_at")
    .eq("is_active", true)
    .not("elevenlabs_key_encrypted", "is", null)
    .not("elevenlabs_agent_id", "is", null)
    .not("elevenlabs_phone_number_id", "is", null);
  if (error) throw new Error(`empresas com a ElevenLabs: ${error.message}`);
  return ((data ?? []) as Array<{ organization_id: string; elevenlabs_synced_at: string | null }>).map((l) => ({
    organizationId: l.organization_id,
    sincronizadoEm: l.elevenlabs_synced_at,
  }));
}
