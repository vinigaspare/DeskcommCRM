/**
 * NAUTILUS: A RODADA DO E-MAIL — lê todas as caixas conectadas, uma vez por minuto.
 *
 * Empresa parada (suspensa, redigida, arquivada) não é lida: o que chegar fica
 * na caixa dela e entra quando ela voltar, porque o ponteiro não anda.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { idsDeOrgsParadas } from "@/lib/organizacao/operante";

import { CHANNEL_PROVIDER_EMAIL } from "../capabilities";
import { montarCaixa } from "./caixa";
import { lerCaixa } from "./entrada";

export interface ResultadoDaRodadaDeEmail {
  caixas: number;
  lidos: number;
  pulados: number;
  falhas: number;
}

export async function rodarLeituraDeEmail(admin: SupabaseClient): Promise<ResultadoDaRodadaDeEmail> {
  const r: ResultadoDaRodadaDeEmail = { caixas: 0, lidos: 0, pulados: 0, falhas: 0 };
  const { data } = await admin
    .from("channel_sessions")
    .select("id, organization_id, email_address, email_password_encrypted, metadata")
    .eq("provider", CHANNEL_PROVIDER_EMAIL)
    .is("archived_at", null)
    .limit(200);
  const linhas = (data ?? []) as Array<{ organization_id: string }>;
  if (linhas.length === 0) return r;
  const paradas = new Set(await idsDeOrgsParadas(admin));
  for (const linha of linhas) {
    if (paradas.has(linha.organization_id)) continue;
    const caixa = await montarCaixa(admin, linha);
    if (!caixa) {
      r.falhas++;
      continue;
    }
    r.caixas++;
    const lido = await lerCaixa(admin, caixa);
    r.lidos += lido.lidos;
    r.pulados += lido.pulados;
    if (lido.erro) r.falhas++;
  }
  return r;
}
