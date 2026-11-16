"use client";

/**
 * AS AÇÕES GERAIS DE CONEXÕES: atualizar a saúde, pausar ou retomar todas, e
 * agendar uma pausa.
 *
 * Moravam no topo de `ConnectionsClient`, junto dos cartões de número. Na base E
 * elas valem para a tela inteira e ficam na faixa de cima da moldura, então
 * saíram para cá SEM mudar o que fazem: a mesma listagem, as mesmas rotas, os
 * mesmos avisos. Fora da moldura (teste isolado), `ConnectionsClient` as
 * desenha no lugar de antes.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { ResultadoDoLoteDePausa } from "@/app/api/v1/channel-sessions/disabled/route";
import { AgendaDePausa } from "@/components/connections/AgendaDePausa";
import { Button } from "@/components/ui/button";
import { useChannelSessions, type ChannelSession } from "@/hooks/channels/useChannelSessions";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { canalDesativado } from "@/lib/channels/desativado";
import { ArrowsClockwise, CircleNotch, Pause, Play } from "@/lib/ui/icons";

import { canaisDeNumero } from "./canais-da-lista";

/** "3 conversas" / "1 conversa" — ou nada, quando não há o que contar. */
export function contar(
  n: number,
  singular: string,
  plural: string,
  t: (texto: string) => string,
): string | null {
  if (n <= 0) return null;
  return `${n} ${t(n === 1 ? singular : plural)}`;
}

/** Junta os pedaços que sobraram numa enumeração legível ("a, b e c"). */
export function enumerar(partes: (string | null)[], t: (texto: string) => string): string {
  const uteis = partes.filter((p): p is string => p !== null);
  const ultimo = uteis.pop() ?? "";
  return uteis.length > 0 ? `${uteis.join(", ")} ${t("e")} ${ultimo}` : ultimo;
}

/**
 * A conta da ação em lote em frases que o operador lê de uma vez (issue #2387).
 *
 * Exportada para teste porque é a parte que MENTE quando erra: os critérios 1, 2
 * e 5 da issue são asserções sobre ESTA função — "um toast diz quantos mudaram
 * e quantos já estavam", "arquivado fica fora sem virar erro" e "a tela nunca
 * afirma sucesso total com falha preenchida". Um teste que só clicasse no botão
 * provaria que o clique chega ao endpoint, não que a frase é verdadeira.
 *
 * As três contagens saem juntas porque são a mesma operação vista por três
 * ângulos; `falharam` DOMINA a frase: havendo um id que não saiu, não existe
 * toast de sucesso — nem que todos os outros tenham mudado. É por isso que o
 * retorno separa `sucesso` de `erro` em vez de devolver uma string só: quem
 * chama não precisa lembrar dessa regra para não mentir.
 *
 * `arquivados` entra na frase (é canal que ficou de fora, não um erro — o
 * critério 2) e `jaEstavam` também (é a idempotência tornada visível — o
 * critério 3: repetir "Pausar todas" devolve esta linha, não um segundo audit).
 */
export function frasesDoLoteDePausa(
  resultado: ResultadoDoLoteDePausa,
  t: (texto: string) => string = (texto) => texto,
): { sucesso: string | null; erro: string | null } {
  const { disabled: pausar } = resultado;

  const contagens: (string | null)[] = [
    resultado.alterados > 0
      ? contar(
          resultado.alterados,
          pausar ? "canal pausado agora" : "canal reativado agora",
          pausar ? "canais pausados agora" : "canais reativados agora",
          t,
        )
      : null,
    resultado.jaEstavam > 0
      ? contar(
          resultado.jaEstavam,
          pausar ? "canal já estava pausado" : "canal já estava reativado",
          pausar ? "canais já estavam pausados" : "canais já estavam reativados",
          t,
        )
      : null,
    resultado.arquivados > 0
      ? contar(resultado.arquivados, "canal arquivado fica de fora", "canais arquivados ficam de fora", t)
      : null,
  ];
  const mudou = enumerar(contagens, t);

  if (resultado.falharam.length > 0) {
    // A falha vem com OS IDS: dizer "algo falhou" sem dizer o quê obriga o
    // operador a conferir canal por canal — que é justamente o trabalho que a
    // ação em lote existe para evitar.
    const falhou =
      `${pausar ? t("Não foi possível pausar") : t("Não foi possível retomar")} ` +
      `${contar(resultado.falharam.length, "canal", "canais", t)}: ${resultado.falharam.join(", ")}.`;
    return { sucesso: null, erro: mudou ? `${falhou} ${mudou}.` : falhou };
  }

  if (!mudou) return { sucesso: null, erro: null };
  // "Nada mudou" é o desfecho HONESTO da repetição: o lote é idempotente, e
  // dizer "3 canais pausados" quando nenhum mudou seria o mesmo sucesso falso
  // que a rota evita ao separar `alterados` de `jaEstavam`.
  const cabeca = resultado.alterados > 0 ? t("Feito:") : t("Nada mudou:");
  return { sucesso: `${cabeca} ${mudou}.`, erro: null };
}

