/**
 * Saúde do envio de eventos para as plataformas (Nautilus 5.10).
 *
 * Duas perguntas, e as duas saem do livro-razão (`ad_conversion_dispatches`),
 * sem chamar plataforma nenhuma:
 *  1. Para a tela: por plataforma, quantos foram, quantos voltaram recusados e
 *     por quê, quando foi o último que deu certo e que identificadores foram
 *     junto (a cobertura, que é o que sobe a qualidade do casamento).
 *  2. Para a Central de avisos: a autorização caiu (token vencido ou revogado)
 *     ou a recusa subiu? Um aviso aberto por empresa (`conversao_alerta`), que
 *     se resolve sozinho quando o envio volta ao normal.
 *
 * O cálculo é puro (`resumirSaude`, `problemasDaSaude`), para o teste julgar
 * sem banco; ler e escrever o aviso fica nas duas funções de baixo.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

export const KIND_DO_AVISO = "conversao_alerta" as const;
export const PLATAFORMAS_DA_SAUDE = ["meta_ads", "google_ads", "tiktok_ads"] as const;
export type PlataformaDaSaude = (typeof PLATAFORMAS_DA_SAUDE)[number];

export const NOME_DA_PLATAFORMA: Record<PlataformaDaSaude, string> = {
  meta_ads: "Meta",
  google_ads: "Google",
  tiktok_ads: "TikTok",
};

export interface LinhaDoLivro {
  platform: string;
  status: string;
  reason: string | null;
  detail: string | null;
  attempted_at: string;
  match_keys: string[] | null;
}

/** Os identificadores agrupados como a tela os explica. */
export const GRUPOS_DE_IDENTIFICADOR = {
  clique: ["ctwa_clid", "fbc", "fbp", "gclid", "gbraid", "wbraid", "ttclid", "ttp"],
  telefone: ["ph", "phone", "telefone"],
  email: ["em", "email"],
  nome: ["fn", "ln"],
  navegador: ["client_ip_address", "client_user_agent", "ip", "user_agent"],
} as const;
export type GrupoDeIdentificador = keyof typeof GRUPOS_DE_IDENTIFICADOR;

export interface SaudeDaPlataforma {
  plataforma: PlataformaDaSaude;
  enviados: number;
  recusados: number;
  pendentes: number;
  ultimoSucesso: string | null;
  ultimaRecusa: string | null;
  /** Os motivos de recusa mais comuns: o texto da plataforma, cortado. */
  motivos: Array<{ texto: string; vezes: number }>;
  /** % dos enviados (com registro de chaves) que levaram cada grupo. `null` sem base. */
  cobertura: Record<GrupoDeIdentificador, number | null>;
}

const DIA = 86_400_000;

/** O resumo da janela (padrão: 7 dias), por plataforma. */
export function resumirSaude(linhas: readonly LinhaDoLivro[]): SaudeDaPlataforma[] {
  return PLATAFORMAS_DA_SAUDE.map((plataforma) => {
    const daqui = linhas.filter((l) => l.platform === plataforma);
    const enviados = daqui.filter((l) => l.status === "sent");
    const recusados = daqui.filter((l) => l.status === "error");
    const maisNovo = (ls: LinhaDoLivro[]) =>
      ls.reduce<string | null>((m, l) => (!m || l.attempted_at > m ? l.attempted_at : m), null);
    const contagem = new Map<string, number>();
    for (const r of recusados) {
      const texto = (r.detail ?? r.reason ?? "sem detalhe").trim().slice(0, 140);
      contagem.set(texto, (contagem.get(texto) ?? 0) + 1);
    }
    const comChaves = enviados.filter((l) => Array.isArray(l.match_keys));
    const cobertura = Object.fromEntries(
      (Object.keys(GRUPOS_DE_IDENTIFICADOR) as GrupoDeIdentificador[]).map((g) => {
        if (comChaves.length === 0) return [g, null];
        const grupo: readonly string[] = GRUPOS_DE_IDENTIFICADOR[g];
        const com = comChaves.filter((l) => l.match_keys!.some((k) => grupo.includes(k))).length;
        return [g, Math.round((com / comChaves.length) * 100)];
      }),
    ) as Record<GrupoDeIdentificador, number | null>;
    return {
      plataforma,
      enviados: enviados.length,
      recusados: recusados.length,
      pendentes: daqui.filter((l) => l.status === "skipped").length,
      ultimoSucesso: maisNovo(enviados),
      ultimaRecusa: maisNovo(recusados),
      motivos: [...contagem.entries()]
        .map(([texto, vezes]) => ({ texto, vezes }))
        .sort((a, b) => b.vezes - a.vezes)
        .slice(0, 5),
      cobertura,
    };
  });
}

