/**
 * A agência (Nautilus 6.10): quem administra, quais empresas ela criou e como
 * cada uma está.
 *
 * Tudo aqui usa o cliente de serviço, então o recorte é feito à mão: a agência
 * vem da empresa ativa da sessão (nunca do corpo da requisição), e a lista de
 * empresas sai de `agencia_empresas` filtrada por essa agência. A conferência
 * de papel repete a do banco: admin de verdade, não por vínculo de agência.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { carregarConfiguracaoGuiada } from "@/lib/nautilus/configuracao-guiada";

export type MotivoSemAgencia = "nao_e_agencia" | "sem_permissao";

export type LeituraDaAgencia =
  | { ok: true; agenciaId: string; nome: string }
  | { ok: false; motivo: MotivoSemAgencia };

/** A empresa ativa é uma agência e a pessoa é admin dela (não por vínculo de agência)? */
export async function lerAgenciaDaSessao(
  admin: SupabaseClient,
  userId: string,
  orgId: string,
): Promise<LeituraDaAgencia> {
  const [{ data: org }, { data: vinculo }] = await Promise.all([
    admin.from("organizations").select("id, display_name, e_agencia").eq("id", orgId).maybeSingle(),
    admin
      .from("user_organizations")
      .select("role, via_agencia, provisional_until_handover")
      .eq("organization_id", orgId)
      .eq("user_id", userId)
      .is("revoked_at", null)
      .maybeSingle(),
  ]);
  const o = org as { id: string; display_name: string | null; e_agencia: boolean | null } | null;
  if (!o?.e_agencia) return { ok: false, motivo: "nao_e_agencia" };
  const v = vinculo as { role: string; via_agencia: boolean; provisional_until_handover: boolean } | null;
  if (!v || v.role !== "admin" || v.via_agencia || v.provisional_until_handover) return { ok: false, motivo: "sem_permissao" };
  return { ok: true, agenciaId: o.id, nome: o.display_name ?? "" };
}

export interface EmpresaDaAgencia {
  id: string;
  nome: string;
  criadaEm: string;
  modeloNome: string | null;
  /** Alguém que não é da agência já é admin (o dono assumiu). */
  donoEntrou: boolean;
  whatsappConectado: boolean;
  conversasNaSemana: number;
  negociosAbertos: number;
  configuracao: { feitos: number; total: number } | null;
}

/** O teto do painel: mais que isto vira página, quando houver agência desse tamanho. */
export const MAXIMO_DE_EMPRESAS_NO_PAINEL = 100;

/** As empresas da agência, da mais nova para a mais antiga. Uma leitura que falha deixa o número em branco. */
export async function listarEmpresasDaAgencia(
  admin: SupabaseClient,
  agenciaId: string,
  agora: Date = new Date(),
): Promise<EmpresaDaAgencia[]> {
  const { data: ligacoes, error } = await admin
    .from("agencia_empresas")
    .select("organization_id, modelo_id, created_at")
    .eq("agencia_id", agenciaId)
    .order("created_at", { ascending: false })
    .limit(MAXIMO_DE_EMPRESAS_NO_PAINEL);
  if (error) throw new Error(`leitura das empresas da agência falhou: ${error.message}`);
  const linhas = (ligacoes ?? []) as { organization_id: string; modelo_id: string | null; created_at: string }[];
  if (!linhas.length) return [];

  const ids = linhas.map((l) => l.organization_id);
  const modelos = [...new Set(linhas.map((l) => l.modelo_id).filter((m): m is string => Boolean(m)))];
  const semana = new Date(agora.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [{ data: orgs }, { data: nomesDosModelos }, { data: admins }] = await Promise.all([
    admin.from("organizations").select("id, display_name").in("id", ids),
    modelos.length ? admin.from("organizations").select("id, display_name").in("id", modelos) : Promise.resolve({ data: [] }),
    admin
      .from("user_organizations")
      .select("organization_id")
      .in("organization_id", ids)
      .eq("role", "admin")
      .eq("via_agencia", false)
      .eq("provisional_until_handover", false)
      .is("revoked_at", null),
  ]);
  const nome = (lista: unknown, id: string | null) =>
    ((lista ?? []) as { id: string; display_name: string | null }[]).find((o) => o.id === id)?.display_name ?? null;
  const comDono = new Set(((admins ?? []) as { organization_id: string }[]).map((a) => a.organization_id));

  return Promise.all(
    linhas.map(async (l) => {
      const org = l.organization_id;
      const contar = (tabela: string) =>
        admin.from(tabela).select("id", { count: "exact", head: true }).eq("organization_id", org);
      const [canais, conversas, negocios, configuracao] = await Promise.all([
        contar("channel_sessions").eq("status", "WORKING").is("archived_at", null),
        contar("conversations").gte("last_message_at", semana),
        contar("crm_leads").eq("status", "open"),
        carregarConfiguracaoGuiada(admin, org).catch(() => null),
      ]);
      return {
        id: org,
        nome: nome(orgs, org) ?? "",
        criadaEm: l.created_at,
        modeloNome: l.modelo_id === agenciaId ? null : nome(nomesDosModelos, l.modelo_id),
        donoEntrou: comDono.has(org),
        whatsappConectado: !canais.error && (canais.count ?? 0) > 0,
        conversasNaSemana: conversas.error ? 0 : (conversas.count ?? 0),
        negociosAbertos: negocios.error ? 0 : (negocios.count ?? 0),
        configuracao: configuracao ? { feitos: configuracao.feitos, total: configuracao.total } : null,
      };
    }),
  );
}

/** Para a empresa do cliente: qual agência a criou. `null` quando não há agência. */
export async function agenciaDaEmpresa(
  admin: SupabaseClient,
  orgId: string,
): Promise<{ agenciaId: string; nome: string; desde: string } | null> {
  const { data } = await admin
    .from("agencia_empresas")
    .select("agencia_id, created_at")
    .eq("organization_id", orgId)
    .maybeSingle();
  const l = data as { agencia_id: string; created_at: string } | null;
  if (!l) return null;
  const { data: org } = await admin.from("organizations").select("display_name").eq("id", l.agencia_id).maybeSingle();
  return { agenciaId: l.agencia_id, nome: (org as { display_name: string | null } | null)?.display_name ?? "", desde: l.created_at };
}

/** Um nome de empresa vira um endereço curto e único (o banco recusa repetido). */
export function slugDaEmpresa(nome: string, sufixo: string): string {
  const base = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "empresa"}-${sufixo}`;
}