export function AcoesGerais({
  transporteNoAr,
  verificarAoAbrir = true,
}: {
  /** O serviço do WhatsApp por QR está ligado nesta instalação? */
  transporteNoAr: boolean;
  /**
   * Confere a saúde de todos os canais uma vez, quando a listagem chega. É o
   * que a tela de Conexões sempre fez ao abrir; a tela da loja desenha a mesma
   * faixa e não confere nada sozinha.
   */
  verificarAoAbrir?: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { data: sessions, isLoading } = useChannelSessions({ refetchInterval: 10_000 });
  const [checking, setChecking] = useState(false);
  const [loteOcupado, setLoteOcupado] = useState(false);

  // A mesma lista que a tela desenha é a que a ação em lote comanda: filtrar
  // social aqui (como a tela já faz) evita um botão que pede ids que ninguém vê.
  // Nautilus: o chat do site também fica fora, com tela própria em Configurações.
  const list = canaisDeNumero(sessions);
  /** Alvo de cada botão de lote — os dois só existem quando têm o que fazer. */
  const paraPausar = list.filter((c) => !canalDesativado(c.metadata));
  const paraRetomar = list.filter((c) => canalDesativado(c.metadata));

  // Mexer nos canais (criar, excluir, reconectar, health check) muda a LISTA de
  // conexões — e a ficha de Proteção de envio (`pacing-knobs`) é indexada por
  // ela. As duas listas andam juntas.
  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["channel-sessions"] });
    void qc.invalidateQueries({ queryKey: ["pacing-knobs"] });
  }, [qc]);

  // Health check ao vivo de todos os canais: consulta o transporte e grava
  // last_health_check_at. É a verificação de saúde de verdade (o status do
  // banco pode estar velho se o serviço caiu sem emitir evento).
  const runHealthCheck = useCallback(
    async (alvo: ChannelSession[]) => {
      if (!transporteNoAr || alvo.length === 0) return;
      setChecking(true);
      try {
        await Promise.allSettled(alvo.map((c) => apiClient.get(`/api/v1/channel-sessions/${c.id}`)));
        invalidate();
      } finally {
        setChecking(false);
      }
    },
    [transporteNoAr, invalidate],
  );

  const didInitialCheck = useRef(false);
  useEffect(() => {
    if (!verificarAoAbrir || didInitialCheck.current || !sessions || sessions.length === 0) return;
    didInitialCheck.current = true;
    void runHealthCheck(sessions);
  }, [verificarAoAbrir, sessions, runHealthCheck]);

  // Ação em lote (issue #2387): UMA requisição para a lista toda, UM invalidate
  // para a tela toda e um toast que divulga a conta que a API devolveu —
  // `alterados`, `jaEstavam` e, quando houver, os ids que não saíram. O caminho
  // do servidor é o mesmo da rota unitária (RPC `fn_definir_canal_desativado`,
  // um audit por canal), então o que muda aqui é só o número de cliques.
  const handleLote = useCallback(
    async (pausar: boolean) => {
      const alvo = (pausar ? paraPausar : paraRetomar).map((c) => c.id);
      if (alvo.length === 0) return;
      setLoteOcupado(true);
      try {
        const res = await apiClient.patch<{ data: ResultadoDoLoteDePausa }>(
          "/api/v1/channel-sessions/disabled",
          { disabled: pausar, ids: alvo },
        );
        // `frasesDoLoteDePausa` nunca devolve sucesso com falha preenchida; a
        // ordem abaixo não é otimização, é a garantia de que não há caminho que
        // avise "Feito" com um id em `falharam`.
        const frases = frasesDoLoteDePausa(res.data, t);
        if (frases.erro) toast.error(frases.erro);
        else if (frases.sucesso) toast.success(frases.sucesso);
      } catch (err) {
        toast.error(
          err instanceof ApiError && err.message
            ? t(err.message)
            : t("Não foi possível mudar o estado dos canais."),
        );
      } finally {
        setLoteOcupado(false);
        // Um só invalidate para a ação inteira: recarregar por canal seria os N
        // cliques que este botão existe para substituir (critério 8). Também
        // no caminho de erro — falha parcial mudou alguns canais de verdade.
        invalidate();
      }
    },
    [paraPausar, paraRetomar, invalidate, t],
  );

  // Enquanto a listagem não chega não há o que comandar: os botões dependem de
  // quantos números existem, e aparecer um a um empurraria a faixa.
  if (isLoading) return null;

  return (
    <>
      {list.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          disabled={checking || !transporteNoAr}
          onClick={() => void runHealthCheck(list)}
        >
          <ArrowsClockwise size={14} className={checking ? "animate-spin" : undefined} aria-hidden />
          {t("Atualizar saúde")}
        </Button>
      )}
      {/* Ação em lote (#2387): o "todas" que resolve a janela de manutenção
          do rodízio (#1330) — um número esquecido no meio de N cliques é o
          defeito que este botão existe para evitar. Cada um só aparece
          quando TEM alvo: "Retomar todas" com ninguém pausado seria um
          botão que promete uma conta que não fecha. Sem exigir o serviço do
          WhatsApp: pausar é gravar `metadata.disabled`, nada de transporte.
          O total no rótulo é o mesmo que o toast confirma depois — o
          operador vê a conta antes e depois do clique. */}
      {paraPausar.length > 0 && (
        <Button variant="outline" size="sm" disabled={loteOcupado} onClick={() => void handleLote(true)}>
          {loteOcupado ? (
            <CircleNotch size={14} className="animate-spin" aria-hidden />
          ) : (
            <Pause size={14} aria-hidden />
          )}
          {t("Pausar todas")} ({paraPausar.length})
        </Button>
      )}
      {paraRetomar.length > 0 && (
        <Button variant="outline" size="sm" disabled={loteOcupado} onClick={() => void handleLote(false)}>
          {loteOcupado ? (
            <CircleNotch size={14} className="animate-spin" aria-hidden />
          ) : (
            <Play size={14} aria-hidden />
          )}
          {t("Retomar todas")} ({paraRetomar.length})
        </Button>
      )}
      {/* A JANELA DE MANUTENÇÃO (#2388): o "todas" com HORÁRIO e RETOMADA
          automática. Ela fica ao lado dos dois botões de lote de propósito:
          os três são a mesma escrita (`metadata.disabled`), e a diferença é
          quando — agora, ou quando o operador escolher. */}
      <AgendaDePausa canais={list} />
    </>
  );
}
