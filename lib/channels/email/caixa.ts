/**
 * NAUTILUS: A CAIXA DE E-MAIL CONECTADA — configuração, conexão e credencial.
 *
 * A empresa liga a PRÓPRIA caixa: IMAP para ler o que chega e SMTP para
 * responder, com a senha de app do provedor. O endereço da caixa mora em
 * `channel_sessions.email_address` (é o `sessionRef` do canal), a senha em
 * `email_password_encrypted` (cifrada por `fn_encrypt_oauth`), e os servidores
 * e o ponteiro de leitura em `metadata.email`.
 */
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { motivoDaRecusaDeDestino } from "@/lib/automation/destinos-internos-autorizados";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { CHANNEL_PROVIDER_EMAIL } from "../capabilities";

export interface ServidoresDaCaixa {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

/** Os provedores mais comuns, para a tela preencher sozinha. */
export const MODELOS_DE_CAIXA: Record<string, ServidoresDaCaixa & { rotulo: string }> = {
  gmail: { rotulo: "Gmail ou Google Workspace", imapHost: "imap.gmail.com", imapPort: 993, smtpHost: "smtp.gmail.com", smtpPort: 465 },
  outlook: { rotulo: "Outlook ou Microsoft 365", imapHost: "outlook.office365.com", imapPort: 993, smtpHost: "smtp.office365.com", smtpPort: 587 },
  zoho: { rotulo: "Zoho Mail", imapHost: "imap.zoho.com", imapPort: 993, smtpHost: "smtp.zoho.com", smtpPort: 465 },
  hostinger: { rotulo: "Hostinger", imapHost: "imap.hostinger.com", imapPort: 993, smtpHost: "smtp.hostinger.com", smtpPort: 465 },
};

const host = z
  .string()
  .trim()
  .min(3)
  .max(200)
  .regex(/^[a-z0-9.-]+$/i, "servidor inválido");

/**
 * As portas que um servidor de e-mail usa de verdade. Fora delas, o pedido não é
 * "minha caixa", é o servidor abrindo conexão com qualquer porta que alguém
 * escolheu. IMAP: 143 (STARTTLS) e 993 (TLS). SMTP: 25, 465 (TLS), 587
 * (STARTTLS) e 2525 (a alternativa que os provedores de envio oferecem).
 */
export const PORTAS_IMAP = [143, 993] as const;
export const PORTAS_SMTP = [25, 465, 587, 2525] as const;

const portaDe = (lista: readonly number[], rotulo: string) =>
  z
    .number()
    .int()
    .refine((p) => lista.includes(p), `porta ${rotulo} fora das usuais (${lista.join(", ")})`);

export const conexaoSchema = z.object({
  endereco: z.string().trim().toLowerCase().email().max(200),
  nome: z.string().trim().min(1).max(80),
  usuario: z.string().trim().max(200).optional(),
  senha: z.string().min(4).max(200),
  imapHost: host,
  imapPort: portaDe(PORTAS_IMAP, "IMAP"),
  smtpHost: host,
  smtpPort: portaDe(PORTAS_SMTP, "SMTP"),
});
export type DadosDeConexao = z.infer<typeof conexaoSchema>;

export interface ConfigDaCaixa extends ServidoresDaCaixa {
  nome: string;
  usuario: string;
  /** Último UID lido na INBOX. Ausente = ainda não leu: começa do que chegar depois. */
  ultimaUid?: number;
  uidValidity?: string;
  ultimaLeitura?: string;
  erro?: string | null;
  /**
   * O e-mail que falhou ao entrar e ainda vai ser tentado: o ponteiro espera nele
   * até `tentativas` chegar ao teto da leitura, e então passa dele.
   */
  falhaPendente?: { uid: number; tentativas: number; erro: string } | null;
  /** O último e-mail pulado depois de falhar todas as tentativas. */
  ultimaPulada?: { uid: number; erro: string; em: string } | null;
}

const configSchema = z.object({
  nome: z.string(),
  usuario: z.string(),
  imapHost: z.string(),
  imapPort: z.number(),
  smtpHost: z.string(),
  smtpPort: z.number(),
  ultimaUid: z.number().optional(),
  uidValidity: z.string().optional(),
  ultimaLeitura: z.string().optional(),
  erro: z.string().nullable().optional(),
  falhaPendente: z.object({ uid: z.number(), tentativas: z.number(), erro: z.string() }).nullable().optional(),
  ultimaPulada: z.object({ uid: z.number(), erro: z.string(), em: z.string() }).nullable().optional(),
});

export function lerConfigDaCaixa(metadata: unknown): ConfigDaCaixa | null {
  const r = configSchema.safeParse((metadata as { email?: unknown } | null)?.email);
  return r.success ? r.data : null;
}

/**
 * Por que os servidores desta caixa não podem ser destino, ou `null` quando
 * podem. Quem os escolhe é uma EMPRESA e quem abre a conexão é o servidor: os
 * dois hosts passam pela régua de destino de organização (nada de loopback,
 * metadado de nuvem, rede privada ou serviço do compose, pelo IP resolvido), e
 * as portas ficam nas usuais. Roda ao salvar e ANTES de toda conexão (leitura e
 * envio), porque a configuração mora no banco e um nome pode passar a resolver
 * para dentro depois de salvo.
 *
 * O endereço é montado como URL só para a régua ler o host; o esquema https é
 * o que a régua aceita em produção, e a porta não entra no julgamento dela.
 */
export async function motivoDaRecusaDosServidores(c: ServidoresDaCaixa): Promise<string | null> {
  if (!(PORTAS_IMAP as readonly number[]).includes(c.imapPort)) return "porta_imap_fora_das_usuais";
  if (!(PORTAS_SMTP as readonly number[]).includes(c.smtpPort)) return "porta_smtp_fora_das_usuais";
  for (const h of [c.imapHost, c.smtpHost]) {
    if (!/^[a-z0-9.-]+$/i.test(h)) return "servidor_invalido";
    const recusa = await motivoDaRecusaDeDestino(`https://${h}/`, "organizacao");
    if (recusa) return recusa;
  }
  return null;
}

/** A frase para quem configura a caixa, a partir do código da recusa. */
export function fraseDaRecusaDosServidores(codigo: string): string {
  if (codigo === "porta_imap_fora_das_usuais") return "A porta do IMAP precisa ser 993 ou 143.";
  if (codigo === "porta_smtp_fora_das_usuais") return "A porta do SMTP precisa ser 465, 587, 25 ou 2525.";
  if (codigo === "unsafe_url:dns_failed" || codigo === "unsafe_url:dns_empty") {
    return "O nome do servidor não foi encontrado. Confira o endereço do IMAP e do SMTP.";
  }
  return "O servidor de e-mail informado não pode ser usado: ele aponta para a rede interna deste servidor. Use o endereço público do seu provedor de e-mail.";
}

/** IMAP na 993 é TLS direto; SMTP na 465 também, na 587 sobe com STARTTLS. */
export function clienteImap(c: ServidoresDaCaixa & { usuario: string }, senha: string): ImapFlow {
  return new ImapFlow({
    host: c.imapHost,
    port: c.imapPort,
    secure: c.imapPort === 993,
    auth: { user: c.usuario, pass: senha },
    logger: false,
    socketTimeout: 30_000,
    greetingTimeout: 15_000,
  });
}

export function transporteSmtp(c: ServidoresDaCaixa & { usuario: string }, senha: string) {
  return nodemailer.createTransport({
    host: c.smtpHost,
    port: c.smtpPort,
    secure: c.smtpPort === 465,
    requireTLS: c.smtpPort === 587,
    auth: { user: c.usuario, pass: senha },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

export type ResultadoDoTeste =
  | { ok: true; uidNext: number; uidValidity: string }
  | { ok: false; etapa: "servidor" | "imap" | "smtp"; erro: string };

/**
 * Testa as DUAS pontas antes de gravar: entrar na caixa por IMAP e autenticar
 * no SMTP. Devolve o UID que a próxima mensagem vai ter, para a leitura começar
 * dali e não importar a caixa inteira.
 */
export async function testarCaixa(d: DadosDeConexao): Promise<ResultadoDoTeste> {
  const c = { ...d, usuario: d.usuario || d.endereco };
  const recusa = await motivoDaRecusaDosServidores(c);
  if (recusa) return { ok: false, etapa: "servidor", erro: fraseDaRecusaDosServidores(recusa) };
  const imap = clienteImap(c, d.senha);
  let uidNext = 0;
  let uidValidity = "";
  try {
    await imap.connect();
    const caixa = await imap.mailboxOpen("INBOX", { readOnly: true });
    uidNext = Number(caixa.uidNext);
    uidValidity = String(caixa.uidValidity);
    await imap.logout();
  } catch (err) {
    imap.close();
    return { ok: false, etapa: "imap", erro: mensagemDoErro(err) };
  }
  try {
    await transporteSmtp(c, d.senha).verify();
  } catch (err) {
    return { ok: false, etapa: "smtp", erro: mensagemDoErro(err) };
  }
  return { ok: true, uidNext, uidValidity };
}

export function mensagemDoErro(err: unknown): string {
  const e = err as { responseText?: string; response?: string; message?: string } | null;
  return String(e?.responseText ?? e?.response ?? e?.message ?? err).slice(0, 200);
}

export interface CaixaConectada {
  id: string;
  organizationId: string;
  endereco: string;
  config: ConfigDaCaixa;
  senha: string;
  /**
   * A senha CIFRADA como a leitura a encontrou. A gravação do ponteiro só vale
   * enquanto ela for a mesma: a reconexão da caixa sempre grava uma nova.
   */
  senhaCifrada: string;
  metadata: Record<string, unknown>;
}

/** A caixa da organização pelo endereço, com a senha já decifrada. */
export async function caixaPeloEndereco(
  admin: SupabaseClient,
  organizationId: string,
  endereco: string,
): Promise<CaixaConectada | null> {
  const { data } = await admin
    .from("channel_sessions")
    .select("id, organization_id, email_address, email_password_encrypted, metadata")
    .eq("organization_id", organizationId)
    .eq("provider", CHANNEL_PROVIDER_EMAIL)
    .eq("email_address", endereco)
    .is("archived_at", null)
    .maybeSingle();
  return montarCaixa(admin, data);
}

export async function montarCaixa(admin: SupabaseClient, linha: unknown): Promise<CaixaConectada | null> {
  const s = linha as {
    id: string;
    organization_id: string;
    email_address: string | null;
    email_password_encrypted: string | null;
    metadata: Record<string, unknown> | null;
  } | null;
  if (!s?.email_address || !s.email_password_encrypted) return null;
  const config = lerConfigDaCaixa(s.metadata);
  if (!config) return null;
  const senha = await decryptWebhookSecret(admin, s.email_password_encrypted);
  if (!senha) return null;
  return {
    id: s.id,
    organizationId: s.organization_id,
    endereco: s.email_address,
    config,
    senha,
    senhaCifrada: s.email_password_encrypted,
    metadata: s.metadata ?? {},
  };
}
