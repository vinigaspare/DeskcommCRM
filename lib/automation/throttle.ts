/**
 * Anti-banimento do envio AUTOMATIZADO: limite diário da sessão e espaçamento
 * 1.2s + jitter.
 *
 * ═══ A JANELA DE HORÁRIO NÃO MORA MAIS AQUI ═══
 *
 * Se você veio procurar por `withinSendWindow()`: ela foi REMOVIDA, e não por
 * arrumação. Ela media a janela com `new Date().getHours()` — o relógio do
 * processo —, e o contêiner de produção roda em UTC (`TZ=UTC`, declarado no
 * `Dockerfile.scheduler` e no `docker-compose.prod.yml`). A faixa "7h–22h"
 * virava 4h–19h de Brasília: a automação represava um envio das 19h30 até as
 * 4h da manhã, e mandava mensagem para o cliente às 5h.
 *
 * Pior que o fuso: era uma SEGUNDA régua. A faixa que o dono do negócio
 * configura em Conexões › Proteção de envio valia para o agente de IA e não
 * valia para a automação, sem nada na tela dizendo isso.
 *
 * A janela agora é UMA só, vem de `channel_knobs` e é avaliada no fuso do
 * tenant: `lib/automation/janela-do-canal.ts`, que chama a mesma regra pura
 * de `lib/agent-engine/pacing/`. Precisa de janela? Use aquele módulo — não
 * ressuscite uma régua local aqui.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decidirEspacamento, lerEstadoDoPacing } from "@/lib/agent-engine/pacing/ledger-supabase";
import { adiarAteAJanelaAbrir, knobsDoCanal } from "@/lib/automation/janela-do-canal";
import { canalTemRiscoDeBanimento } from "@/lib/channels/capabilities";

export interface ThrottleVerdict {
  allowed: boolean;
  retry_at?: string;
  reason?: string;
}

/**
 * O TETO DIÁRIO do envio automatizado, contado no `pacing_ledger`.
 *
 * Até aqui este teto lia `channel_session_warmup`, tabela sem escritor no
 * produto: o contador era sempre zero e o teto nunca valia. A automação também
 * não gravava o que mandava, então o agente e as campanhas seguiam achando o
 * número folgado. Agora a conta é a mesma das campanhas, do texto fixo do fluxo
 * e do aviso ao suporte: o `pacing_ledger` do número, com a REGRA de
 * `decidirEspacamento` (teto de aquecimento pela idade do número e o teto
 * absoluto `channel_sessions.daily_message_limit`). Não há regra nova aqui.
 *
 * O aquecimento vale para o número com risco de banimento, como nas campanhas
 * (`canalTemRiscoDeBanimento`). No canal oficial resta o teto absoluto do CRM.
 * A idade do número sai de `channel_knobs.number_activated_at` e, sem a linha,
 * de `channel_sessions.warmup_started_at` ou `created_at` (ver abaixo).
 *
 * O espaçamento entre envios fica com `espacarEnvio`, que já roda dentro da
 * ação: aqui só o teto do dia adia, e a volta é a abertura da janela do número
 * depois da meia-noite local (`adiarAteAJanelaAbrir`, a régua única de janela).
 */
export async function checkDailyLimit(
  admin: SupabaseClient,
  organizationId: string,
  channelSessionId: string,
  agora: Date = new Date(),
): Promise<ThrottleVerdict> {
  const { data: session } = await admin
    .from("channel_sessions")
    .select("daily_message_limit, provider, warmup_started_at, created_at")
    .eq("id", channelSessionId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const linha = session as {
    daily_message_limit?: number | null;
    provider?: string | null;
    warmup_started_at?: string | null;
    created_at?: string | null;
  } | null;

  const knobs = await knobsDoCanal(admin, organizationId, channelSessionId);
  const lido = await lerEstadoDoPacing(admin, organizationId, channelSessionId, {
    agora,
    timezone: knobs.timezone,
  });
  // A IDADE do número sem linha em `channel_knobs`. O agente e as campanhas
  // tratam a falta da linha como idade 0, o degrau mais conservador; para a
  // automação isso poria um número antigo, que nunca teve a linha, no teto de
  // número novo depois da atualização. Aqui a falta cai no início do
  // aquecimento registrado na sessão e, sem ele, na criação da sessão.
  const inicioDaSessao = linha?.warmup_started_at ?? linha?.created_at ?? null;
  const estado = {
    ...lido,
    numberActivatedAt: lido.numberActivatedAt ?? (inicioDaSessao ? new Date(inicioDaSessao) : null),
  };
  const decisao = decidirEspacamento({
    agora,
    estado,
    throttleMs: knobs.throttleMs,
    jitterMaxMs: knobs.jitterMaxMs,
    timezone: knobs.timezone,
    warmupDailyCaps: canalTemRiscoDeBanimento(linha?.provider ?? null) ? knobs.warmupDailyCaps : [],
    crmDailyLimit: linha?.daily_message_limit ?? null,
  });
  if (decisao.liberado || decisao.motivo !== "teto_diario") return { allowed: true };

  const aberturaDepois = await adiarAteAJanelaAbrir(
    admin,
    organizationId,
    channelSessionId,
    decisao.liberaEm,
  );
  return {
    allowed: false,
    retry_at: aberturaDepois ?? decisao.liberaEm.toISOString(),
    reason: "daily_limit",
  };
}

export const AUTOMATED_SEND_SPACING_MS = 1200;

export function jitterMs(): number {
  return Math.floor(Math.random() * 801);
}

/**
 * Espaçamento entre envios automatizados do MESMO número, dentro do tique do
 * drain. Intervalo fixo é assinatura de robô, daí o jitter.
 *
 * O estado é de módulo — suficiente para a instância única do cron, e é o que
 * já valia quando isto morava dentro da ação de WhatsApp. Virou função aqui
 * porque a ação de IA precisa do MESMO espaçamento: duas cópias do contador
 * dariam a cada uma seu próprio relógio, e duas ações na mesma regra
 * disparariam em rajada pelo mesmo número — exatamente o padrão que faz o
 * WhatsApp banir.
 */
const _ultimoEnvioPorSessao = new Map<string, number>();

export async function espacarEnvio(sessionId: string): Promise<void> {
  const ultimo = _ultimoEnvioPorSessao.get(sessionId) ?? 0;
  const esperar = ultimo + AUTOMATED_SEND_SPACING_MS + jitterMs() - Date.now();
  if (esperar > 0) await new Promise((r) => setTimeout(r, esperar));
  _ultimoEnvioPorSessao.set(sessionId, Date.now());
}
