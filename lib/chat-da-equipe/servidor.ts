/**
 * NAUTILUS: o chat da equipe do lado do servidor.
 *
 * As três tabelas são server-only: quem chega aqui já passou por `requireRole`,
 * e TODA consulta leva o `organization_id` da sessão. É esse filtro que faz a
 * Beta não ver canal da Alfa, nem por id.
 */
import type { createAdminClient } from "@/lib/supabase/admin";

import {
  CANAL_PADRAO,
  TETO_DA_CONTAGEM,
  contarNaoLidas,
  marcoDeLeitura,
  type CanalComContagem,
  type CanalDoChat,
  type MencaoNaoLida,
} from "./regras";

type Admin = ReturnType<typeof createAdminClient>;

export const COLUNAS_DO_CANAL = "id, nome, descricao, criado_por, arquivado_em, created_at";
export const COLUNAS_DA_MENSAGEM = "id, canal_id, resposta_a, autor_id, autor_nome, corpo, mencionados, created_at";

export interface MembroDaEmpresa {
  user_id: string;
  created_at: string;
}

/** Quem pode estar no chat: membro ativo da empresa que não é só leitor. */
export async function membrosDaEmpresa(admin: Admin, orgId: string): Promise<MembroDaEmpresa[]> {
  const { data, error } = await admin
    .from("user_organizations")
    .select("user_id, created_at")
    .eq("organization_id", orgId)
    .is("revoked_at", null)
    .neq("role", "viewer");
  if (error) throw new Error(error.message);
  return (data ?? []) as MembroDaEmpresa[];
}

/** Um canal ATIVO desta empresa, ou `null` (de outra empresa e inexistente dão o mesmo). */
export async function canalDaEmpresa(admin: Admin, orgId: string, canalId: string): Promise<CanalDoChat | null> {
  const { data } = await admin
    .from("team_chat_channels")
    .select(COLUNAS_DO_CANAL)
    .eq("organization_id", orgId)
    .eq("id", canalId)
    .maybeSingle();
  return (data as CanalDoChat | null) ?? null;
}

/**
 * A empresa que nunca teve canal ganha o `geral` na primeira visita.
 *
 * "Nunca teve": conta os arquivados também. Quem arquivou todos os canais fez
 * uma escolha, e o `geral` não volta sozinho por cima dela. Duas abas abrindo
 * ao mesmo tempo esbarram no índice único, e a segunda só lê.
 */
export async function garantirCanalPadrao(admin: Admin, orgId: string, userId: string): Promise<void> {
  const { count } = await admin
    .from("team_chat_channels")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", orgId);
  if ((count ?? 0) > 0) return;
  await admin.from("team_chat_channels").insert({
    organization_id: orgId,
    nome: CANAL_PADRAO,
    descricao: "Conversa da equipe toda.",
    criado_por: userId,
  });
}

export interface ContagemDaPessoa {
  canais: CanalComContagem[];
  total: number;
  mencoes: MencaoNaoLida[];
}

/**
 * Os canais ativos com as não lidas de quem pediu, e as menções ainda não lidas.
 *
 * Uma leitura só das mensagens recentes (desde o marco mais antigo, até o teto),
 * e a conta sai de `contarNaoLidas`. Passando do teto, a contagem fica por baixo,
 * mas o menu já mostra 99+ muito antes.
 */
export async function contagemDaPessoa(
  admin: Admin,
  orgId: string,
  userId: string,
): Promise<ContagemDaPessoa> {
  const [{ data: canaisRaw, error: erroCanais }, { data: leituras }, { data: vinculo }] = await Promise.all([
    admin
      .from("team_chat_channels")
      .select(COLUNAS_DO_CANAL)
      .eq("organization_id", orgId)
      .is("arquivado_em", null)
      .order("nome", { ascending: true }),
    admin.from("team_chat_reads").select("canal_id, lido_ate").eq("organization_id", orgId).eq("user_id", userId),
    admin
      .from("user_organizations")
      .select("created_at")
      .eq("organization_id", orgId)
      .eq("user_id", userId)
      .is("revoked_at", null)
      .maybeSingle(),
  ]);
  if (erroCanais) throw new Error(erroCanais.message);
  const canais = (canaisRaw ?? []) as CanalDoChat[];
  if (canais.length === 0) return { canais: [], total: 0, mencoes: [] };

  const lidoAte = new Map(
    ((leituras ?? []) as Array<{ canal_id: string; lido_ate: string }>).map((l) => [l.canal_id, l.lido_ate]),
  );
  const entrouEm = (vinculo as { created_at?: string } | null)?.created_at ?? null;
  const marcos = new Map(
    canais.map((c) => [c.id, marcoDeLeitura(lidoAte.get(c.id) ?? null, entrouEm, c.created_at)]),
  );
  const maisAntigo = [...marcos.values()].reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b));

  const { data: recentes, error: erroMensagens } = await admin
    .from("team_chat_messages")
    .select("id, canal_id, resposta_a, autor_id, autor_nome, corpo, mencionados, created_at")
    .eq("organization_id", orgId)
    .in(
      "canal_id",
      canais.map((c) => c.id),
    )
    .gt("created_at", maisAntigo)
    .order("created_at", { ascending: false })
    .limit(TETO_DA_CONTAGEM);
  if (erroMensagens) throw new Error(erroMensagens.message);
  const mensagens = (recentes ?? []) as Array<{
    id: string;
    canal_id: string;
    resposta_a: string | null;
    autor_id: string | null;
    autor_nome: string | null;
    corpo: string;
    mencionados: string[] | null;
    created_at: string;
  }>;
  const normalizadas = mensagens.map((m) => ({ ...m, mencionados: m.mencionados ?? [] }));
  const contagem = contarNaoLidas(normalizadas, marcos, userId);

  const nomeDoCanal = new Map(canais.map((c) => [c.id, c.nome]));
  const mencoes: MencaoNaoLida[] = normalizadas
    .filter((m) => {
      const marco = marcos.get(m.canal_id);
      return (
        !!marco &&
        m.autor_id !== userId &&
        m.mencionados.includes(userId) &&
        Date.parse(m.created_at) > Date.parse(marco)
      );
    })
    .slice(0, 20)
    .map((m) => ({
      id: m.id,
      canal_id: m.canal_id,
      canal_nome: nomeDoCanal.get(m.canal_id) ?? "",
      resposta_a: m.resposta_a,
      autor_nome: m.autor_nome,
      corpo: m.corpo,
      created_at: m.created_at,
    }));

  const comContagem = canais.map((c) => ({ ...c, ...(contagem.get(c.id) ?? { nao_lidas: 0, mencoes: 0 }) }));
  return {
    canais: comContagem,
    total: comContagem.reduce((soma, c) => soma + c.nao_lidas, 0),
    mencoes,
  };
}
