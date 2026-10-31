/**
 * NAUTILUS: O VIGIA DO INSTAGRAM (Fase 5 do plano).
 *
 * A cada rodada (`cron/instagram-vigia`, 10 minutos), cada conta conectada é
 * conferida em quatro pontos, com as lições do vigia do Motor de DM:
 * 1. Chave de acesso viva: só o erro 190 conta como caída (sessão marcada
 *    FAILED). Outro erro (limite, instabilidade, rede) só vira aviso depois de
 *    3 rodadas seguidas, para não gritar "parado" à toa.
 * 2. Assinatura dos eventos (`subscribed_apps`): faltando campo, é refeita
 *    sozinha; o 613 é limite de chamadas, não "assinatura sumiu", e espera a
 *    próxima rodada. Conta com token de outro sistema (`tokenCompartilhado`, o
 *    Motor de DM) só é conferida: quem assina é o dono do app.
 * 3. Vencimento: chave a menos de 14 dias de vencer.
 * 4. Eventos parados: gatilho do Instagram pendente há mais de 10 minutos.
 *
 * Um aviso aberto por conta na Central de avisos (`instagram_alerta`), com a
 * lista do que está errado; quando a conferência volta limpa, o aviso se
 * resolve sozinho com "Resolvido pelo sistema".
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { CHANNEL_PROVIDER_INSTAGRAM } from "../capabilities";
import { assinarConta, CAMPOS_ASSINADOS, camposAssinados, ErroDoInstagram, lerConta } from "./api";
import { contaDaEmpresa, type ContaConectada } from "./conta";

export const KIND_DO_AVISO = "instagram_alerta" as const;
const DIAS_PARA_AVISAR_VENCIMENTO = 14;
const RODADAS_ANTES_DE_AVISAR_INSTABILIDADE = 3;
const MINUTOS_DE_FILA_PARADA = 10;

export type ChaveDoProblema = "token_caido" | "meta_instavel" | "assinatura" | "token_vencendo" | "fila_parada";

export interface Problema {
  chave: ChaveDoProblema;
  detalhe: string;
}

/** A frase de cada problema, como aparece no aviso. */
export function fraseDoProblema(p: Problema): string {
  switch (p.chave) {
    case "token_caido":
      return `A Meta derrubou a chave de acesso desta conta (${p.detalhe}). O Direct e as automações pararam: conecte o Instagram de novo.`;
    case "meta_instavel":
      return `Não consigo conferir a conta no Instagram: ${p.detalhe}. Pode ser instabilidade da Meta.`;
    case "assinatura":
      return `A assinatura dos eventos está incompleta e não voltou sozinha: ${p.detalhe}.`;
    case "token_vencendo":
      return `A chave de acesso ${p.detalhe}. Conecte o Instagram de novo para renovar.`;
    case "fila_parada":
      return `${p.detalhe} do Instagram esperando há mais de ${MINUTOS_DE_FILA_PARADA} minutos para rodar nas automações.`;
  }
}

export function corpoDoAviso(usuario: string | null, problemas: readonly Problema[]): string {
  const conta = usuario ? `@${usuario}` : "A conta do Instagram";
  return [`${conta} precisa de atenção:`, ...problemas.map((p) => `- ${fraseDoProblema(p)}`)].join("\n");
}

interface EstadoDoVigia {
  falhasSeguidas?: number;
  conferidoEm?: string;
}

function estadoDoVigia(metadata: Record<string, unknown>): EstadoDoVigia {
  const ig = (metadata.instagram ?? {}) as { vigia?: EstadoDoVigia };
  return ig.vigia ?? {};
}

