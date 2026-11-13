/**
 * RETIRAR DO GOOGLE O QUE O CRM PUBLICOU (migration 9972).
 *
 * Dois caminhos deixavam a cópia de um compromisso na agenda do Google para
 * sempre, com título, horário e o e-mail do titular como convidado:
 *
 * - a ANONIMIZAÇÃO do contato: o gatilho apaga a projeção e a reivindicação, e
 *   a rodada do Google deixa de olhar o compromisso. Ninguém mais o alcançava;
 * - o DESCONECTAR da agenda: o token saía do banco e, com ele, a única forma de
 *   alcançar os eventos. No caso do ex-funcionário, a agenda pessoal dele ficava
 *   com nome e horário dos clientes da empresa.
 *
 * O banco grava a INTENÇÃO (`calendar_google_retiradas`, só identificadores) e
 * este módulo a executa. Gatilho nunca faz HTTP; quem chama o Google é a rodada
 * do cron (`agenda-google-push`) e, no desconectar, a própria rota, antes de
 * apagar o token.
 *
 * ─── O que ela NÃO faz ────────────────────────────────────────────────────
 *
 * - Não avisa os convidados (`sendUpdates=none`, decisão do dono do produto): o
 *   titular pediu para ser esquecido, e o aviso seria mais um contato.
 * - Não exige vínculo ativo de quem conectou a agenda. A regra "agenda de quem
 *   saiu não é lida" (`membros.ts`) protege a LEITURA da agenda pessoal; aqui o
 *   CRM só apaga o evento que ele mesmo cunhou (`deskcommapp` + id), o que é
 *   justamente o que a saída do funcionário pede.
 * - Não insiste para sempre. Recusa de acesso (token revogado, sem permissão)
 *   conclui como `sem_acesso`; falha passageira tenta de novo com folga
 *   crescente, até `MAX_TENTATIVAS`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { configuracaoDoGoogle } from "./config";
import { classificarErroDoGoogle, deveTentarDeNovo } from "./erros";
import { FOLGA_DE_RENOVACAO_MS, type LeituraDeToken } from "./oauth";
import { renovarToken } from "./token";
import { googleTransport, type GoogleFetch } from "./transport";

/** Quantas falhas passageiras antes de desistir de um evento. */
export const MAX_TENTATIVAS = 6;
/** Teto de eventos por rodada do cron: a cota do Google é da instalação inteira. */
export const TETO_POR_RODADA = 50;
/** Folga entre tentativas, em minutos, pela tentativa que falhou (1ª, 2ª, ...). */
const FOLGA_EM_MINUTOS = [1, 5, 15, 60, 240];

export type ResultadoDaRetirada = "retirado" | "ja_nao_existia" | "sem_acesso" | "desistiu";

export interface ResumoPorOrganizacao {
  retirados: number;
  ja_nao_existiam: number;
  sem_acesso: number;
  desistiu: number;
  adiados: number;
}

export interface ResumoDaRetirada {
  examinadas: number;
  porOrganizacao: Map<string, ResumoPorOrganizacao>;
}

export interface OpcoesDaRetirada {
  agora?: Date;
  /** Só as retiradas destas conexões, vencidas ou não (o desconectar). */
  conexoes?: readonly string[];
  /** Organização das conexões, obrigatória junto de `conexoes`. */
  organizacao?: string;
  /** Teto de tempo da rodada; o que sobrar fica para a próxima. */
  prazoMs?: number;
  teto?: number;
  transport?: GoogleFetch;
  /** Renovação do token (a de verdade fala com o Google). */
  renovar?: (refreshToken: string, agora: Date) => Promise<LeituraDeToken | null>;
}

interface LinhaDeRetirada {
  id: string;
  organization_id: string;
  connection_id: string;
  external_calendar_id: string;
  external_event_id: string;
  tentativas: number;
}

interface LinhaDeConexao {
  oauth_access_token_encrypted: string | null;
  oauth_refresh_token_encrypted: string | null;
  token_expires_at: string | null;
}

type Acesso = { ok: true; token: string } | { ok: false; passageiro: boolean };

async function renovarDeVerdade(refreshToken: string, agora: Date): Promise<LeituraDeToken | null> {
  const app = await configuracaoDoGoogle();
  if (!app) return null;
  return renovarToken(app, refreshToken, { agora });
}

/**
 * O token para retirar. O cron de renovação não renova a agenda desconectada
 * nem a de quem saiu, então aqui o token vencido é renovado na hora, só em
 * memória: a conexão está de saída, e nada grava o par novo.
 */
