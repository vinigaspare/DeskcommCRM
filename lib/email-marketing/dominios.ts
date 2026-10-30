/**
 * NAUTILUS: O DOMÍNIO DE ENVIO DE CADA EMPRESA.
 *
 * A empresa digita o domínio (`suaempresa.com.br`), o CRM cria na conta Resend
 * da plataforma e mostra os registros DNS que ela precisa pôr no provedor do
 * domínio. "Conferir" pede ao Resend para olhar o DNS de novo e grava o estado.
 * Campanha de e-mail só sai de domínio `verified`.
 *
 * ── Domínio que já existe na conta ──────────────────────────────────────────
 * A verificação do DNS é a prova de que o domínio é de quem o cadastrou. Um
 * domínio que JÁ está verificado na conta (o da própria plataforma, por exemplo)
 * pularia essa prova. Por isso ligar um domínio que já existe só o administrador
 * da plataforma pode; a empresa recebe a recusa. E um domínio é de UMA empresa
 * (índice único em `email_dominios.dominio`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { criarDominio, lerDominio, pedirVerificacao, type DominioNoResend } from "./resend";

export const FORMATO_DE_DOMINIO = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** "https://www.SuaEmpresa.com.br/" → "suaempresa.com.br" (o www sai: e-mail não usa). */
export function normalizarDominio(entrada: string): string {
  return entrada
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");
}

export interface DominioDaEmpresa {
  id: string;
  dominio: string;
  status: string;
  registros: unknown;
  regiao: string | null;
  verificado_em: string | null;
  conferido_em: string | null;
  created_at: string;
}

const COLUNAS = "id, dominio, status, registros, regiao, verificado_em, conferido_em, created_at";

export async function listarDominios(admin: SupabaseClient, organizationId: string): Promise<DominioDaEmpresa[]> {
  const { data, error } = await admin
    .from("email_dominios")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as DominioDaEmpresa[];
}

export type ResultadoDeConectar =
  | { ok: true; dominio: DominioDaEmpresa }
  | {
      ok: false;
      motivo: "formato" | "de_outra_empresa" | "ja_existe_na_conta" | "limite_do_plano" | "recusado";
      mensagem: string;
    };

export async function conectarDominio(
  admin: SupabaseClient,
  entrada: { organizationId: string; dominio: string; userId: string; ehAdminDaPlataforma: boolean },
): Promise<ResultadoDeConectar> {
  const dominio = normalizarDominio(entrada.dominio);
  if (!FORMATO_DE_DOMINIO.test(dominio) || dominio.length > 253) {
    return { ok: false, motivo: "formato", mensagem: "Escreva só o domínio, como suaempresa.com.br." };
  }
  const { data: existente } = await admin
    .from("email_dominios")
    .select(`${COLUNAS}, organization_id`)
    .eq("dominio", dominio)
    .maybeSingle();
  if (existente) {
    const linha = existente as DominioDaEmpresa & { organization_id: string };
    if (linha.organization_id === entrada.organizationId) {
      const { organization_id: _o, ...dominioDaEmpresa } = linha;
      return { ok: true, dominio: dominioDaEmpresa };
    }
    return { ok: false, motivo: "de_outra_empresa", mensagem: "Esse domínio já está ligado a outra empresa." };
  }

  const criado = await criarDominio(dominio);
  if (!criado.ok) {
    const mensagens: Record<typeof criado.motivo, string> = {
      limite_do_plano: "A conta de e-mail da plataforma chegou ao limite de domínios. Fale com o suporte.",
      ja_existe_na_conta: "Esse domínio já está cadastrado na conta de e-mail da plataforma. Fale com o suporte.",
      recusado: `O serviço de e-mail recusou o domínio: ${criado.mensagem}`,
    };
    return { ok: false, motivo: criado.motivo, mensagem: mensagens[criado.motivo] };
  }
  if (criado.jaExistia && !entrada.ehAdminDaPlataforma) {
    return {
      ok: false,
      motivo: "ja_existe_na_conta",
      mensagem: "Esse domínio já está cadastrado na conta de e-mail da plataforma. Fale com o suporte.",
    };
  }
  const r = criado.dominio;
  const { data, error } = await admin
    .from("email_dominios")
    .insert({
      organization_id: entrada.organizationId,
      dominio,
      resend_domain_id: r.id,
      status: r.status,
      registros: r.registros,
      regiao: r.regiao,
      verificado_em: r.status === "verified" ? new Date().toISOString() : null,
      conferido_em: new Date().toISOString(),
      created_by: entrada.userId,
    })
    .select(COLUNAS)
    .single();
  if (error || !data) {
    return { ok: false, motivo: "recusado", mensagem: error?.message ?? "não deu para gravar o domínio" };
  }
  return { ok: true, dominio: data as DominioDaEmpresa };
}

/** Pede ao Resend para olhar o DNS de novo e grava o estado atual. */
export async function conferirDominio(
  admin: SupabaseClient,
  organizationId: string,
  id: string,
): Promise<DominioDaEmpresa | null> {
  const { data: linha } = await admin
    .from("email_dominios")
    .select("id, resend_domain_id, status, verificado_em")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (!linha) return null;
  const atual = linha as { id: string; resend_domain_id: string; status: string; verificado_em: string | null };
  if (atual.status !== "verified") await pedirVerificacao(atual.resend_domain_id);
  const r: DominioNoResend | null = await lerDominio(atual.resend_domain_id);
  if (!r) return null;
  const agora = new Date().toISOString();
  const { data, error } = await admin
    .from("email_dominios")
    .update({
      status: r.status,
      registros: r.registros,
      regiao: r.regiao,
      conferido_em: agora,
      verificado_em: r.status === "verified" ? (atual.verificado_em ?? agora) : null,
    })
    .eq("organization_id", organizationId)
    .eq("id", id)
    .select(COLUNAS)
    .single();
  if (error) throw new Error(error.message);
  return data as DominioDaEmpresa;
}

/** O domínio verificado da empresa, ou `null` (não existe, é de outra, ou ainda não verificou). */
export async function dominioVerificado(
  admin: SupabaseClient,
  organizationId: string,
  id: string,
): Promise<{ id: string; dominio: string } | null> {
  const { data } = await admin
    .from("email_dominios")
    .select("id, dominio, status")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  const d = data as { id: string; dominio: string; status: string } | null;
  return d && d.status === "verified" ? { id: d.id, dominio: d.dominio } : null;
}
