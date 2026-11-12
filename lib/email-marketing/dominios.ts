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
 *
 * ── O domínio que não verifica não fica reservado ───────────────────────────
 * Até o DNS conferir, o nome está só reservado, sem prova nenhuma de que é de
 * quem o digitou. A reserva vale `DIAS_PARA_VERIFICAR` dias: depois disso o
 * domínio sai da conta e da tabela (o cron `email-dominios-pendentes`, e também
 * a próxima empresa que tentar o mesmo nome). Uma empresa tem no máximo
 * `MAXIMO_DE_PENDENTES` aguardando o DNS ao mesmo tempo, porque a conta Resend é
 * uma só para a instalação inteira; e o domínio que ainda não verificou pode ser
 * removido pela tela. Domínio que alguma campanha usa não sai: a campanha aponta
 * para ele.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { criarDominio, lerDominio, pedirVerificacao, removerDominioNoResend, type DominioNoResend } from "./resend";

/** Por quantos dias um domínio não verificado fica reservado (decisão do dono). */
export const DIAS_PARA_VERIFICAR = 7;

/** Quantos domínios aguardando o DNS uma empresa pode ter ao mesmo tempo. */
export const MAXIMO_DE_PENDENTES = 3;

const DIA_MS = 24 * 60 * 60 * 1000;

/** Até quando o domínio que nasceu em `criadoEm` pode verificar. */
export function prazoDeVerificacao(criadoEm: string): Date {
  return new Date(Date.parse(criadoEm) + DIAS_PARA_VERIFICAR * DIA_MS);
}

/** O domínio não verificou e o prazo dele já passou. */
export function pendenteVencido(d: { status: string; created_at: string }, agora: Date = new Date()): boolean {
  if (d.status === "verified") return false;
  const prazo = prazoDeVerificacao(d.created_at).getTime();
  return Number.isFinite(prazo) && prazo <= agora.getTime();
}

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
  /** Até quando o DNS pode conferir; `null` no domínio já verificado. */
  expira_em: string | null;
}

type LinhaDoDominio = Omit<DominioDaEmpresa, "expira_em">;

function comPrazo(d: LinhaDoDominio): DominioDaEmpresa {
  return { ...d, expira_em: d.status === "verified" ? null : prazoDeVerificacao(d.created_at).toISOString() };
}

const COLUNAS = "id, dominio, status, registros, regiao, verificado_em, conferido_em, created_at";

export async function listarDominios(admin: SupabaseClient, organizationId: string): Promise<DominioDaEmpresa[]> {
  const { data, error } = await admin
    .from("email_dominios")
    .select(COLUNAS)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as LinhaDoDominio[]).map(comPrazo);
}