/** Confere uma conta. Não escreve aviso: só diz o que achou e o que consertou. */
export async function conferirConta(
  admin: SupabaseClient,
  conta: ContaConectada,
  linha: { instagram_token_expira_em: string | null },
  agora: Date,
): Promise<{ problemas: Problema[]; consertos: string[]; falhasSeguidas: number; tokenMorto: boolean }> {
  const problemas: Problema[] = [];
  const consertos: string[] = [];
  let falhasSeguidas = estadoDoVigia(conta.metadata).falhasSeguidas ?? 0;
  let tokenMorto = false;
  let viva = false;

  try {
    await lerConta(conta.token);
    viva = true;
    falhasSeguidas = 0;
  } catch (err) {
    if (err instanceof ErroDoInstagram && err.tokenMorto) {
      tokenMorto = true;
      problemas.push({ chave: "token_caido", detalhe: err.message.slice(0, 140) });
    } else {
      falhasSeguidas += 1;
      if (falhasSeguidas >= RODADAS_ANTES_DE_AVISAR_INSTABILIDADE) {
        problemas.push({
          chave: "meta_instavel",
          detalhe: `${falhasSeguidas} conferências seguidas sem resposta (${(err instanceof Error ? err.message : String(err)).slice(0, 100)})`,
        });
      }
    }
  }

  if (viva) {
    try {
      const atuais = await camposAssinados(conta.token);
      const falta = CAMPOS_ASSINADOS.filter((c) => !atuais.includes(c));
      // Token de outro sistema: o app é do dono dele, e quem assina é ele. O
      // Motor de DM assina só comentários e mensagens; o resto é opcional aqui.
      const essenciais = conta.instagram.tokenCompartilhado ? (["comments", "messages"] as const) : CAMPOS_ASSINADOS;
      const faltaEssencial = essenciais.filter((c) => !atuais.includes(c));
      if (faltaEssencial.length > 0) {
        if (conta.instagram.tokenCompartilhado) {
          problemas.push({ chave: "assinatura", detalhe: `faltam ${faltaEssencial.join(", ")} no app de origem` });
        } else {
          try {
            await assinarConta(conta.token);
            consertos.push(`assinatura refeita (${falta.join(", ")})`);
          } catch (err) {
            if (err instanceof ErroDoInstagram && err.codigo === 613) {
              consertos.push("assinatura faltando; a Meta pediu para esperar, tenta de novo na próxima rodada");
            } else {
              problemas.push({ chave: "assinatura", detalhe: `faltam ${falta.join(", ")} e a Meta recusou refazer` });
            }
          }
        }
      }
    } catch (err) {
      // Não deu para conferir agora (limite, rede): não é "assinatura sumiu".
      logger.info("instagram vigia: assinatura não conferida nesta rodada", {
        sessao: conta.id,
        erro: err instanceof Error ? err.message.slice(0, 120) : String(err),
      });
    }
  }

  if (linha.instagram_token_expira_em) {
    const dias = Math.floor((new Date(linha.instagram_token_expira_em).getTime() - agora.getTime()) / 86_400_000);
    if (dias < DIAS_PARA_AVISAR_VENCIMENTO) {
      problemas.push({ chave: "token_vencendo", detalhe: dias < 0 ? "venceu" : `vence em ${dias} dia(s)` });
    }
  }

  const limite = new Date(agora.getTime() - MINUTOS_DE_FILA_PARADA * 60_000).toISOString();
  const { count } = await admin
    .from("event_log")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", conta.organizationId)
    .like("event_type", "instagram.%")
    .eq("status", "pending")
    .lt("created_at", limite);
  if ((count ?? 0) > 0) problemas.push({ chave: "fila_parada", detalhe: `${count} evento(s)` });

  return { problemas, consertos, falhasSeguidas, tokenMorto };
}

