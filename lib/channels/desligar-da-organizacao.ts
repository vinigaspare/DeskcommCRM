/**
 * Desliga do transporte TODOS os canais de uma organização que vai deixar de
 * existir — o par da conexão, visto pela exclusão de tenant
 * (`lib/tenants/exclusao.ts`).
 *
 * Mora aqui, e não na exclusão, porque só a fronteira de canais nomeia o
 * transporte (cerca `pnpm lint:channels`): quem pede é "o tenant está sendo
 * excluído", quem sabe o que cada transporte exige para soltar o número é este
 * módulo. É o mesmo desligamento da exclusão de UM canal
 * (`app/api/v1/channel-sessions/[id]/route.ts`), aplicado a todos:
 *
 *  - sessão por QR: sai do aparelho (logout) e o servidor apaga a sessão;
 *  - número oficial: o webhook do número volta para a URL do app.
 *    A inscrição na WABA não entra: ela é compartilhada com outros números.
 *
 * Em DUAS metades, e a separação é o desenho (decisão do dono, recorte do
 * #1967): `inventariarCanaisDaOrganizacao` LÊ do banco — inclusive a credencial
 * do número oficial, já decifrada, e a sessão de voz — ANTES da transação que
 * apaga as linhas; `desligarCanaisInventariados` só fala com o transporte, sem
 * banco, e roda DEPOIS do commit. Se a transação falhar, nada lá fora caiu: o
 * WhatsApp da empresa segue funcionando e o tenant fica suspenso e intacto. O
 * preço declarado: um desligamento que falha depois do commit deixa a sessão
 * órfã no provedor, com o desfecho `falhou` no registro final.
 *
 * Se a tentativa MORRE depois do commit (resposta perdida, processo
 * reiniciado), o inventário em memória some junto. A lápide da exclusão
 * guarda os identificadores sem segredo de cada canal (migration 0614), e
 * `inventarioDaLapide` os devolve para a nova tentativa: a sessão por QR e a
 * voz voltam a ser desligáveis; o número oficial não — o token só existia na
 * memória da tentativa que morreu —, e vai para o registro como `falhou`, com
 * o `phone_number_id` na lápide para quem for desfazer à mão.
 *
 * Best-effort, canal por canal: um transporte fora do ar não segura a exclusão
 * que o admin pediu, e o desfecho de cada canal volta para o registro final.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { CHANNEL_PROVIDER_WAHA } from "@/lib/channels/capabilities";
import { fecharAvisoDePausaDoCanalArquivado } from "@/lib/channels/central-de-pausa";
import { desfazerWebhookDoNumero } from "@/lib/channels/meta/webhook-override";
import { desligarSessaoDeVozNoTransporte } from "@/lib/voice/desparear";
import { getWacallsClient } from "@/lib/wacalls/client";
import { getWahaClient } from "@/lib/waha/client";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

export type DesfechoDoDesligamento = "ok" | "falhou" | "nao_se_aplica";

export interface CanalDesligado {
  id: string;
  provedor: string;
  desfecho: DesfechoDoDesligamento;
  motivo?: string;
}

/** O que a lápide guarda de cada canal — sem credencial nenhuma. */
export interface CanalNaLapide {
  id: string;
  provider: string;
  waha_session_name: string | null;
  meta_phone_number_id: string | null;
  wacalls_session_id: string | null;
  archived_at: string | null;
}

interface LinhaDoCanal extends CanalNaLapide {
  meta_token_encrypted: string | null;
}

/** A sessão de voz (WaCalls) é a da linha `provider='wacalls'` não arquivada. */
function sessaoDeVozDa(linha: CanalNaLapide): string | null {
  return linha.provider === "wacalls" && !linha.archived_at && linha.wacalls_session_id
    ? linha.wacalls_session_id
    : null;
}

