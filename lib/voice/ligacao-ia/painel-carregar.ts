/**
 * Lê do banco as ligações da IA de um período, para o Painel do gestor. As
 * contas moram em `painel.ts`. `voice_call_campaigns` é tabela só de servidor:
 * o cliente aqui é o admin, e toda leitura filtra a organização.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { lerMetadadoDaLigacaoIa } from "./missao";
import { resumirLigacoesDaIa, type LigacaoParaPainel, type ResumoDasLigacoesDaIa } from "./painel";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

/** O mesmo teto do painel: acima disso, a conta é das primeiras 5 mil. */
const TETO = 5000;

interface LinhaCrua {
  started_at: string;
  duration_ms: number | null;
  metadata: { elevenlabs?: { pedida_em?: unknown; avaliacao?: { nota?: unknown } } } | null;
}

export function ligacaoParaPainel(l: LinhaCrua): LigacaoParaPainel | null {
  const meta = lerMetadadoDaLigacaoIa(l.metadata);
  if (!meta) return null;
  const pedidaEm = l.metadata?.elevenlabs?.pedida_em;
  const nota = l.metadata?.elevenlabs?.avaliacao?.nota;
  return {
    quando: typeof pedidaEm === "string" ? pedidaEm : l.started_at,
    resultado: meta.resultado,
    duracaoS: l.duration_ms === null ? null : Math.round(l.duration_ms / 1000),
    nota: typeof nota === "number" ? nota : null,
    campanhaId: meta.pedida_por.tipo === "campanha" ? meta.pedida_por.id : null,
  };
}

export async function carregarLigacoesDaIa(
  admin: Admin,
  p: { orgId: string; de: Date; ate: Date; fuso: string; foraDeCampanha: string },
): Promise<ResumoDasLigacoesDaIa> {
  const { data, error } = await admin
    .from("voice_calls")
    .select("started_at, duration_ms, metadata")
    .eq("organization_id", p.orgId)
    .eq("handled_by", "ai")
    .gte("created_at", p.de.toISOString())
    .lt("created_at", p.ate.toISOString())
    .order("created_at", { ascending: true })
    .limit(TETO);
  if (error) throw new Error(error.message);
  const ligacoes = ((data ?? []) as LinhaCrua[]).map(ligacaoParaPainel).filter((l): l is LigacaoParaPainel => l !== null);

  const ids = [...new Set(ligacoes.map((l) => l.campanhaId).filter((x): x is string => Boolean(x)))];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    const { data: campanhas } = await admin.from("voice_call_campaigns").select("id, nome").eq("organization_id", p.orgId).in("id", ids);
    for (const c of (campanhas ?? []) as Array<{ id: string; nome: string }>) nomes.set(c.id, c.nome);
  }
  return resumirLigacoesDaIa(ligacoes, { fuso: p.fuso, nomes, foraDeCampanha: p.foraDeCampanha });
}