/** Abre, atualiza ou resolve o aviso da conta. Um aberto por conta (índice único da 9917). */
export async function sincronizarAviso(
  admin: SupabaseClient,
  conta: { id: string; organizationId: string; usuario: string | null },
  problemas: readonly Problema[],
): Promise<"aberto" | "atualizado" | "resolvido" | "sem_mudanca"> {
  const { data: aberto } = await admin
    .from("agent_inbox_items")
    .select("id, body")
    .eq("organization_id", conta.organizationId)
    .eq("kind", KIND_DO_AVISO)
    .eq("status", "open")
    .eq("ref_id", conta.id)
    .limit(1)
    .maybeSingle();
  const item = aberto as { id: string; body: string | null } | null;

  if (problemas.length === 0) {
    if (!item) return "sem_mudanca";
    const { data } = await admin
      .from("agent_inbox_items")
      .update({ status: "resolved", body: `${(item.body ?? "").trim()}\n\nResolvido pelo sistema: a conferência voltou limpa.` })
      .eq("id", item.id)
      .eq("status", "open")
      .select("id");
    return (data ?? []).length > 0 ? "resolvido" : "sem_mudanca";
  }

  const corpo = corpoDoAviso(conta.usuario, problemas);
  if (item) {
    if ((item.body ?? "") === corpo) return "sem_mudanca";
    await admin.from("agent_inbox_items").update({ body: corpo }).eq("id", item.id).eq("status", "open");
    return "atualizado";
  }
  const grave = problemas.some((p) => p.chave === "token_caido");
  const { error } = await admin.from("agent_inbox_items").insert({
    organization_id: conta.organizationId,
    kind: KIND_DO_AVISO,
    // `critical` só quando o Direct e as automações pararam de fato.
    severity: grave ? "critical" : "warn",
    title: "A conta do Instagram precisa de atenção",
    body: corpo,
    ref_kind: "channel_session",
    ref_id: conta.id,
  });
  if (error?.code === "23505") return "sem_mudanca";
  if (error) throw new Error(`instagram vigia: aviso não abriu: ${error.message}`);
  return "aberto";
}

export interface ResultadoDoVigia {
  contas: number;
  comProblema: number;
  avisosAbertos: number;
  avisosResolvidos: number;
  consertos: number;
}

export async function rodarVigiaDoInstagram(admin: SupabaseClient, agora = new Date()): Promise<ResultadoDoVigia> {
  const r: ResultadoDoVigia = { contas: 0, comProblema: 0, avisosAbertos: 0, avisosResolvidos: 0, consertos: 0 };
  const { data } = await admin
    .from("channel_sessions")
    .select("id, organization_id, instagram_account_id, instagram_token_expira_em, metadata")
    .eq("provider", CHANNEL_PROVIDER_INSTAGRAM)
    .is("archived_at", null)
    .limit(200);
  for (const linha of (data ?? []) as {
    id: string;
    organization_id: string;
    instagram_account_id: string;
    instagram_token_expira_em: string | null;
    metadata: Record<string, unknown> | null;
  }[]) {
    r.contas++;
    try {
      const conta = await contaDaEmpresa(admin, linha.organization_id, linha.instagram_account_id);
      const usuario = (linha.metadata?.instagram as { usuario?: string } | undefined)?.usuario ?? null;
      const problemas: Problema[] = [];
      let consertos: string[] = [];
      let falhasSeguidas = 0;
      let tokenMorto = false;
      if (!conta) {
        problemas.push({ chave: "token_caido", detalhe: "a chave guardada não pôde ser lida" });
      } else {
        const c = await conferirConta(admin, conta, linha, agora);
        problemas.push(...c.problemas);
        consertos = c.consertos;
        falhasSeguidas = c.falhasSeguidas;
        tokenMorto = c.tokenMorto;
      }
      if (problemas.length > 0) r.comProblema++;
      r.consertos += consertos.length;

      const meta = linha.metadata ?? {};
      const ig = (meta.instagram ?? {}) as Record<string, unknown>;
      await admin
        .from("channel_sessions")
        .update({
          ...(tokenMorto ? { status: "FAILED", status_reason: "instagram_token_invalido" } : {}),
          metadata: { ...meta, instagram: { ...ig, vigia: { falhasSeguidas, conferidoEm: agora.toISOString() } } },
        })
        .eq("organization_id", linha.organization_id)
        .eq("id", linha.id);

      const desfecho = await sincronizarAviso(admin, { id: linha.id, organizationId: linha.organization_id, usuario }, problemas);
      if (desfecho === "aberto") r.avisosAbertos++;
      if (desfecho === "resolvido") r.avisosResolvidos++;
    } catch (err) {
      logger.error("instagram vigia: conta não conferida", {
        sessao: linha.id,
        erro: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return r;
}