/** O que o desligamento precisa saber de um canal, lido antes da transação. */
export interface CanalInventariado {
  id: string;
  provider: string;
  wahaSessionName: string | null;
  /** Número oficial: o token já decifrado (em memória), ou o motivo de não ter. */
  meta: { phoneNumberId: string; token: string | null; motivo?: string } | null;
}

export interface InventarioDeCanais {
  canais: CanalInventariado[];
  /** A sessão de voz (WaCalls) da linha `provider='wacalls'` não arquivada. */
  sessaoDeVoz: string | null;
}

function mensagemDe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Metade 1 — só leitura, sem efeito externo. Roda ANTES da transação. */
export async function inventariarCanaisDaOrganizacao(
  admin: SupabaseClient,
  orgId: string,
): Promise<InventarioDeCanais> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select(
      "id, provider, waha_session_name, meta_phone_number_id, meta_token_encrypted, wacalls_session_id, archived_at",
    )
    .eq("organization_id", orgId);
  if (error) throw new Error(`inventariar_canais: ${error.message}`);

  const canais: CanalInventariado[] = [];
  let sessaoDeVoz: string | null = null;
  for (const linha of (data ?? []) as LinhaDoCanal[]) {
    sessaoDeVoz = sessaoDeVozDa(linha) ?? sessaoDeVoz;
    let meta: CanalInventariado["meta"] = null;
    if (linha.provider !== CHANNEL_PROVIDER_WAHA && linha.meta_token_encrypted && linha.meta_phone_number_id) {
      try {
        const token = await decryptWebhookSecret(admin, linha.meta_token_encrypted);
        meta = token
          ? { phoneNumberId: linha.meta_phone_number_id, token }
          : { phoneNumberId: linha.meta_phone_number_id, token: null, motivo: "credencial_ilegivel" };
      } catch (err) {
        meta = { phoneNumberId: linha.meta_phone_number_id, token: null, motivo: mensagemDe(err) };
      }
    }
    canais.push({ id: linha.id, provider: linha.provider, wahaSessionName: linha.waha_session_name, meta });
  }
  return { canais, sessaoDeVoz };
}

/** Metade 1 da RETOMADA — o inventário a partir da lápide, sem banco nem credencial. */
export function inventarioDaLapide(linhas: CanalNaLapide[]): InventarioDeCanais {
  let sessaoDeVoz: string | null = null;
  const canais = linhas.map((linha): CanalInventariado => {
    sessaoDeVoz = sessaoDeVozDa(linha) ?? sessaoDeVoz;
    return {
      id: linha.id,
      provider: linha.provider,
      wahaSessionName: linha.waha_session_name,
      meta:
        linha.provider !== CHANNEL_PROVIDER_WAHA && linha.meta_phone_number_id
          ? { phoneNumberId: linha.meta_phone_number_id, token: null, motivo: "credencial_perdida_na_interrupcao" }
          : null,
    };
  });
  return { canais, sessaoDeVoz };
}

/** Metade 2 — só transporte, sem banco. Roda DEPOIS do commit. */
export async function desligarCanaisInventariados(
  inventario: InventarioDeCanais,
): Promise<CanalDesligado[]> {
  const waha = getWahaClient();
  const saida: CanalDesligado[] = [];
  for (const canal of inventario.canais) {
    try {
      if (canal.provider === CHANNEL_PROVIDER_WAHA) {
        if (!waha || !canal.wahaSessionName) {
          saida.push({ id: canal.id, provedor: canal.provider, desfecho: "nao_se_aplica" });
          continue;
        }
        await waha.logoutSession(canal.wahaSessionName);
        await waha.deleteSession(canal.wahaSessionName);
        saida.push({ id: canal.id, provedor: canal.provider, desfecho: "ok" });
      } else if (canal.meta) {
        if (!canal.meta.token) {
          saida.push({
            id: canal.id,
            provedor: canal.provider,
            desfecho: "falhou",
            motivo: canal.meta.motivo ?? "credencial_ilegivel",
          });
          continue;
        }
        const desfecho = await desfazerWebhookDoNumero({
          phoneNumberId: canal.meta.phoneNumberId,
          token: canal.meta.token,
        });
        saida.push({
          id: canal.id,
          provedor: canal.provider,
          desfecho: desfecho.ok ? "ok" : "falhou",
          ...(desfecho.ok
            ? {}
            : { motivo: String(desfecho.motivo ?? desfecho.etapa ?? "recusado") }),
        });
      } else {
        saida.push({ id: canal.id, provedor: canal.provider, desfecho: "nao_se_aplica" });
      }
    } catch (err) {
      saida.push({
        id: canal.id,
        provedor: canal.provider,
        desfecho: "falhou",
        motivo: mensagemDe(err),
      });
    }
  }
  return saida;
}

