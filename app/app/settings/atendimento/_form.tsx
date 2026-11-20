"use client";
/**
 * O formulário da tela de distribuição de atendimento (issue #144).
 *
 * A cópia é a parte que importa aqui, não o layout: quem instala este produto
 * numa VPS não sabe o que é "round robin" nem "visibility mode". Cada opção diz
 * o que ACONTECE com o cliente e com o atendente, e cada modo tem a sua
 * consequência escrita — inclusive a ruim.
 */
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api/client";
import type { VisibilityMode } from "@/lib/auth/types";
import { PRAZO_MAX_MINUTOS, PRAZO_MIN_MINUTOS } from "@/lib/escalacao/devolucao-automatica";
import { PRAZO_PADRAO_DO_SILENCIO_MINUTOS } from "@/lib/escalacao/atendimento-manual";
import { ROUTING_MODES, VISIBILITY_MODES, type RoutingMode } from "@/lib/schemas/routing";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

import { CaminhoDoClienteNovo } from "./_caminho";
import { CabecalhoDoCartao, CARTAO_DE_AJUSTE, LinhaDeChave } from "./_pecas";

export interface AtendimentoConfig {
  mode: RoutingMode;
  max_retries: number;
  backoff_seconds: number;
  visibility_mode: VisibilityMode;
  /** `null` = nunca devolve sozinho (o padrão do produto). */
  handoff_return_after_minutes: number | null;
  /** "A conversa fica com quem atendeu" — desligado é o padrão do produto. */
  conversation_stays_with_attendant: boolean;
  /** Minutos de silêncio da IA após resposta pelo celular. `null` = o padrão de 60. */
  manual_reply_silence_minutes: number | null;
}

/**
 * A cópia dos modos de distribuição. Exportada porque a tela por número
 * (`_channels-form.tsx`, issue #2331) precisa dos MESMOS rótulos: o modo do
 * número é o mesmo conjunto, e o dono do negócio tem que ler a mesma frase nos
 * dois lugares.
 */
export const MODO_COPY: Record<RoutingMode, { titulo: string; corpo: string }> = {
  manual: {
    titulo: "Cada um pega o que quiser",
    corpo:
      "Todo cliente novo cai numa fila aberta e o primeiro atendente que clicar assume. " +
      "Simples, e é onde nasce a discussão de quem furou a fila.",
  },
  round_robin: {
    titulo: "Rodízio automático entre os atendentes",
    corpo:
      "Cliente 1 vai para o atendente A, cliente 2 para o B, e ao acabar a lista volta ao " +
      "primeiro. Quem recebe é sempre quem está há mais tempo sem receber, entre os que " +
      "estão disponíveis e dentro do horário. Ninguém escolhe, então não há fila furada.",
  },
  load: {
    titulo: "Vai para quem tem menos conversas na mão",
    corpo:
      "Cada cliente novo cai com quem está com o menor número de conversas em aberto. Em caso " +
      "de empate vale o rodízio: quem está há mais tempo sem receber leva. Entre os que estão " +
      "disponíveis e dentro do horário, como nos outros modos. É o modo para time grande, " +
      "onde deixar uma pessoa com tudo e outra parada custa caro.",
  },
};

const VISIBILIDADE_COPY: Record<VisibilityMode, { titulo: string; corpo: string }> = {
  all: {
    titulo: "Todos veem tudo",
    corpo: "Qualquer atendente abre a conversa e o negócio de qualquer colega.",
  },
  own_and_unassigned: {
    titulo: "Os seus, mais os que ainda não têm dono",
    corpo:
      "O atendente vê a própria carteira e a fila de quem chegou agora. Não vê o que já é " +
      "de um colega.",
  },
  own: {
    titulo: "Só os seus",
    corpo:
      "O atendente vê apenas o que foi direcionado a ele, nem a fila. Combine com o " +
      "rodízio: sem alguém distribuindo, ninguém recebe nada e as telas ficam vazias.",
  },
};

function Escolha({
  nome,
  valor,
  atual,
  titulo,
  corpo,
  onPick,
  disabled,
}: {
  nome: string;
  valor: string;
  atual: string;
  titulo: string;
  corpo: string;
  onPick: (v: string) => void;
  disabled: boolean;
}) {
  const marcado = atual === valor;
  return (
    <label
      data-testid={`opcao-${nome}-${valor}`}
      data-marcada={marcado ? "sim" : "nao"}
      // Linha da lista dentro do cartão, com separador (revisão visual de
      // 18/11/2026): a caixa com contorno era cartão dentro de cartão.
      className={cn(
        "-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-3 transition-colors duration-fast",
        marcado ? "bg-accent-50" : "hover:bg-surface-elevated/60",
      )}
    >
      <input
        type="radio"
        name={nome}
        value={valor}
        checked={marcado}
        onChange={() => onPick(valor)}
        disabled={disabled}
        className="mt-1 h-4 w-4 shrink-0 accent-primary"
        aria-label={titulo}
      />
      <span className="space-y-1">
        <span
          className={cn("block text-[15px] font-medium lg:text-sm", marcado && "text-accent-700")}
        >
          {titulo}
        </span>
        <span className="block text-[13px] leading-snug text-muted-foreground">{corpo}</span>
      </span>
    </label>
  );
}

