/**
 * A nota de qualidade do casamento que a Meta dá ao conjunto de dados
 * (Nautilus 5.10), lida em `GET /dataset_quality`.
 *
 * A Meta só calcula a nota para eventos do SITE (`web`). Os eventos que o CRM
 * manda saem como conversa (`business_messaging`) ou como evento de sistema
 * (`system_generated`), então a resposta pode vir vazia mesmo com tudo certo:
 * a tela diz isso em vez de mostrar zero. A cobertura que o próprio CRM mede
 * (`lib/conversoes/saude.ts`) vale sempre.
 *
 * NÃO provado contra uma conta de verdade: o formato segue a documentação
 * pública. Falha de leitura vira `null`, nunca erro na tela.
 */
import type { CredencialDeConversao } from "../types";
import { baseDaGraphDeAnuncio } from "./graph-base";

export interface NotaDoEvento {
  evento: string;
  nota: number;
}

/** O que a Meta devolveu, já limpo. Puro, para o teste. */
export function lerNotas(corpo: unknown): NotaDoEvento[] {
  const web = (corpo as { web?: unknown } | null)?.web;
  if (!Array.isArray(web)) return [];
  return web.flatMap((linha) => {
    const l = linha as { event_name?: unknown; event_match_quality?: { composite_score?: unknown } };
    const nota = Number(l.event_match_quality?.composite_score);
    return typeof l.event_name === "string" && Number.isFinite(nota)
      ? [{ evento: l.event_name, nota: Math.round(nota * 10) / 10 }]
      : [];
  });
}

export async function lerNotaDoCasamento(
  credencial: Pick<CredencialDeConversao, "datasetId" | "accessToken">,
): Promise<NotaDoEvento[] | null> {
  const url = new URL(`${baseDaGraphDeAnuncio()}/dataset_quality`);
  url.searchParams.set("dataset_id", credencial.datasetId);
  url.searchParams.set("fields", "web{event_name,event_match_quality{composite_score}}");
  try {
    const r = await fetch(url, {
      // No header, nunca na URL: token em URL vaza para log de proxy.
      headers: { authorization: `Bearer ${credencial.accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return null;
    return lerNotas(await r.json().catch(() => null));
  } catch {
    return null;
  }
}