async function acessoDaConexao(
  db: SupabaseClient,
  org: string,
  conexao: string,
  agora: Date,
  renovar: NonNullable<OpcoesDaRetirada["renovar"]>,
): Promise<Acesso> {
  const { data, error } = await db
    .from("calendar_connections")
    .select("oauth_access_token_encrypted,oauth_refresh_token_encrypted,token_expires_at")
    .eq("organization_id", org)
    .eq("id", conexao)
    .maybeSingle();
  if (error) return { ok: false, passageiro: true };
  const linha = data as LinhaDeConexao | null;
  if (!linha) return { ok: false, passageiro: false };

  const valeAinda =
    linha.token_expires_at === null ||
    Date.parse(linha.token_expires_at) > agora.getTime() + FOLGA_DE_RENOVACAO_MS;
  if (linha.oauth_access_token_encrypted && valeAinda) {
    const token = await decryptWebhookSecret(db, linha.oauth_access_token_encrypted);
    // Decifra que falha é a chave da instalação, não a autorização: passageiro.
    return token ? { ok: true, token } : { ok: false, passageiro: true };
  }
  if (!linha.oauth_refresh_token_encrypted) return { ok: false, passageiro: false };
  const refresh = await decryptWebhookSecret(db, linha.oauth_refresh_token_encrypted);
  if (!refresh) return { ok: false, passageiro: true };
  const leitura = await renovar(refresh, agora);
  // Sem app OAuth configurado não há como renovar: nenhum retry resolve.
  if (!leitura) return { ok: false, passageiro: false };
  if (leitura.ok) return { ok: true, token: leitura.token.access_token };
  const desfecho = classificarErroDoGoogle(
    { error: leitura.detalhe, status: leitura.status },
    "token",
  ).desfecho;
  return { ok: false, passageiro: deveTentarDeNovo(desfecho) };
}

function resumoDe(resumo: ResumoDaRetirada, org: string): ResumoPorOrganizacao {
  let r = resumo.porOrganizacao.get(org);
  if (!r) {
    r = { retirados: 0, ja_nao_existiam: 0, sem_acesso: 0, desistiu: 0, adiados: 0 };
    resumo.porOrganizacao.set(org, r);
  }
  return r;
}

async function concluir(
  db: SupabaseClient,
  linha: LinhaDeRetirada,
  resultado: ResultadoDaRetirada,
  agora: Date,
): Promise<void> {
  await db
    .from("calendar_google_retiradas")
    .update({ resultado, concluida_em: agora.toISOString() })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id)
    .is("concluida_em", null);
}

/** Falha passageira: adia, ou desiste depois de `MAX_TENTATIVAS`. */
async function adiar(
  db: SupabaseClient,
  linha: LinhaDeRetirada,
  agora: Date,
  r: ResumoPorOrganizacao,
): Promise<void> {
  const tentativas = linha.tentativas + 1;
  if (tentativas >= MAX_TENTATIVAS) {
    await db
      .from("calendar_google_retiradas")
      .update({ tentativas, resultado: "desistiu", concluida_em: agora.toISOString() })
      .eq("organization_id", linha.organization_id)
      .eq("id", linha.id)
      .is("concluida_em", null);
    r.desistiu += 1;
    return;
  }
  const minutos = FOLGA_EM_MINUTOS[Math.min(tentativas, FOLGA_EM_MINUTOS.length) - 1] ?? 240;
  await db
    .from("calendar_google_retiradas")
    .update({ tentativas, proxima_em: new Date(agora.getTime() + minutos * 60_000).toISOString() })
    .eq("organization_id", linha.organization_id)
    .eq("id", linha.id)
    .is("concluida_em", null);
  r.adiados += 1;
}

/**
 * Executa as retiradas pendentes. Sem `conexoes`, é a rodada do cron: as
 * vencidas de todas as organizações, até `teto`. Com `conexoes`, é o
 * desconectar: todas as pendentes daquelas conexões, vencidas ou não.
 */
