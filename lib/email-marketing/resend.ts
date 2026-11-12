/**
 * NAUTILUS: A CONTA RESEND DA PLATAFORMA — domínios das empresas, envio em lote e webhook.
 *
 * Uma chave só (`RESEND_API_KEY` da instalação, `lib/instalacao/config.ts`),
 * com acesso total: ela cria o domínio de cada empresa, confere a verificação,
 * manda os lotes das campanhas e cadastra o webhook dos eventos. O segredo do
 * webhook fica em `RESEND_WEBHOOK_SECRET`, cifrado, gravado quando o webhook é
 * cadastrado pela tela.
 *
 * Os envios de sistema (convite, LGPD) seguem em `lib/email/resend.ts`, com o
 * remetente da instalação. Aqui o remetente é sempre do domínio da empresa.
 *
 * Sem memo de cliente, pelo mesmo motivo de `lib/email/resend.ts`: a chave vem
 * do banco e pode mudar pela tela sem reiniciar o processo.
 */
import { Resend } from "resend";

import { valorDaInstalacao } from "@/lib/instalacao/config";
import { logger } from "@/lib/logger";

export const CHAVE_DO_SEGREDO_DO_WEBHOOK = "RESEND_WEBHOOK_SECRET";

/** Os eventos que a campanha usa. */
export const EVENTOS_DO_WEBHOOK = [
  "email.delivered",
  "email.bounced",
  "email.complained",
  "email.opened",
  "email.clicked",
  "email.failed",
  "email.suppressed",
] as const;

/** O máximo de e-mails num lote do Resend. */
export const TAMANHO_DO_LOTE = 100;

export class ResendNaoConfigurado extends Error {
  constructor() {
    super("A chave do Resend da plataforma não está configurada.");
  }
}

export async function clienteDaPlataforma(): Promise<Resend> {
  const { valor } = await valorDaInstalacao("RESEND_API_KEY");
  if (!valor) throw new ResendNaoConfigurado();
  return new Resend(valor);
}

export interface RegistroDns {
  tipo: string;
  nome: string;
  valor: string;
  prioridade?: number;
  ttl?: string;
  status: string;
  registro: string;
}

export interface DominioNoResend {
  id: string;
  nome: string;
  status: string;
  regiao: string | null;
  registros: RegistroDns[];
}

function paraRegistros(records: unknown): RegistroDns[] {
  if (!Array.isArray(records)) return [];
  return records.map((r) => {
    const x = r as Record<string, unknown>;
    return {
      registro: String(x.record ?? ""),
      tipo: String(x.type ?? ""),
      nome: String(x.name ?? ""),
      valor: String(x.value ?? ""),
      ...(typeof x.priority === "number" ? { prioridade: x.priority } : {}),
      ...(x.ttl ? { ttl: String(x.ttl) } : {}),
      status: String(x.status ?? ""),
    };
  });
}

function paraDominio(d: Record<string, unknown>): DominioNoResend {
  return {
    id: String(d.id),
    nome: String(d.name),
    status: String(d.status ?? "not_started"),
    regiao: d.region ? String(d.region) : null,
    registros: paraRegistros(d.records),
  };
}

export type ResultadoDoDominio =
  | { ok: true; dominio: DominioNoResend; jaExistia: boolean }
  | { ok: false; motivo: "ja_existe_na_conta" | "limite_do_plano" | "recusado"; mensagem: string };

/**
 * Cria o domínio na conta. Quando ele já existe na conta, devolve o existente
 * com `jaExistia` — quem chama decide se pode ligar (só o administrador da
 * plataforma, `lib/email-marketing/dominios.ts`).
 */
export async function criarDominio(nome: string): Promise<ResultadoDoDominio> {
  const resend = await clienteDaPlataforma();
  const { data, error } = await resend.domains.create({
    name: nome,
    region: "sa-east-1",
    openTracking: true,
    clickTracking: true,
  });
  if (data) {
    const completo = await resend.domains.get(data.id);
    return {
      ok: true,
      dominio: paraDominio((completo.data ?? data) as unknown as Record<string, unknown>),
      jaExistia: false,
    };
  }
  const mensagem = error?.message ?? "o Resend recusou o domínio";
  if (/plan|upgrade/i.test(mensagem)) return { ok: false, motivo: "limite_do_plano", mensagem };
  if (/already|exist|registered/i.test(mensagem)) {
    const lista = await resend.domains.list();
    const achado = (lista.data?.data ?? []).find((d) => d.name === nome);
    if (achado) {
      const completo = await resend.domains.get(achado.id);
      return {
        ok: true,
        dominio: paraDominio((completo.data ?? achado) as unknown as Record<string, unknown>),
        jaExistia: true,
      };
    }
    return { ok: false, motivo: "ja_existe_na_conta", mensagem };
  }
  return { ok: false, motivo: "recusado", mensagem };
}

