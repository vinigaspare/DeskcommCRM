"use client";

import { format } from "date-fns";

import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { diaLocalISO, partesNoFuso } from "@/lib/agenda/fuso";
import { cn } from "@/lib/utils";

import { AvatarDaPessoa } from "./AvatarDaPessoa";
import { segundaLinha } from "./segunda-linha";
import type { Agendamento, Pessoa } from "./tipos";

function hora(instante: string, fuso: string): string {
  const p = partesNoFuso(new Date(instante), fuso);
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${dois(p.hora)}:${dois(p.minuto)}`;
}

/**
 * O DIA EM LISTA, PARA O CELULAR (base E, Etapa 7).
 *
 * No desenho aprovado o celular lê o dia como lista: hora em pílula, quem será
 * atendido, o tipo embaixo e quem atende à direita. A grade continua logo
 * abaixo, porque é nela que se toca num horário vazio para marcar.
 *
 * Só o que está de pé e é nosso: cancelado fica no histórico, e ocupação do
 * Google não abre nada, então não vira linha tocável.
 */
export function ListaDoDia({
  dia,
  fuso,
  agendamentos,
  pessoas,
  onAbrir,
  className,
}: {
  /** A data de calendário que a grade mostra (a âncora da visão de dia). */
  dia: Date;
  fuso: string;
  agendamentos: Agendamento[];
  pessoas: Pessoa[];
  onAbrir?: (id: string) => void;
  className?: string;
}) {
  const t = useT();
  const chave = format(dia, "yyyy-MM-dd");
  const doDia = agendamentos
    .filter(
      (a) =>
        a.origem !== "google_sync" &&
        a.situacao !== "cancelled" &&
        diaLocalISO(new Date(a.comeca), fuso) === chave,
    )
    .sort((a, b) => new Date(a.comeca).getTime() - new Date(b.comeca).getTime());

  return (
    <Card data-testid="lista-do-dia" className={cn("overflow-hidden", className)}>
      <h3 className="sr-only">{t("Horários do dia")}</h3>
      {doDia.length === 0 ? (
        <p data-testid="lista-do-dia-vazia" className="p-5 text-sm text-muted-foreground">
          {t("Nada marcado neste dia.")}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {doDia.map((a) => {
            const pessoa = pessoas.find((p) => p.id === a.responsavelId);
            const conteudo = (
              <>
                <span className="shrink-0 rounded-full bg-neutro-bg px-2.5 py-1 text-[13px] font-semibold text-foreground tabular-nums">
                  {hora(a.comeca, fuso)}
                </span>
                <span className="min-w-0 flex-1">
                  {/* Nome e tipo são dado do operador: saem como foram escritos. */}
                  <span className="block truncate text-[15px] font-semibold text-foreground lg:text-sm">
                    {a.quemSeraAtendido ?? a.titulo}
                  </span>
                  {/* Embaixo, o tipo (base E), sem repetir o nome de cima. Até duas
                      linhas: em uma, "Aguardando confirmação" cortava no celular. */}
                  <span className="line-clamp-2 block text-[13px] text-muted-foreground">
                    {segundaLinha(a)}
                    {a.situacao === "pending" ? (
                      <span className="text-warning-fg">
                        {segundaLinha(a) ? " · " : ""}
                        {t("Aguardando confirmação")}
                      </span>
                    ) : null}
                  </span>
                </span>
                {pessoa && <AvatarDaPessoa pessoa={pessoa} />}
              </>
            );
            return (
              <li key={a.id}>
                {onAbrir ? (
                  <button
                    type="button"
                    data-testid={`item-do-dia-${a.id}`}
                    onClick={() => onAbrir(a.id)}
                    className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-elevated focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset"
                  >
                    {conteudo}
                  </button>
                ) : (
                  <div
                    data-testid={`item-do-dia-${a.id}`}
                    className="flex min-h-14 items-center gap-3 px-4 py-3"
                  >
                    {conteudo}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