/** O desfecho de fechar a entrada de uma organização que vai virar lápide. */
export interface EntradaFechada {
  /** Quantos canais estavam de pé e foram arquivados no banco. */
  arquivados: number;
  canais: CanalDesligado[];
  voz: DesfechoDoDesligamento;
}

/**
 * Fecha a ENTRADA de uma organização que continua existindo, mas não opera mais
 * (a empresa anonimizada a pedido da loja, `workers/lgpd-redact-worker.ts`).
 *
 * Diferente da exclusão, aqui o banco não some: os canais ficam ARQUIVADOS
 * (`archived_at`), e é isso que as portas de entrada já recusam (WhatsApp por
 * QR, número oficial, e-mail, Instagram e o webhook de canal). A ordem é a do
 * desenho acima: inventário (lê a credencial), depois o arquivamento no banco,
 * depois o transporte. Se o transporte falhar, o canal já está arquivado e a
 * entrada já recusa; o desfecho volta para o registro.
 *
 * Só canal de pé entra no inventário: rodar de novo não desliga duas vezes.
 */
export async function fecharEntradaDaOrganizacao(
  admin: SupabaseClient,
  orgId: string,
): Promise<EntradaFechada> {
  const { data: dePe, error } = await admin
    .from("channel_sessions")
    .select("id")
    .eq("organization_id", orgId)
    .is("archived_at", null);
  if (error) throw new Error(`fechar_entrada_leitura: ${error.message}`);
  const ids = new Set(((dePe ?? []) as Array<{ id: string }>).map((c) => c.id));
  if (ids.size === 0) return { arquivados: 0, canais: [], voz: "nao_se_aplica" };

  const inventario = await inventariarCanaisDaOrganizacao(admin, orgId);
  const vivos: InventarioDeCanais = {
    canais: inventario.canais.filter((c) => ids.has(c.id)),
    sessaoDeVoz: inventario.sessaoDeVoz,
  };

  const agora = new Date().toISOString();
  const { error: arquivarErro } = await admin
    .from("channel_sessions")
    .update({ archived_at: agora, status: "STOPPED", last_status_change_at: agora })
    .eq("organization_id", orgId)
    .is("archived_at", null);
  if (arquivarErro) throw new Error(`fechar_entrada_arquivar: ${arquivarErro.message}`);
  // Canal arquivado não fica com aviso de pausa aberto (nunca lança).
  for (const id of ids) await fecharAvisoDePausaDoCanalArquivado(admin, { id, organization_id: orgId });

  const canais = await desligarCanaisInventariados(vivos);
  let voz: DesfechoDoDesligamento = "nao_se_aplica";
  const transporteDeVoz = vivos.sessaoDeVoz ? getWacallsClient() : null;
  if (vivos.sessaoDeVoz && transporteDeVoz) {
    try {
      await desligarSessaoDeVozNoTransporte(transporteDeVoz, vivos.sessaoDeVoz);
      voz = "ok";
    } catch {
      voz = "falhou";
    }
  }
  return { arquivados: ids.size, canais, voz };
}
