/**
 * NAUTILUS (Fase 4 do plano de paridade com a 3C, o "por SDR"): as ligações que
 * a equipe fez pelo CRM, por pessoa, no Painel do gestor. Entram o "Eu ligo"
 * (API4COM) e o "Ligar pelo WhatsApp"; a ligação da IA tem seção própria.
 *
 * Só conta ligação que SAIU: a que a API4COM recusou antes de discar (Webphone
 * fechado, token recusado) fica de fora, porque ninguém tocou.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { lerLigacaoHumana } from "./api4com/vocabulario";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any>;

export interface LigacaoDaEquipe {
  dono: string | null;
  canal: "telefone" | "whatsapp";
  atendeu: boolean;
  duracaoS: number;
  resultado: string | null;
}

export interface LinhaPorPessoa {
  id: string | null;
  nome: string;
  ligacoes: number;
  atendidas: number;
  tempoFaladoS: number;
  marcaramHorario: number;
  peloWhatsapp: number;
}

export interface ResumoDasLigacoesDaEquipe {
  total: number;
  atendidas: number;
  tempoFaladoS: number;
  porPessoa: LinhaPorPessoa[];
}

export function resumirLigacoesDaEquipe(ligacoes: LigacaoDaEquipe[], nomes: Map<string, string>, semDono: string): ResumoDasLigacoesDaEquipe {
  const porPessoa = new Map<string, LinhaPorPessoa>();
  for (const l of ligacoes) {
    const chave = l.dono ?? "";
    const linha = porPessoa.get(chave) ?? {
      id: l.dono,
      nome: (l.dono && nomes.get(l.dono)) || semDono,
      ligacoes: 0,
      atendidas: 0,
      tempoFaladoS: 0,
      marcaramHorario: 0,
      peloWhatsapp: 0,
    };
    linha.ligacoes += 1;
    if (l.atendeu) linha.atendidas += 1;
    linha.tempoFaladoS += l.duracaoS;
    if (l.resultado === "agendou") linha.marcaramHorario += 1;
    if (l.canal === "whatsapp") linha.peloWhatsapp += 1;
    porPessoa.set(chave, linha);
  }
  const linhas = [...porPessoa.values()].sort((a, b) => b.ligacoes - a.ligacoes || a.nome.localeCompare(b.nome));
  return {
    total: ligacoes.length,
    atendidas: ligacoes.filter((l) => l.atendeu).length,
    tempoFaladoS: ligacoes.reduce((s, l) => s + l.duracaoS, 0),
    porPessoa: linhas,
  };
}

interface Linha {
  owner_user_id: string | null;
  provider: string;
  answered_at: string | null;
  duration_ms: number | null;
  metadata: unknown;
}

export function ligacaoDaEquipe(l: Linha): LigacaoDaEquipe | null {
  const humana = lerLigacaoHumana(l.metadata);
  if (humana?.recusa) return null; // a API4COM recusou antes de discar
  return {
    dono: l.owner_user_id,
    canal: l.provider === "wacalls" ? "whatsapp" : "telefone",
    atendeu: l.answered_at != null,
    duracaoS: l.duration_ms ? Math.round(l.duration_ms / 1000) : 0,
    resultado: humana?.resultado ?? null,
  };
}

export async function carregarLigacoesDaEquipe(admin: Admin, p: { orgId: string; de: Date; ate: Date }): Promise<LigacaoDaEquipe[]> {
  const { data, error } = await admin
    .from("voice_calls")
    .select("owner_user_id, provider, handled_by, answered_at, duration_ms, metadata")
    .eq("organization_id", p.orgId)
    .eq("direction", "outbound")
    .eq("status", "ended")
    .in("provider", ["sip", "wacalls"])
    .gte("created_at", p.de.toISOString())
    .lt("created_at", p.ate.toISOString())
    .limit(5000);
  if (error) throw new Error(`ligações da equipe: ${error.message}`);
  return ((data ?? []) as Array<Linha & { handled_by: string | null }>)
    // A ligação da IA tem a seção própria; pelo WhatsApp, quem liga é sempre gente.
    .filter((l) => l.provider === "wacalls" || l.handled_by === "human")
    .map(ligacaoDaEquipe)
    .filter((l): l is LigacaoDaEquipe => l !== null);
}