export function AtendimentoForm({
  initial,
  membros = [],
}: {
  initial: AtendimentoConfig;
  /** Quem pode receber cliente novo: só alimenta o desenho do caminho. */
  membros?: readonly { id: string; name: string }[];
}) {
  const t = useT();
  const [form, setForm] = useState<AtendimentoConfig>(initial);
  const [salvo, setSalvo] = useState<AtendimentoConfig>(initial);
  const [isPending, startTransition] = useTransition();

  const sujo = JSON.stringify(form) !== JSON.stringify(salvo);

  /**
   * O aviso que evita o pior par de escolhas. Não é decoração: "só os seus" com
   * distribuição manual significa que ninguém enxerga a fila para pegar, então
   * nada é atendido — e a tela de todo mundo fica vazia sem explicação.
   */
  const combinacaoMorta = form.visibility_mode === "own" && form.mode === "manual";

  const devolveSozinho = form.handoff_return_after_minutes !== null;

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        await apiClient.patch("/api/v1/settings/routing", form);
        setSalvo(form);
        toast.success(t("Distribuição de atendimento salva."));
      } catch (err) {
        toast.error(err instanceof Error ? t(err.message) : t("Não consegui salvar."));
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-4" data-testid="form-atendimento">
      <Card className={CARTAO_DE_AJUSTE}>
        <CabecalhoDoCartao titulo={t("Quem recebe o cliente novo")}>
          {t("Vale para conversa que chega sem dono.")}
        </CabecalhoDoCartao>
        <CaminhoDoClienteNovo modo={form.mode} membros={membros} />
        <div className="divide-y divide-border">
          {ROUTING_MODES.map((m) => (
            <Escolha
              key={m}
              nome="modo"
              valor={m}
              atual={form.mode}
              titulo={t(MODO_COPY[m].titulo)}
              corpo={t(MODO_COPY[m].corpo)}
              disabled={isPending}
              onPick={(v) => setForm((f) => ({ ...f, mode: v as RoutingMode }))}
            />
          ))}
        </div>

        {form.mode !== "manual" ? (
          <div className="divide-y divide-border border-t border-border">
            <div className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="max_retries">{t("Tentativas antes de desistir")}</Label>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Quando não há ninguém disponível, o sistema tenta de novo mais tarde. Ao estourar, a conversa fica na fila esperando alguém.",
                  )}
                </p>
              </div>
              <Input
                id="max_retries"
                type="number"
                min={0}
                max={20}
                value={form.max_retries}
                disabled={isPending}
                className="w-24 shrink-0"
                onChange={(e) => setForm((f) => ({ ...f, max_retries: Number(e.target.value) }))}
              />
            </div>
            <div className="flex items-center justify-between gap-4 pt-3">
              <Label htmlFor="backoff_seconds" className="min-w-0">
                {t("Espera entre tentativas (segundos)")}
              </Label>
              <Input
                id="backoff_seconds"
                type="number"
                min={1}
                max={3600}
                value={form.backoff_seconds}
                disabled={isPending}
                className="w-24 shrink-0"
                onChange={(e) =>
                  setForm((f) => ({ ...f, backoff_seconds: Number(e.target.value) }))
                }
              />
            </div>
          </div>
        ) : null}
      </Card>

      <Card className={CARTAO_DE_AJUSTE}>
        <div className="space-y-1">
          <h3 className="ds-titulo-de-cartao">{t("O que cada atendente enxerga")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t("Restringe apenas quem tem o papel")} <strong>{t("Atendente")}</strong>.{" "}
            {t("Gerente e administrador continuam vendo a operação inteira.")}
          </p>
        </div>
        <div className="divide-y divide-border">
          {VISIBILITY_MODES.map((v) => (
            <Escolha
              key={v}
              nome="visibilidade"
              valor={v}
              atual={form.visibility_mode}
              titulo={t(VISIBILIDADE_COPY[v].titulo)}
              corpo={t(VISIBILIDADE_COPY[v].corpo)}
              disabled={isPending}
              onPick={(x) => setForm((f) => ({ ...f, visibility_mode: x as VisibilityMode }))}
            />
          ))}
        </div>

        {combinacaoMorta ? (
          <p
            data-testid="aviso-combinacao-morta"
            className="rounded-lg bg-warning-bg p-3 text-xs text-warning-fg"
          >
            {t("Com")} <strong>&ldquo;{t("só os seus")}&rdquo;</strong>{" "}
            {t(
              "e distribuição manual, ninguém enxerga a fila para pegar, e nenhum cliente é atendido. Ligue o rodízio para que alguém receba.",
            )}
          </p>
        ) : null}
      </Card>

      <Card className={CARTAO_DE_AJUSTE} data-testid="devolucao-ao-agente">
        <CabecalhoDoCartao titulo={t("Quando a pessoa some, a IA volta?")}>
          {t(
            "Quando alguém assume uma conversa, o agente de IA para de responder nela até ser devolvido. Se ninguém devolve, o cliente que escreve de novo fica sem resposta.",
          )}
        </CabecalhoDoCartao>
        <LinhaDeChave
          id="devolver-sozinho"
          testid="devolver-sozinho"
          titulo={t("Devolver ao agente sozinho depois de um tempo sem resposta da equipe")}
          corpo={t(
            "O tempo conta a partir do último sinal de uma pessoa na conversa: assumir, responder pela tela ou pelo celular. Só devolve onde há agente publicado. Desligado, vale a regra de sempre: a IA só volta quando alguém clica em Devolver.",
          )}
          ligada={devolveSozinho}
          desligada={isPending}
          aoMudar={(ligada) =>
            setForm((f) => ({ ...f, handoff_return_after_minutes: ligada ? 60 : null }))
          }
        />
        {devolveSozinho ? (
          <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="handoff_return_after_minutes">
                {t("Minutos sem resposta da equipe")}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Entre 5 minutos e 24 horas. Sessenta minutos é a ordem de grandeza de um atendimento humano.",
                )}
              </p>
            </div>
            <Input
              id="handoff_return_after_minutes"
              type="number"
              min={PRAZO_MIN_MINUTOS}
              max={PRAZO_MAX_MINUTOS}
              value={form.handoff_return_after_minutes ?? 60}
              disabled={isPending}
              className="w-24 shrink-0"
              onChange={(e) =>
                setForm((f) => ({ ...f, handoff_return_after_minutes: Number(e.target.value) }))
              }
            />
          </div>
        ) : null}
      </Card>

      <Card className={CARTAO_DE_AJUSTE} data-testid="silencio-apos-resposta-pelo-celular">
        <CabecalhoDoCartao
          titulo={t("Quando alguém responde pelo celular, a IA espera quanto tempo?")}
        >
          {t(
            "Quando alguém da equipe responde o cliente direto pelo celular, fora do sistema, o agente de IA fica calado naquela conversa por este tempo. Cada nova resposta pelo celular recomeça a contagem.",
          )}
        </CabecalhoDoCartao>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="manual_reply_silence_minutes">
              {t("Minutos de silêncio da IA depois de uma resposta pelo celular")}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t(
                "Entre 5 minutos e 24 horas. O padrão é 60. Quem atende o dia inteiro pelo celular costuma preferir um prazo curto, como 15, para a IA voltar a responder entre um atendimento e outro.",
              )}
            </p>
          </div>
          <Input
            id="manual_reply_silence_minutes"
            type="number"
            min={PRAZO_MIN_MINUTOS}
            max={PRAZO_MAX_MINUTOS}
            value={form.manual_reply_silence_minutes ?? PRAZO_PADRAO_DO_SILENCIO_MINUTOS}
            disabled={isPending}
            className="w-24 shrink-0"
            onChange={(e) =>
              setForm((f) => ({ ...f, manual_reply_silence_minutes: Number(e.target.value) }))
            }
          />
        </div>
      </Card>

      <Card className={CARTAO_DE_AJUSTE} data-testid="conversa-fica-com-quem-atendeu">
        <CabecalhoDoCartao titulo={t("Quando alguém responde, a conversa fica com essa pessoa?")}>
          {t(
            "Desligado, vale a regra de sempre: responder pela tela cala a IA por alguns minutos, e a conversa encerrada que recebe mensagem nova volta para a fila.",
          )}
        </CabecalhoDoCartao>
        <LinhaDeChave
          id="fica-com-quem-atendeu"
          testid="fica-com-quem-atendeu"
          titulo={t("A conversa fica com quem atendeu")}
          corpo={t(
            "Responder por Conversas numa conversa sem dono passa a assumi-la, e a IA fica calada até alguém devolver. Quando o cliente escreve numa conversa encerrada, ela volta direto para o último atendente, sem passar pela distribuição, se ele ainda faz parte da equipe.",
          )}
          ligada={form.conversation_stays_with_attendant}
          desligada={isPending}
          aoMudar={(ligada) =>
            setForm((f) => ({ ...f, conversation_stays_with_attendant: ligada }))
          }
        />
        {/* O salvar mora dentro do cartão que ele grava, à direita, atrás de um
            fio (DESIGN §22; revisão de 19/11/2026). Solto entre os cartões ele
            parecia pertencer ao título da seção seguinte. `flex-row-reverse`
            põe o aviso à esquerda do botão sem mudar a ordem do Tab. */}
        <div className="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-border pt-4">
          <Button type="submit" disabled={isPending || !sujo}>
            {isPending ? t("Salvando…") : t("Salvar")}
          </Button>
          {sujo ? (
            <span className="text-xs text-muted-foreground">{t("Há mudanças não salvas.")}</span>
          ) : null}
        </div>
      </Card>
    </form>
  );
}
