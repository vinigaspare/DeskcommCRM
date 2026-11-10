/**
 * NAUTILUS: A RODADA DO E-MAIL — lê todas as caixas conectadas, uma vez por minuto.
 *
 * Empresa parada (suspensa, redigida, arquivada) não é lida: o que chegar fica
 * na caixa dela e entra quando ela voltar, porque o ponteiro não anda.
 *
 * As caixas são de empresas diferentes e são lidas uma depois da outra, então
 * uma caixa lenta não pode segurar as outras. Duas réguas cuidam disso:
 * - cada caixa tem prazo (`PRAZO_POR_CAIXA_MS`, em `entrada.ts`): passado ele, a
 *   conexão é fechada, o que já entrou fica, e o resto entra na próxima rodada;
 * - a rodada inteira tem prazo (`PRAZO_DA_RODADA_MS`), abaixo do minuto do
 *   agendador: a caixa que não couber fica para a próxima rodada, e a ordem é
 *   pela leitura mais antiga primeiro, então quem ficou de fora é a primeira da
 *   vez seguinte.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { idsDeOrgsParadas } from "@/lib/organizacao/operante";

import { CHANNEL_PROVIDER_EMAIL } from "../capabilities";
import { montarCaixa } from "./caixa";
import { lerCaixa, PRAZO_POR_CAIXA_MS, type ResultadoDaLeitura } from "./entrada";

/** Prazo da rodada inteira: o agendador chama a cada minuto e desiste aos 55 s. */
export const PRAZO_DA_RODADA_MS = 45_000;
/** Abaixo disto não vale abrir mais uma caixa nesta rodada. */
const SOBRA_MINIMA_MS = 3_000;
/**
 * Folga sobre o prazo da caixa antes de a rodada seguir sem ela. O prazo da
 * caixa fecha a conexão; esta folga cobre o caso de o fechamento não soltar o
 * comando em andamento, para que nem isso segure as outras empresas.
 */
const FOLGA_MS = 2_000;

export interface ResultadoDaRodadaDeEmail {
  caixas: number;
  lidos: number;
  pulados: number;
  falhas: number;
  /** Caixas que ficaram para a próxima rodada porque o prazo da rodada acabou. */
  adiadas: number;
}

export interface OpcoesDaRodada {
  prazoDaRodadaMs?: number;
  prazoPorCaixaMs?: number;
  agora?: () => number;
}

const PASSOU_DO_PRAZO = Symbol("passou_do_prazo");

export async function rodarLeituraDeEmail(
  admin: SupabaseClient,
  opcoes: OpcoesDaRodada = {},
): Promise<ResultadoDaRodadaDeEmail> {
  const agora = opcoes.agora ?? Date.now;
  const inicio = agora();
  const prazoDaRodada = opcoes.prazoDaRodadaMs ?? PRAZO_DA_RODADA_MS;
  const prazoPorCaixa = opcoes.prazoPorCaixaMs ?? PRAZO_POR_CAIXA_MS;
  const r: ResultadoDaRodadaDeEmail = { caixas: 0, lidos: 0, pulados: 0, falhas: 0, adiadas: 0 };
  const { data } = await admin
    .from("channel_sessions")
    .select("id, organization_id, email_address, email_password_encrypted, metadata")
    .eq("provider", CHANNEL_PROVIDER_EMAIL)
    .is("archived_at", null)
    // A leitura grava a linha da caixa, então `updated_at` mais antigo é quem
    // está há mais tempo sem ser lido: quem ficou de fora agora vem primeiro.
    .order("updated_at", { ascending: true })
    .limit(200);
  const linhas = (data ?? []) as Array<{ id?: string; organization_id: string }>;
  if (linhas.length === 0) return r;
  const paradas = new Set(await idsDeOrgsParadas(admin));
  for (const [i, linha] of linhas.entries()) {
    if (paradas.has(linha.organization_id)) continue;
    const sobra = prazoDaRodada - (agora() - inicio);
    if (sobra < SOBRA_MINIMA_MS) {
      r.adiadas = linhas.slice(i).filter((l) => !paradas.has(l.organization_id)).length;
      logger.warn("[email] prazo da rodada acabou; as caixas restantes ficam para a próxima", {
        adiadas: r.adiadas,
      });
      break;
    }
    const caixa = await montarCaixa(admin, linha);
    if (!caixa) {
      r.falhas++;
      continue;
    }
    r.caixas++;
    const prazo = Math.min(prazoPorCaixa, sobra);
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const lido = await Promise.race<ResultadoDaLeitura | typeof PASSOU_DO_PRAZO>([
      lerCaixa(admin, caixa, { prazoMs: prazo }),
      new Promise<typeof PASSOU_DO_PRAZO>((resolve) => {
        relogio = setTimeout(() => resolve(PASSOU_DO_PRAZO), prazo + FOLGA_MS);
      }),
    ]).finally(() => clearTimeout(relogio));
    if (lido === PASSOU_DO_PRAZO) {
      logger.warn("[email] a caixa não soltou no prazo; a rodada segue sem ela", {
        organization_id: caixa.organizationId,
        channel_session_id: caixa.id,
      });
      r.falhas++;
      continue;
    }
    r.lidos += lido.lidos;
    r.pulados += lido.pulados;
    if (lido.erro) r.falhas++;
  }
  return r;
}
