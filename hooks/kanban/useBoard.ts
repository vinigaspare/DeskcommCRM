"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { diaDeHojeLocal } from "@/lib/ai/pacing-knobs";
import { ehEcoLocal } from "@/lib/kanban/local-echo";
import { useRealtimeChannel } from "@/hooks/realtime/useRealtimeChannel";
import { useRefetchDeSeguranca } from "@/hooks/realtime/useRefetchDeSeguranca";
import { apiClient } from "@/lib/api/client";
import { filtersToParams, type LeadFilters } from "@/lib/kanban/filters";
import {
  assinaturaDoQuadro,
  juntaPaginaDaEtapa,
  limitesDasColunas,
} from "@/lib/kanban/quadro-por-etapa";
import type { BoardData } from "@/lib/kanban/types";

/** O que a tela pergunta ao quadro: os filtros da barra e a visão. */
interface PedidoDoQuadro {
  filtros: LeadFilters;
  visao: "quadro" | "calendario";
}

/**
 * A URL do quadro. Os filtros vão na forma da URL do funil (`filtersToParams`),
 * que é a que a rota lê. O "hoje" só vai quando "Só atrasados" pede: é a única
 * regra que depende do dia de quem olha (#2935).
 */
function urlDoQuadro(
  pipelineId: string,
  pedido: PedidoDoQuadro,
  extra: {
    lead?: string | null;
    etapa?: string;
    offset?: number;
    limites?: Record<string, number>;
  },
): string {
  const p = new URLSearchParams(filtersToParams(pedido.filtros));
  if (pedido.filtros.overdueOnly) p.set("hoje", diaDeHojeLocal());
  if (pedido.visao === "calendario") p.set("visao", "calendario");
  // `?lead=` faz o recorte de encerrados antigos (#2995) manter o negócio que o
  // link pediu, para o dossiê dele abrir mesmo com a opção ligada.
  if (extra.lead) p.set("lead", extra.lead);
  if (extra.etapa) {
    p.set("etapa", extra.etapa);
    p.set("offset", String(extra.offset ?? 0));
  }
  for (const [etapa, n] of Object.entries(extra.limites ?? {})) p.append("mais", `${etapa}:${n}`);
  const qs = p.toString();
  return `/api/v1/pipelines/${pipelineId}/board${qs ? `?${qs}` : ""}`;
}

/**
 * Fetch board via API route (NOT direct supabase-js).
 *
 * Why: the auth cookie `sb-deskcomm-auth` is httpOnly so the browser Supabase
 * client cannot read it — auth.uid() ends up null, RLS hides the pipeline,
 * and PostgREST returns PGRST116. Routing through /api/v1/pipelines/[id]/board
 * uses the server-side cookie reader, identical to every other authed query.
 */
async function fetchBoard(url: string): Promise<BoardData> {
  const res = await apiClient.get<{ data: BoardData }>(url);
  // apiClient unwraps { data, meta } envelope already in some helpers;
  // ours returns the parsed JSON literally. Handle both shapes safely.
  if (res && typeof res === "object" && "data" in res) {
    return (res as { data: BoardData }).data;
  }
  return res as unknown as BoardData;
}

/**
 * Quanto tempo o card fica marcado como "acabou de chegar".
 *
 * NÃO é para bater com `--duration-slow` (320ms) do CSS, e a diferença é
 * DELIBERADA: com movimento normal a animação dura os 320ms e o resto da
 * janela é invisível; com `prefers-reduced-motion` o fundo estático fica os
 * 1200ms inteiros, que é o que torna a alternativa perceptível — 320ms de
 * fundo estático ninguém vê. Alinhar os dois números "para consertar a
 * divergência" apaga a pista de acessibilidade.
 */
const PULSE_MS = 1_200;

/** O id do lead dentro do payload do postgres_changes (new, ou old no delete). */
function idDoEvento(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as { new?: { id?: unknown }; old?: { id?: unknown } };
  const id = p.new?.id ?? p.old?.id;
  return typeof id === "string" ? id : null;
}

/**
 * A CHAVE DE CACHE DO QUADRO — uma só, e exportada.
 *
 * `useMotivosDePerdaDoFunil` lê o quadro pela cache em vez de buscar de novo. Com
 * a chave escrita como literal nos dois lados, mudar a daqui faria aquele hook
 * devolver `[]` em silêncio — a janela de perder voltaria ao padrão do produto,
 * que é exatamente o defeito da #918, e os testes continuariam verdes porque
 * cada um escreve a sua própria literal.
 */
export function chaveDoQuadro(pipelineId: string | null) {
  return ["board", pipelineId] as const;
}