/** Recusa que diz "a autorização caiu": token vencido, revogado ou sem permissão. */
const RECUSA_DE_AUTORIZACAO =
  /(\b190\b|access token|token de acesso|oauth|invalid_grant|renovação de token falhou|unauthori[sz]ed|expired|session has expired|permission)/i;

/** Taxa de recusa a partir da qual a empresa é avisada (com um mínimo de tentativas). */
export const TAXA_DE_RECUSA_PARA_AVISAR = 0.3;
export const MINIMO_DE_TENTATIVAS = 5;

export interface ProblemaDoEnvio {
  plataforma: PlataformaDaSaude;
  tipo: "autorizacao" | "recusa_alta";
  frase: string;
}

/**
 * O que merece aviso nas últimas 24 horas. A autorização só conta como caída
 * quando nada deu certo DEPOIS da recusa: um token renovado no meio do dia já
 * resolveu o problema.
 */
export function problemasDaSaude(linhas: readonly LinhaDoLivro[], agora: Date): ProblemaDoEnvio[] {
  const desde = new Date(agora.getTime() - DIA).toISOString();
  const problemas: ProblemaDoEnvio[] = [];
  for (const plataforma of PLATAFORMAS_DA_SAUDE) {
    const nome = NOME_DA_PLATAFORMA[plataforma];
    const dia = linhas.filter((l) => l.platform === plataforma && l.attempted_at >= desde);
    const enviados = dia.filter((l) => l.status === "sent");
    const recusados = dia.filter((l) => l.status === "error");
    const ultimoSucesso = enviados.reduce<string>((m, l) => (l.attempted_at > m ? l.attempted_at : m), "");
    const autorizacao = recusados.filter(
      (l) => RECUSA_DE_AUTORIZACAO.test(l.detail ?? "") && l.attempted_at > ultimoSucesso,
    );
    if (autorizacao.length > 0) {
      problemas.push({
        plataforma,
        tipo: "autorizacao",
        frase: `A conexão com ${nome} perdeu a autorização (token vencido, revogado ou sem permissão). Os eventos pararam de chegar: conecte ${nome} de novo em Configurações, Conversões.`,
      });
      continue;
    }
    const tentativas = enviados.length + recusados.length;
    if (tentativas >= MINIMO_DE_TENTATIVAS && recusados.length / tentativas >= TAXA_DE_RECUSA_PARA_AVISAR) {
      problemas.push({
        plataforma,
        tipo: "recusa_alta",
        frase: `${nome} recusou ${recusados.length} de ${tentativas} eventos nas últimas 24 horas. O motivo está em Configurações, Conversões, Saúde do envio.`,
      });
    }
  }
  return problemas;
}

/** As linhas da janela, da organização. Lança em falha de leitura. */
export async function lerLivroDaJanela(
  admin: SupabaseClient,
  organizationId: string,
  dias: number,
  agora: Date = new Date(),
): Promise<LinhaDoLivro[]> {
  const { data, error } = await admin
    .from("ad_conversion_dispatches")
    .select("platform, status, reason, detail, attempted_at, match_keys")
    .eq("organization_id", organizationId)
    .gte("attempted_at", new Date(agora.getTime() - dias * DIA).toISOString())
    .order("attempted_at", { ascending: false })
    .limit(5000);
  if (error) throw new Error("Não foi possível ler o histórico de envios.");
  return (data ?? []) as LinhaDoLivro[];
}