/** Procura na conta um domínio pelo nome (para ligar um que já existe). */
export async function acharDominioPeloNome(nome: string): Promise<DominioNoResend | null> {
  const resend = await clienteDaPlataforma();
  const lista = await resend.domains.list();
  const achado = (lista.data?.data ?? []).find((d) => d.name === nome);
  if (!achado) return null;
  const completo = await resend.domains.get(achado.id);
  return paraDominio((completo.data ?? achado) as unknown as Record<string, unknown>);
}

export async function lerDominio(id: string): Promise<DominioNoResend | null> {
  const resend = await clienteDaPlataforma();
  const { data } = await resend.domains.get(id);
  return data ? paraDominio(data as unknown as Record<string, unknown>) : null;
}

/**
 * Tira o domínio da conta. "Não existe mais lá" conta como removido: o que se
 * quer é que ele deixe de ocupar a conta, e quem já o tirou chegou no mesmo
 * lugar.
 */
export async function removerDominioNoResend(id: string): Promise<boolean> {
  const resend = await clienteDaPlataforma();
  const { error } = await resend.domains.remove(id);
  if (!error) return true;
  if (/not.?found|não encontrad/i.test(error.message ?? "")) return true;
  logger.warn("[email-marketing] remoção do domínio recusada", { error: error.message });
  return false;
}

/** Pede ao Resend para conferir o DNS agora (a verificação roda em segundo plano lá). */
export async function pedirVerificacao(id: string): Promise<boolean> {
  const resend = await clienteDaPlataforma();
  const { error } = await resend.domains.verify(id);
  if (error) logger.warn("[email-marketing] verificação recusada", { error: error.message });
  return !error;
}

export interface EmailDoLote {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  headers: Record<string, string>;
  tags: { name: string; value: string }[];
}

export type ResultadoDoLote =
  | { ok: true; ids: Array<string | null>; erros: Array<{ indice: number; mensagem: string }> }
  | { ok: false; mensagem: string; limite: boolean };

/**
 * Manda um lote (até 100). `chave` é a chave de idempotência do Resend: a mesma
 * chave nas próximas 24 h devolve o mesmo resultado em vez de mandar de novo.
 * Validação permissiva: um endereço recusado não derruba o resto do lote.
 */
export async function enviarLote(emails: EmailDoLote[], chave: string): Promise<ResultadoDoLote> {
  if (emails.length === 0) return { ok: true, ids: [], erros: [] };
  if (emails.length > TAMANHO_DO_LOTE) throw new Error(`lote acima de ${TAMANHO_DO_LOTE}`);
  const resend = await clienteDaPlataforma();
  const resposta = await resend.batch.send(emails, { idempotencyKey: chave, batchValidation: "permissive" });
  if (resposta.error) {
    const mensagem = resposta.error.message ?? "o Resend recusou o lote";
    return { ok: false, mensagem, limite: /rate|limit|too many/i.test(mensagem) || resposta.error.name === "rate_limit_exceeded" };
  }
  const dados = resposta.data as unknown as {
    data?: Array<{ id?: string }>;
    errors?: Array<{ index: number; message: string }>;
  };
  const ids: Array<string | null> = emails.map(() => null);
  const erros = (dados.errors ?? []).map((e) => ({ indice: e.index, mensagem: e.message }));
  const recusados = new Set(erros.map((e) => e.indice));
  // Em modo permissivo, `data` traz só os aceitos, na ordem; os recusados não ocupam posição.
  let k = 0;
  for (let i = 0; i < emails.length; i++) {
    if (recusados.has(i)) continue;
    ids[i] = dados.data?.[k]?.id ?? null;
    k++;
  }
  return { ok: true, ids, erros };
}

/** Cadastra o webhook dos eventos e devolve o segredo de assinatura. */
export async function cadastrarWebhook(endpoint: string): Promise<{ id: string; segredo: string }> {
  const resend = await clienteDaPlataforma();
  const existentes = await resend.webhooks.list();
  for (const w of existentes.data?.data ?? []) {
    if (w.endpoint === endpoint) await resend.webhooks.remove(w.id);
  }
  const { data, error } = await resend.webhooks.create({ endpoint, events: [...EVENTOS_DO_WEBHOOK] });
  if (!data) throw new Error(error?.message ?? "o Resend recusou o webhook");
  return { id: data.id, segredo: data.signing_secret };
}

/** Confere a assinatura do webhook (Svix) e devolve o evento; lança se não conferir. */
export async function lerEventoAssinado(corpo: string, headers: Headers): Promise<unknown> {
  const { valor: segredo } = await valorDaInstalacao(CHAVE_DO_SEGREDO_DO_WEBHOOK);
  if (!segredo) throw new Error("webhook do Resend sem segredo configurado");
  const { valor: chave } = await valorDaInstalacao("RESEND_API_KEY");
  const resend = new Resend(chave ?? "re_sem_chave");
  // O Resend assina pelo Svix: os cabeçalhos chegam como `svix-*` (ou `webhook-*`).
  const ler = (nome: string) => headers.get(`svix-${nome}`) ?? headers.get(`webhook-${nome}`) ?? "";
  return resend.webhooks.verify({
    payload: corpo,
    headers: { id: ler("id"), timestamp: ler("timestamp"), signature: ler("signature") },
    webhookSecret: segredo,
  });
}