export type ResultadoDeConectar =
  | { ok: true; dominio: DominioDaEmpresa }
  | {
      ok: false;
      motivo:
        | "formato"
        | "de_outra_empresa"
        | "limite_de_pendentes"
        | "ja_existe_na_conta"
        | "limite_do_plano"
        | "recusado";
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
    .select(`${COLUNAS}, organization_id, resend_domain_id`)
    .eq("dominio", dominio)
    .maybeSingle();
  if (existente) {
    const linha = existente as LinhaDoDominio & { organization_id: string; resend_domain_id: string };
    if (linha.organization_id === entrada.organizationId) {
      const { organization_id: _o, resend_domain_id: _r, ...dominioDaEmpresa } = linha;
      return { ok: true, dominio: comPrazo(dominioDaEmpresa) };
    }
    // A reserva de outra empresa que não verificou no prazo não segura o nome:
    // ela sai agora, e o domínio segue para quem pediu.
    const solto = pendenteVencido(linha) ? await soltarDominio(admin, linha) : "mantido";
    if (solto !== "solto") {
      return { ok: false, motivo: "de_outra_empresa", mensagem: "Esse domínio já está ligado a outra empresa." };
    }
  }

  const corte = new Date(Date.now() - DIAS_PARA_VERIFICAR * DIA_MS).toISOString();
  const { count: pendentes, error: erroDaContagem } = await admin
    .from("email_dominios")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", entrada.organizationId)
    .neq("status", "verified")
    .gt("created_at", corte);
  if (erroDaContagem) {
    return { ok: false, motivo: "recusado", mensagem: erroDaContagem.message };
  }
  if ((pendentes ?? 0) >= MAXIMO_DE_PENDENTES) {
    return {
      ok: false,
      motivo: "limite_de_pendentes",
      mensagem:
        "Sua empresa já tem 3 domínios aguardando a verificação do DNS. Remova um deles ou espere verificar antes de adicionar outro.",
    };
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
  return { ok: true, dominio: comPrazo(data as LinhaDoDominio) };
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
  return comPrazo(data as LinhaDoDominio);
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

type DesfechoDeSoltar = "solto" | "em_uso" | "verificado" | "falhou" | "mantido";

/**
 * Tira o domínio NÃO verificado da conta Resend e da tabela.
 *
 * Primeiro da conta, depois da linha: se a linha saísse antes e a conta recusasse,
 * o domínio ficaria preso na conta sem ninguém que o conferisse, e o próximo
 * cadastro do mesmo nome cairia em "já existe na conta". A linha só sai se ainda
 * não verificou (`neq`), e domínio que alguma campanha aponta fica.
 */
async function soltarDominio(
  admin: SupabaseClient,
  linha: { id: string; organization_id: string; resend_domain_id: string; status: string },
): Promise<DesfechoDeSoltar> {
  if (linha.status === "verified") return "verificado";
  const { count, error } = await admin
    .from("campaigns")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", linha.organization_id)
    .eq("email_dominio_id", linha.id);
  if (error) return "falhou";
  if ((count ?? 0) > 0) return "em_uso";
  if (!(await removerDominioNoResend(linha.resend_domain_id))) return "falhou";
  const { data: apagadas, error: erroDoApagar } = await admin
    .from("email_dominios")
    .delete()
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id)
    .neq("status", "verified")
    .select("id");
  if (erroDoApagar) return "falhou";
  return (apagadas ?? []).length > 0 ? "solto" : "verificado";
}

export type ResultadoDeRemover =
  | { ok: true; dominio: string }
  | { ok: false; motivo: "nao_encontrado" | "verificado" | "em_uso" | "recusado"; mensagem: string };

/** A empresa remove um domínio dela que ainda não verificou (o botão Remover da tela). */
export async function removerDominio(
  admin: SupabaseClient,
  organizationId: string,
  id: string,
): Promise<ResultadoDeRemover> {
  const { data } = await admin
    .from("email_dominios")
    .select("id, organization_id, dominio, resend_domain_id, status")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (!data) return { ok: false, motivo: "nao_encontrado", mensagem: "Domínio não encontrado." };
  const linha = data as { id: string; organization_id: string; dominio: string; resend_domain_id: string; status: string };
  const desfecho = await soltarDominio(admin, linha);
  if (desfecho === "solto") return { ok: true, dominio: linha.dominio };
  if (desfecho === "verificado") {
    return { ok: false, motivo: "verificado", mensagem: "Domínio verificado não sai por aqui. Fale com o suporte." };
  }
  if (desfecho === "em_uso") {
    return { ok: false, motivo: "em_uso", mensagem: "Uma campanha usa este domínio. Apague a campanha antes de remover o domínio." };
  }
  return { ok: false, motivo: "recusado", mensagem: "Não deu para remover o domínio agora. Tente de novo em alguns minutos." };
}

export interface DominioExpirado {
  id: string;
  organizationId: string;
  dominio: string;
}

/**
 * A varredura do prazo: os domínios que não verificaram em `DIAS_PARA_VERIFICAR`
 * dias saem da conta e da tabela. Os que uma campanha usa ou que a conta recusou
 * tirar ficam para a próxima rodada.
 */
export async function expirarDominiosPendentes(
  admin: SupabaseClient,
  agora: Date = new Date(),
  limite = 50,
): Promise<{ examinados: number; expirados: DominioExpirado[]; mantidos: number }> {
  const corte = new Date(agora.getTime() - DIAS_PARA_VERIFICAR * DIA_MS).toISOString();
  const { data, error } = await admin
    .from("email_dominios")
    .select("id, organization_id, dominio, resend_domain_id, status, created_at")
    .neq("status", "verified")
    .lte("created_at", corte)
    .order("created_at", { ascending: true })
    .limit(limite);
  if (error) throw new Error(error.message);
  const linhas = (data ?? []) as Array<{
    id: string;
    organization_id: string;
    dominio: string;
    resend_domain_id: string;
    status: string;
    created_at: string;
  }>;
  const expirados: DominioExpirado[] = [];
  let mantidos = 0;
  for (const linha of linhas) {
    if (!pendenteVencido(linha, agora)) {
      mantidos += 1;
      continue;
    }
    if ((await soltarDominio(admin, linha)) === "solto") {
      expirados.push({ id: linha.id, organizationId: linha.organization_id, dominio: linha.dominio });
    } else {
      mantidos += 1;
    }
  }
  return { examinados: linhas.length, expirados, mantidos };
}
