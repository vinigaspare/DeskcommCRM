/**
 * O transporte do TikTok: Events API (Nautilus 5.7).
 *
 * Mesmo contrato dos outros (`TransporteDeConversao`): recebe a conversão no
 * formato da casa e devolve o desfecho com a física da falha. A credencial é a
 * de `ad_platform_connections` com `platform = 'tiktok_ads'`: o código do pixel
 * em `dataset_id`, o token da Events API cifrado em `access_token_encrypted` e
 * o código de evento de teste em `test_event_code`.
 *
 * ─── O casamento ──────────────────────────────────────────────────────────
 *
 * O TikTok casa pelo `ttclid` (o clique do anúncio), pelo `ttp` (o cookie do
 * pixel no navegador) e pela pessoa: telefone (E.164 com `+`) e e-mail em
 * SHA-256, mais o id do contato. O `event_id` é o mesmo que o pixel usaria
 * (`eventoId`), para o TikTok não contar o mesmo lead duas vezes.
 *
 * ─── O que NÃO foi provado ────────────────────────────────────────────────
 *
 * O formato segue a documentação pública da Events API 2.0 (`/event/track/`,
 * `event_source: "web"`). Ninguém mandou um evento para um pixel de verdade
 * ainda: a prova pede um pixel com token e o código de teste, que dependem do
 * dono do produto. Até lá, trate a recusa do TikTok como a fonte da verdade.
 */
import { createHash } from "node:crypto";

import { logger } from "@/lib/logger";

import { dadosEmHash } from "../dados-do-cliente";
import { telefoneE164 } from "../google/telefone";
import type { ConversaoOffline, CredencialDeConversao, ResultadoDeEnvio, TransporteDeConversao } from "../types";

/** A versão da Events API do TikTok (não é a da Graph da Meta, que mora em `lib/graph-version.ts`). */
const VERSAO_DA_EVENTS_API = "1.3";
const ENDERECO = `https://business-api.tiktok.com/open_api/v${VERSAO_DA_EVENTS_API}/event/track/`;
const TEMPO_LIMITE_MS = 15_000;
/** O TikTok aceita eventos de até 7 dias atrás, como a Meta. */
const IDADE_MAXIMA_MS = 7 * 24 * 60 * 60 * 1000;

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/** O corpo do envio, puro, para o teste julgar sem rede. */
export function montarCorpo(credencial: CredencialDeConversao, conversao: ConversaoOffline) {
  const nome =
    conversao.evento === "Purchase" ? "Purchase" : (conversao.eventoNaPlataforma ?? "").trim();
  const extra = dadosEmHash(conversao);
  const e164 = telefoneE164(conversao.telefone);
  const user: Record<string, string> = {};
  if (conversao.cliqueDeOrigem) user.ttclid = conversao.cliqueDeOrigem;
  if (conversao.ttp) user.ttp = conversao.ttp;
  if (e164) user.phone = sha(e164);
  if (extra.em) user.email = extra.em;
  if (extra.external_id) user.external_id = extra.external_id;
  if (extra.client_ip_address) user.ip = extra.client_ip_address;
  if (extra.client_user_agent) user.user_agent = extra.client_user_agent;
  const properties: Record<string, unknown> = {};
  if (conversao.valorCentavos !== null) {
    properties.value = conversao.valorCentavos / 100;
    properties.currency = conversao.moeda.toUpperCase();
  }
  return {
    nome,
    chaves: Object.keys(user),
    corpo: {
      event_source: "web",
      event_source_id: credencial.datasetId,
      ...(credencial.testEventCode ? { test_event_code: credencial.testEventCode } : {}),
      data: [
        {
          event: nome,
          event_time: Math.floor(conversao.ocorridoEm.getTime() / 1000),
          event_id: conversao.eventoId,
          user,
          ...(Object.keys(properties).length > 0 ? { properties } : {}),
        },
      ],
    },
  };
}

async function enviar(
  credencial: CredencialDeConversao,
  conversao: ConversaoOffline,
): Promise<ResultadoDeEnvio> {
  const { nome, chaves, corpo } = montarCorpo(credencial, conversao);
  if (!nome) return { tipo: "permanente", detalhe: "Evento sem o nome do TikTok." };
  if (conversao.evento === "Purchase" && conversao.valorCentavos === null)
    return { tipo: "permanente", detalhe: "A compra precisa de valor para ir ao TikTok." };
  const idade = Date.now() - conversao.ocorridoEm.getTime();
  if (idade > IDADE_MAXIMA_MS)
    return {
      tipo: "permanente",
      detalhe: `Evento com ${Math.floor(idade / 86_400_000)} dias: o TikTok recusa acima de 7.`,
    };
  if (chaves.length === 0)
    return {
      tipo: "permanente",
      detalhe: "Sem o clique do anúncio e sem telefone ou e-mail, o TikTok não tem como reconhecer o cliente.",
    };

  let resposta: Response;
  try {
    resposta = await fetch(ENDERECO, {
      method: "POST",
      // No header, nunca na URL: token em URL vaza para log de proxy.
      headers: { "content-type": "application/json", "Access-Token": credencial.accessToken },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (erro) {
    return { tipo: "transitorio", detalhe: erro instanceof Error ? erro.message : "falha de rede" };
  }
  if (resposta.status === 429 || resposta.status >= 500)
    return { tipo: "transitorio", detalhe: `TikTok indisponível (HTTP ${resposta.status}).` };

  const json = (await resposta.json().catch(() => null)) as { code?: number; message?: string } | null;
  if (resposta.ok && json?.code === 0) return { tipo: "ok", chaves };

  const mensagem = (json?.message ?? `HTTP ${resposta.status}`).slice(0, 400);
  logger.warn("[conversoes.tiktok] envio recusado", {
    status: resposta.status,
    codigo: json?.code ?? null,
    leadId: conversao.leadId,
  });
  return { tipo: "permanente", detalhe: mensagem };
}

export const transporteTiktok: TransporteDeConversao = { plataforma: "tiktok_ads", enviar };
