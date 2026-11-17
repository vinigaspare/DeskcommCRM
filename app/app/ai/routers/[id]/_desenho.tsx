"use client";

/**
 * O ROTEADOR EM DESENHO (base E).
 *
 * Um retrato, só de leitura, do que o editor abaixo configura: a mensagem
 * chega, o roteador entende o que o cliente quer, e cada intenção leva a um
 * agente. Não guarda nada e não chama nada: lê as intenções que já estão no
 * editor (inclusive as que ainda não foram salvas) e a escolha de fallback.
 */
import { useT } from "@/hooks/i18n/useT";
import { Sparkle } from "@/lib/ui/icons";

export interface RamoDoDesenho {
  chave: string;
  /** O nome da intenção, como a pessoa escreveu. */
  intencao: string;
  /** O nome do agente que atende. `null` quando o agente não existe mais. */
  destino: string | null;
}

/** Puro: cada intenção com nome vira um ramo, com o nome do agente dela. */
export function ramosDoRoteador(
  membros: readonly { key: string; intent_name: string; agent_id: string }[],
  agentes: readonly { id: string; name: string }[],
): RamoDoDesenho[] {
  const nomePorId = new Map(agentes.map((a) => [a.id, a.name]));
  return membros
    .filter((m) => m.intent_name.trim().length > 0)
    .map((m) => ({
      chave: m.key,
      intencao: m.intent_name.trim(),
      destino: nomePorId.get(m.agent_id) ?? null,
    }));
}

const CAIXA = "rounded-xl bg-surface px-4 py-3 text-sm font-semibold shadow-sm";

function Ramo({ rotulo, destino }: { rotulo: string; destino: string }) {
  return (
    <li className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-muted-foreground" title={rotulo}>
          {rotulo}
        </p>
        <span aria-hidden className="mt-1 block h-0.5 rounded-full bg-accent-500" />
      </div>
      <span className={`${CAIXA} max-w-[50%] truncate`} title={destino}>
        {destino}
      </span>
    </li>
  );
}

export function DesenhoDoRoteador({
  ramos,
  fallback,
}: {
  ramos: readonly RamoDoDesenho[];
  /** Nome do agente de fallback. `null` quando vale o atendimento padrão. */
  fallback: string | null;
}) {
  const t = useT();
  return (
    <div
      className="flex flex-col gap-3 rounded-xl bg-surface-elevated p-4 md:flex-row md:items-center md:gap-4"
      data-testid="roteador-desenho"
    >
      <div className="flex items-center gap-3 md:shrink-0">
        <span className={CAIXA}>{t("Mensagem chega")}</span>
        <span aria-hidden className="h-0.5 w-6 shrink-0 rounded-full bg-accent-500" />
        <span className={`${CAIXA} flex items-center gap-2`}>
          <Sparkle className="size-5 shrink-0 text-accent-500" aria-hidden />
          {t("Entende o que o cliente quer")}
        </span>
      </div>
      <ul className="flex min-w-0 flex-1 flex-col gap-3">
        {ramos.map((r) => (
          <Ramo key={r.chave} rotulo={r.intencao} destino={r.destino ?? t("Agente removido")} />
        ))}
        <Ramo rotulo={t("outro assunto")} destino={fallback ?? t("Atendimento padrão")} />
      </ul>
    </div>
  );
}