/**
 * A LEITURA DO QUADRO ACONTECE SÓ QUANDO ALGUÉM OLHA O QUADRO (#3172, item 4 do
 * CR). `enabled: false` não é cache morno nem consulta adiada: é a leitura do
 * funil INTEIRO que não sai — nem a query, nem o canal de realtime, nem a rede
 * de segurança que a acompanha.
 *
 * É o que deixa a aba Lista abrir num funil com milhares de negócios: `select
 * *` em `crm_leads` com a visibilidade por linha avaliada em cada card é
 * justamente a leitura que estoura o `statement_timeout` do papel
 * `authenticated`, e a lista existe para não pagá-la.
 *
 * O padrão é `true` porque há dois consumidores além da página do funil
 * (`KanbanBoard`, com este hook para o quadro embutido), e nenhum deles quer
 * "não ler" por omissão.
 */
export function useBoard(
  pipelineId: string | null,
  leadPedido: string | null = null,
  opcoes?: {
    enabled?: boolean;
    /**
     * Os filtros da barra. Quem filtra é o BANCO, sobre o funil inteiro (o
     * quadro pagina por coluna): a tela não filtra mais em memória.
     */
    filtros?: LeadFilters;
    /** O Calendário pede um teto único em vez da página por coluna. */
    visao?: "quadro" | "calendario";
  },
) {
  const qc = useQueryClient();
  const queryKey = chaveDoQuadro(pipelineId);
  const ativo = !!pipelineId && (opcoes?.enabled ?? true);

  /**
   * A PERGUNTA ATUAL, lida pela busca na hora em que ela sai.
   *
   * A chave do cache NÃO leva o filtro, de propósito: `useMoveCard`,
   * `useUpdateLead`, `useRenameStage`, `useMotivosDePerdaDoFunil` e outros leem e
   * escrevem a chave EXATA `["board", pipelineId]`, e as páginas da Lista moram
   * debaixo dela (`useLeadsPaginados`). Então o quadro em cache diz a que
   * pergunta responde (`assinatura`), e trocar o filtro busca de novo (abaixo).
   */
  const visao = opcoes?.visao ?? "quadro";
  const filtros = opcoes?.filtros;
  const assinatura = assinaturaDoQuadro(filtros ?? {}, visao);
  const pedido = useMemo<PedidoDoQuadro>(
    () => ({ filtros: filtros ?? {}, visao }),
    // A assinatura é a forma canônica de `filtros` + `visao`: muda quando eles mudam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assinatura],
  );
  const pedidoRef = useRef(pedido);

  /**
   * Cards que acabaram de mudar POR EVENTO REMOTO — o pulso da Wave 3.
   *
   * Só entra aqui o que veio de fora: a própria ação já tem feedback (o card se
   * move sob o cursor) e pulsar nela seria ruído com cara de novidade. Cada id
   * sai sozinho depois de PULSE_MS: o pulso acontece UMA vez e cessa, em vez de
   * virar destaque persistente.
   */
  const [pulses, setPulses] = useState<Map<string, number>>(new Map());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const query = useQuery({
    queryKey,
    queryFn: () => {
      const atual = pedidoRef.current;
      // O refetch (realtime, rede de segurança, foco) mantém o que cada coluna
      // já carregou — mas só se o cache responde à MESMA pergunta.
      const emCache = qc.getQueryData<BoardData>(queryKey);
      const limites =
        emCache?.assinatura === assinaturaDoQuadro(atual.filtros, atual.visao)
          ? limitesDasColunas(emCache.colunas)
          : {};
      return fetchBoard(urlDoQuadro(pipelineId as string, atual, { lead: leadPedido, limites }));
    },
    enabled: ativo,
    // Com o staleTime global de 30 s (lib/query/client.ts), um quadro fresco no
    // cache seria entregue sem buscar, e o `?lead=` não chegaria à rota. A chave
    // NÃO leva o lead: useMoveCard, KanbanBoard e useMotivosDePerdaDoFunil
    // leem e escrevem a chave exata.
    refetchOnMount: leadPedido ? "always" : true,
  });

  // TROCOU O FILTRO (ou a visão): o quadro em cache responde a outra pergunta.
  // Busca de novo; enquanto isso a tela segue com o que tinha, em vez de piscar.
  const refetch = query.refetch;
  useEffect(() => {
    pedidoRef.current = pedido;
    if (!ativo) return;
    const emCache = qc.getQueryData<BoardData>(queryKey);
    if (
      emCache?.assinatura !== undefined &&
      emCache.assinatura !== assinaturaDoQuadro(pedido.filtros, pedido.visao)
    ) {
      void refetch();
    }
    // `queryKey` é derivado de `pipelineId`, que entra pelo `ativo`/refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido, ativo, qc, refetch]);

  /**
   * "CARREGAR MAIS" DE UMA COLUNA: a próxima página só daquela etapa, com os
   * mesmos filtros, juntada ao quadro em cache. A coluna diz o que já veio
   * (`carregados`), e é esse o `offset`.
   */
  const [carregandoEtapas, setCarregandoEtapas] = useState<ReadonlySet<string>>(new Set());
  const carregarMais = useCallback(
    async (stageId: string) => {
      if (!pipelineId) return;
      const atual = qc.getQueryData<BoardData>(queryKey);
      const coluna = atual?.colunas?.[stageId];
      if (!coluna || coluna.carregados >= coluna.total) return;
      setCarregandoEtapas((s) => new Set(s).add(stageId));
      try {
        const pagina = await fetchBoard(
          urlDoQuadro(pipelineId, pedidoRef.current, { etapa: stageId, offset: coluna.carregados }),
        );
        qc.setQueryData<BoardData>(queryKey, (emCache) =>
          emCache ? juntaPaginaDaEtapa(emCache, pagina, stageId) : emCache,
        );
      } catch (err) {
        showApiError(err);
      } finally {
        setCarregandoEtapas((s) => {
          const proximo = new Set(s);
          proximo.delete(stageId);
          return proximo;
        });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, pipelineId],
  );

  const onChange = useCallback(
    (payload: unknown) => {
      // Conservative: invalidate the board on any change. Optimistic patches
      // arrive faster via useMoveCard's onMutate; this just reconciles
      // cross-user changes within ~250ms.
      qc.invalidateQueries({ queryKey });

      const leadId = idDoEvento(payload);
      // Janela, não marca gasta por evento: uma ação minha chega aqui em DUAS
      // parcelas (o movimento e o carimbo de `last_activity_at` da atividade).
      if (!leadId || ehEcoLocal(leadId)) return;

      // CONTADOR, não booleano. Com um Set, o segundo evento remoto no mesmo
      // card dentro da janela não mudava nada: o id já estava lá, a classe
      // nunca saía do elemento e a animação CSS não reinicia sem a classe
      // sair — pior, o timeout do primeiro evento apagava tudo no meio do
      // segundo. Chegava coisa de fora e a tela não dizia nada, que é o pecado
      // que esta peça existe para matar.
      setPulses((atual) => {
        const proximo = new Map(atual);
        proximo.set(leadId, (proximo.get(leadId) ?? 0) + 1);
        return proximo;
      });

      // Cada evento reinicia a contagem: a janela é do ÚLTIMO evento.
      const anterior = timers.current.get(leadId);
      if (anterior) clearTimeout(anterior);
      timers.current.set(
        leadId,
        setTimeout(() => {
          timers.current.delete(leadId);
          setPulses((atual) => {
            if (!atual.has(leadId)) return atual;
            const proximo = new Map(atual);
            proximo.delete(leadId);
            return proximo;
          });
        }, PULSE_MS),
      );
    },
    [qc, queryKey],
  );

  // O STATUS DO CANAL NÃO PODE SER DESCARTADO. `useRealtimeChannel` calcula
  // SUBSCRIBED / CHANNEL_ERROR / TIMED_OUT / CLOSED e, sem atribuir o retorno,
  // esse valor morria na linha seguinte — enquanto ele é o único que separa
  // DUAS FAMÍLIAS INTEIRAS de causa: "a assinatura morreu" e "nada aconteceu"
  // têm exatamente a mesma aparência na tela, que é silêncio.
  //
  // Assinatura que morre calada é peça sem sinal de vida: o "log morto" do
  // checklist do sistema vivo, na versão cara, porque a tela continua parecendo
  // certa enquanto o board já não escuta mais nada.
  const { status: realtimeStatus, ultimaEntrega } = useRealtimeChannel({
    name: pipelineId ? `kanban-${pipelineId}` : "kanban-disabled",
    postgresChanges: pipelineId
      ? {
          event: "*",
          schema: "public",
          table: "crm_leads",
          filter: `pipeline_id=eq.${pipelineId}`,
        }
      : undefined,
    onChange,
    enabled: ativo,
  });

  // Timers pendentes morrem com o componente — senão um setState chega depois
  // do unmount e o React reclama (e o Map de timers vaza).
  useEffect(() => {
    const pendentes = timers.current;
    return () => {
      for (const t of pendentes.values()) clearTimeout(t);
      pendentes.clear();
    };
  }, []);

  // A REDE DE SEGURANÇA. Sem ela, um canal que para de entregar deixa o board
  // congelado num passado que parece presente — e nem voltar para a aba
  // conserta. A assinatura é a contagem de leads mais o maior `updated_at`: é
  // sensível a exatamente o que o canal deveria ter trazido (lead novo, lead
  // movido, lead editado) e barata de calcular a cada verificação.
  const seguranca = useRefetchDeSeguranca<BoardData>({
    queryKey,
    assinatura: (d) => {
      const leads = d?.leads ?? [];
      let maior = "";
      for (const l of leads) {
        const u = (l as { updated_at?: string }).updated_at ?? "";
        if (u > maior) maior = u;
      }
      return `${leads.length}:${maior}`;
    },
    ultimaEntrega,
    enabled: ativo,
  });

  return { ...query, pulses, realtimeStatus, seguranca, carregarMais, carregandoEtapas };
}
