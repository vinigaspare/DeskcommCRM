"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/empty/EmptyState";
import { iniciaisDoNome } from "@/components/nautilus/AvatarDoContato";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { nomeDoCanal } from "@/lib/channels/estado";
import { ROUTING_MODES, type RoutingMode } from "@/lib/schemas/routing";
import type { ChannelRoutingSettings } from "@/lib/routing/channel-policies";
import { ChatCircle } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { MODO_COPY } from "./_form";

/** O campo nativo de escolha, na forma da base E. Nativo porque os testes trocam o valor direto. */
const CAMPO =
  "h-11 w-full rounded-lg border border-border bg-surface px-3 text-base lg:text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-50 lg:h-9";

export function ChannelRoutingForm({ initial }: { initial: ChannelRoutingSettings }) {
  const t = useT();
  const router = useRouter();
  const [channels, setChannels] = useState(initial.channels);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  async function save(id: string, reset: boolean) {
    setBusy(id);
    setFeedback("");
    try {
      const alvo = channels.find((c) => c.id === id);
      const response = await fetch("/api/v1/settings/routing/channels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // A regra POR NÚMERO (#2331) vai no mesmo corpo dos responsáveis: é uma
        // tela e um botão. `null` = este número não tem regra própria e cai no
        // comportamento da organização.
        body: JSON.stringify({
          channel_session_id: id,
          user_ids: alvo?.user_ids ?? [],
          reset,
          distribution_mode: alvo?.distribution_mode ?? null,
          default_assignee_user_id: alvo?.default_assignee_user_id ?? null,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setFeedback(t(result.error?.message ?? "Não foi possível salvar. Tente novamente."));
        return;
      }
      setChannels((current) =>
        current.map((c) =>
          c.id === id
            ? {
                ...c,
                mode: result.data.mode,
                user_ids: result.data.user_ids,
                distribution_mode: result.data.distribution_mode ?? null,
                default_assignee_user_id: result.data.default_assignee_user_id ?? null,
              }
            : c,
        ),
      );
      setFeedback(t("Responsáveis salvos."));
      router.refresh();
    } catch {
      setFeedback(t("Não foi possível salvar. Tente novamente."));
    } finally {
      setBusy(null);
    }
  }
  const trocarModo = (id: string, valor: string) =>
    setChannels((current) =>
      current.map((c) =>
        c.id === id
          ? {
              ...c,
              distribution_mode: (valor === "" ? null : valor) as RoutingMode | null,
              // Sem modo próprio não há distribuição por modo: o destino padrão perde o
              // sentido (na organização o número volta a ser exatamente o de antes).
              default_assignee_user_id: valor === "" ? null : c.default_assignee_user_id,
            }
          : c,
      ),
    );
  const trocarDestino = (id: string, valor: string) =>
    setChannels((current) =>
      current.map((c) =>
        c.id === id ? { ...c, default_assignee_user_id: valor === "" ? null : valor } : c,
      ),
    );
  return (
    <section className="flex flex-col gap-4" aria-labelledby="channel-routing-title">
      <div className="space-y-1">
        <h3 id="channel-routing-title" className="ds-titulo-de-cartao">
          {t("Responsáveis por número")}
        </h3>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t(
            "A capacidade e o horário de cada pessoa valem para todos os números. A distribuição automática respeita os responsáveis de cada canal.",
          )}
        </p>
      </div>
      {!channels.length && (
        <div className="rounded-xl bg-surface shadow-sm" data-testid="sem-numero-conectado">
          <EmptyState
            icon={ChatCircle}
            headline={t("Nenhum número conectado")}
            subcopy={t("Conecte um número para escolher os responsáveis.")}
            primary={{ label: t("Ir para Conexões"), href: "/app/connections" }}
          />
        </div>
      )}
      {channels.map((channel) => (
        <fieldset
          key={channel.id}
          className="min-w-0 space-y-4 rounded-xl bg-surface p-4 shadow-sm sm:p-5"
          disabled={busy !== null}
        >
          {/* A legenda dá o nome do grupo; o título à vista é o de baixo. */}
          <legend className="sr-only">{t(nomeDoCanal(channel))}</legend>
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-700">
              <ChatCircle size={20} aria-hidden />
            </span>
            <div className="min-w-0">
              <p aria-hidden className="truncate text-[15px] leading-snug font-semibold lg:text-sm">
                {t(nomeDoCanal(channel))}
              </p>
              <p
                className="text-[13px] leading-snug text-muted-foreground"
                data-testid="channel-routing-state"
              >
                {t(
                  channel.mode === "legacy_unconfigured"
                    ? "Usa todos os atendentes elegíveis da organização."
                    : channel.mode === "restricted_empty"
                      ? "Ninguém configurado — as conversas ficarão na fila."
                      : "Somente as pessoas selecionadas recebem este número.",
                )}
              </p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="block text-sm font-medium" htmlFor={`modo-${channel.id}`}>
                {t("Como este número distribui")}
              </label>
              <select
                id={`modo-${channel.id}`}
                data-testid={`modo-do-numero-${channel.id}`}
                className={CAMPO}
                value={channel.distribution_mode ?? ""}
                onChange={(e) => trocarModo(channel.id, e.target.value)}
              >
                <option value="">{t("Usar o padrão da organização")}</option>
                {ROUTING_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(MODO_COPY[m].titulo)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Vale só para este número. Os números sem regra própria continuam com o que está definido para a organização.",
                )}
              </p>
            </div>
            <div className="space-y-1">
              <label className="block text-sm font-medium" htmlFor={`destino-${channel.id}`}>
                {t("Atendente de destino padrão")}
              </label>
              <select
                id={`destino-${channel.id}`}
                data-testid={`destino-do-numero-${channel.id}`}
                className={CAMPO}
                value={channel.default_assignee_user_id ?? ""}
                onChange={(e) => trocarDestino(channel.id, e.target.value)}
                disabled={!channel.distribution_mode}
              >
                <option value="">{t("Nenhum — distribuir pelo modo")}</option>
                {initial.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {t(member.name)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Escolhendo uma pessoa, todo cliente novo deste número vai direto para ela, sem passar pela distribuição. Precisa estar disponível para receber.",
                )}
              </p>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {initial.members.map((member) => {
              const marcado = channel.user_ids.includes(member.id);
              return (
                <label
                  key={member.id}
                  data-marcada={marcado ? "sim" : "nao"}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-2 transition-colors duration-fast",
                    marcado
                      ? "border-accent-500 bg-accent-50"
                      : "border-border hover:bg-surface-elevated/60",
                  )}
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={marcado}
                    onChange={(e) =>
                      setChannels((current) =>
                        current.map((c) =>
                          c.id === channel.id
                            ? {
                                ...c,
                                user_ids: e.target.checked
                                  ? [...c.user_ids, member.id]
                                  : c.user_ids.filter((id) => id !== member.id),
                              }
                            : c,
                        ),
                      )
                    }
                  />
                  {/* As iniciais vêm por atributo: texto dentro do rótulo mudaria o
                      nome pelo qual a caixa é procurada ("Ana" viraria "AAna"). */}
                  <span
                    aria-hidden
                    data-iniciais={iniciaisDoNome(member.name)}
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent-700 before:content-[attr(data-iniciais)]"
                  />
                  <span className="min-w-0 truncate text-sm">{t(member.name)}</span>
                </label>
              );
            })}
          </div>
          {!initial.members.length && (
            <p className="text-sm text-muted-foreground">
              {t("Nenhum atendente ativo na equipe.")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save(channel.id, false)}>
              {t(busy === channel.id ? "Salvando…" : "Salvar responsáveis")}
            </Button>
            <Button variant="outline" onClick={() => void save(channel.id, true)}>
              {t("Voltar ao padrão da organização")}
            </Button>
          </div>
        </fieldset>
      ))}
      {/* Só existe com recado: vazio, o `min-h-5` mais os dois vãos abriam um
          buraco de 52px entre os cartões (revisão de 19/11/2026). */}
      {feedback ? (
        <p role="status" aria-live="polite" className="text-sm">
          {feedback}
        </p>
      ) : null}
    </section>
  );
}