/** Abre, atualiza ou resolve o aviso da empresa. Um aberto por empresa (índice da 9922). */
export async function sincronizarAvisoDoEnvio(
  admin: SupabaseClient,
  organizationId: string,
  problemas: readonly ProblemaDoEnvio[],
): Promise<"aberto" | "atualizado" | "resolvido" | "sem_mudanca"> {
  const { data: aberto, error } = await admin
    .from("agent_inbox_items")
    .select("id, body")
    .eq("organization_id", organizationId)
    .eq("kind", KIND_DO_AVISO)
    .eq("status", "open")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Não foi possível ler o aviso do envio.");
  const item = aberto as { id: string; body: string | null } | null;

  if (problemas.length === 0) {
    if (!item) return "sem_mudanca";
    const { data } = await admin
      .from("agent_inbox_items")
      .update({
        status: "resolved",
        body: `${(item.body ?? "").trim()}\n\nResolvido pelo sistema: os eventos voltaram a ser aceitos.`,
      })
      .eq("id", item.id)
      .eq("status", "open")
      .select("id");
    return (data ?? []).length > 0 ? "resolvido" : "sem_mudanca";
  }

  const corpo = ["O envio de eventos para as plataformas precisa de atenção:", ...problemas.map((p) => `- ${p.frase}`)].join("\n");
  if (item) {
    if ((item.body ?? "") === corpo) return "sem_mudanca";
    await admin.from("agent_inbox_items").update({ body: corpo }).eq("id", item.id).eq("status", "open");
    return "atualizado";
  }
  const { error: erroInsert } = await admin.from("agent_inbox_items").insert({
    organization_id: organizationId,
    kind: KIND_DO_AVISO,
    // `critical` quando a autorização caiu: nada mais chega à plataforma.
    severity: problemas.some((p) => p.tipo === "autorizacao") ? "critical" : "warn",
    title: "O envio de eventos para as plataformas precisa de atenção",
    body: corpo,
  });
  if (erroInsert) {
    // Corrida com outra rodada: o índice único segura o segundo aviso.
    if (erroInsert.code === "23505") return "sem_mudanca";
    logger.error("[conversoes.saude] aviso não gravado", { organizationId, error: erroInsert.message });
    throw new Error("Não foi possível abrir o aviso do envio.");
  }
  return "aberto";
}

/**
 * A rodada do vigia: toda empresa com conexão ligada (ou com aviso aberto, para
 * poder resolvê-lo) é conferida nas últimas 24 horas.
 */
export async function rodarVigiaDoEnvio(
  admin: SupabaseClient,
  agora: Date = new Date(),
): Promise<{ empresas: number; abertos: number; resolvidos: number; atualizados: number }> {
  const [{ data: conexoes, error: e1 }, { data: avisos, error: e2 }] = await Promise.all([
    admin.from("ad_platform_connections").select("organization_id").eq("enabled", true),
    admin.from("agent_inbox_items").select("organization_id").eq("kind", KIND_DO_AVISO).eq("status", "open"),
  ]);
  if (e1 || e2) throw new Error("Não foi possível ler as conexões das plataformas.");
  const empresas = [
    ...new Set(
      [...(conexoes ?? []), ...(avisos ?? [])].map((l) => (l as { organization_id: string }).organization_id),
    ),
  ];
  const r = { empresas: empresas.length, abertos: 0, resolvidos: 0, atualizados: 0 };
  for (const org of empresas) {
    try {
      const linhas = await lerLivroDaJanela(admin, org, 1, agora);
      const desfecho = await sincronizarAvisoDoEnvio(admin, org, problemasDaSaude(linhas, agora));
      if (desfecho === "aberto") r.abertos += 1;
      if (desfecho === "resolvido") r.resolvidos += 1;
      if (desfecho === "atualizado") r.atualizados += 1;
    } catch (err) {
      logger.warn("[conversoes.saude] empresa não conferida nesta rodada", {
        organizationId: org,
        erro: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return r;
}