export async function retirarEventosDoGoogle(
  db: SupabaseClient,
  opcoes: OpcoesDaRetirada = {},
): Promise<ResumoDaRetirada> {
  const agora = opcoes.agora ?? new Date();
  const resumo: ResumoDaRetirada = { examinadas: 0, porOrganizacao: new Map() };
  const renovar = opcoes.renovar ?? renovarDeVerdade;
  const limite = opcoes.prazoMs === undefined ? null : Date.now() + opcoes.prazoMs;

  let consulta = db
    .from("calendar_google_retiradas")
    .select("id,organization_id,connection_id,external_calendar_id,external_event_id,tentativas")
    .is("concluida_em", null);
  if (opcoes.conexoes) {
    if (!opcoes.organizacao || opcoes.conexoes.length === 0) return resumo;
    consulta = consulta
      .eq("organization_id", opcoes.organizacao)
      .in("connection_id", [...opcoes.conexoes]);
  } else {
    consulta = consulta.lte("proxima_em", agora.toISOString());
  }
  const { data, error } = await consulta
    .order("proxima_em", { ascending: true })
    .limit(opcoes.teto ?? TETO_POR_RODADA);
  if (error || !data) return resumo;
  const linhas = data as LinhaDeRetirada[];

  const porConexao = new Map<string, LinhaDeRetirada[]>();
  for (const linha of linhas) {
    const chave = `${linha.organization_id}:${linha.connection_id}`;
    porConexao.set(chave, [...(porConexao.get(chave) ?? []), linha]);
  }

  for (const grupo of porConexao.values()) {
    const primeira = grupo[0]!;
    if (limite !== null && Date.now() > limite) break;
    const acesso = await acessoDaConexao(
      db,
      primeira.organization_id,
      primeira.connection_id,
      agora,
      renovar,
    );
    for (const linha of grupo) {
      if (limite !== null && Date.now() > limite) break;
      resumo.examinadas += 1;
      const r = resumoDe(resumo, linha.organization_id);
      if (!acesso.ok) {
        if (acesso.passageiro) await adiar(db, linha, agora, r);
        else {
          await concluir(db, linha, "sem_acesso", agora);
          r.sem_acesso += 1;
        }
        continue;
      }
      try {
        const api = googleTransport(acesso.token, opcoes.transport);
        const estava = await api.retirar(linha.external_calendar_id, linha.external_event_id);
        await concluir(db, linha, estava ? "retirado" : "ja_nao_existia", agora);
        if (estava) r.retirados += 1;
        else r.ja_nao_existiam += 1;
      } catch (e) {
        const desfecho = classificarErroDoGoogle(e, "apagar").desfecho;
        if (desfecho === "ja_esta_feito" || desfecho === "calendario_sumiu") {
          await concluir(db, linha, "ja_nao_existia", agora);
          r.ja_nao_existiam += 1;
        } else if (deveTentarDeNovo(desfecho)) {
          await adiar(db, linha, agora, r);
        } else {
          await concluir(db, linha, "sem_acesso", agora);
          r.sem_acesso += 1;
        }
      }
    }
  }
  return resumo;
}

/** Quantas retiradas ainda faltam em cada conexão pedida. */
export async function retiradasPendentes(
  db: SupabaseClient,
  org: string,
  conexoes: readonly string[],
): Promise<Map<string, number> | null> {
  const pendentes = new Map<string, number>(conexoes.map((c) => [c, 0]));
  if (conexoes.length === 0) return pendentes;
  const { data, error } = await db
    .from("calendar_google_retiradas")
    .select("connection_id")
    .eq("organization_id", org)
    .in("connection_id", [...conexoes])
    .is("concluida_em", null);
  if (error || !data) return null;
  for (const linha of data as Array<{ connection_id: string }>) {
    pendentes.set(linha.connection_id, (pendentes.get(linha.connection_id) ?? 0) + 1);
  }
  return pendentes;
}

/** Os campos que apagam o acesso à conta do Google. */
export const SEM_TOKEN = {
  oauth_access_token_encrypted: null,
  oauth_refresh_token_encrypted: null,
  token_expires_at: null,
} as const;

/**
 * A agenda desconectada que ficou com o token só para terminar as retiradas
 * perde o token quando não falta nenhuma. Devolve as conexões que o perderam.
 */
export async function soltarTokensSemRetiradaPendente(
  db: SupabaseClient,
  teto = TETO_POR_RODADA,
): Promise<Array<{ id: string; organization_id: string }>> {
  const { data, error } = await db
    .from("calendar_connections")
    .select("id,organization_id")
    .eq("status", "disconnected")
    .or("oauth_access_token_encrypted.not.is.null,oauth_refresh_token_encrypted.not.is.null")
    .limit(teto);
  if (error || !data) return [];
  const soltas: Array<{ id: string; organization_id: string }> = [];
  for (const conexao of data as Array<{ id: string; organization_id: string }>) {
    const pendentes = await retiradasPendentes(db, conexao.organization_id, [conexao.id]);
    if (!pendentes || (pendentes.get(conexao.id) ?? 0) > 0) continue;
    const { error: erro } = await db
      .from("calendar_connections")
      .update(SEM_TOKEN)
      .eq("organization_id", conexao.organization_id)
      .eq("id", conexao.id)
      .eq("status", "disconnected");
    if (!erro) soltas.push(conexao);
  }
  return soltas;
}
