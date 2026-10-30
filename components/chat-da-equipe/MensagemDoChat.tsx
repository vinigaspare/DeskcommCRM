"use client";
import { ChatCircle } from "@/lib/ui/icons";

import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import type { MensagemDoChat as Mensagem } from "@/lib/chat-da-equipe/regras";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { partesDoCorpo } from "@/lib/notifications/mentions";
import { rotuloDoAtendente } from "@/lib/users/rotulo-do-atendente";
import { cn } from "@/lib/utils";

/** Hora se for hoje; dia e hora se não for. */
export function quandoFoi(iso: string, idioma: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  return mesmoDia
    ? d.toLocaleTimeString(idioma, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString(idioma, {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** O corpo com a menção realçada, sem HTML: o nome vem do próprio token. */
export function CorpoDaMensagem({ corpo }: { corpo: string }) {
  const eu = useUser();
  return (
    <p className="text-sm break-words whitespace-pre-wrap text-foreground">
      {partesDoCorpo(corpo).map((parte, i) =>
        parte.mencao ? (
          <span
            key={i}
            className={cn(
              "rounded-sm px-0.5 font-medium",
              parte.mencao.id.toLowerCase() === eu.id.toLowerCase()
                ? "bg-amber-200 text-amber-950 dark:bg-amber-400/30 dark:text-amber-100"
                : "bg-accent-soft text-accent",
            )}
          >
            @{parte.mencao.nome}
          </span>
        ) : (
          <span key={i}>{parte.texto}</span>
        ),
      )}
    </p>
  );
}

interface Props {
  mensagem: Mensagem;
  /** Resumo do fio (só nas mensagens do canal). */
  fio?: { respostas: number; ultima_resposta_em: string | null };
  /** Abre o fio desta mensagem; ausente = já estamos no fio. */
  onAbrirFio?: () => void;
  destacada?: boolean;
  /** A foto de quem escreveu; sem ela, as iniciais. */
  foto?: string | null;
}

export function MensagemDoChat({ mensagem, fio, onAbrirFio, destacada, foto }: Props) {
  const t = useT();
  const idioma = useIdioma();
  return (
    <article
      data-testid="mensagem-do-chat"
      className={cn(
        "group flex gap-2.5 rounded-md px-3 py-2 hover:bg-surface-elevated",
        destacada && "bg-accent-soft/60",
      )}
    >
      <FotoDaPessoa nome={mensagem.autor_nome} url={foto} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <header className="flex items-baseline gap-2">
          <span className="text-sm font-semibold">{rotuloDoAtendente(mensagem.autor_nome, t)}</span>
          <time className="text-xs text-muted-foreground" dateTime={mensagem.created_at}>
            {quandoFoi(mensagem.created_at, idioma)}
          </time>
          {onAbrirFio && (
            <button
              type="button"
              onClick={onAbrirFio}
              className="ml-auto hidden items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground group-hover:flex hover:bg-accent-soft hover:text-accent focus-visible:flex"
            >
              <ChatCircle size={14} aria-hidden />
              {t("Responder")}
            </button>
          )}
        </header>
        <CorpoDaMensagem corpo={mensagem.corpo} />
        {onAbrirFio && fio && fio.respostas > 0 && (
          <button
            type="button"
            onClick={onAbrirFio}
            data-testid="resumo-do-fio"
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            <ChatCircle size={14} aria-hidden />
            {fio.respostas === 1 ? t("1 resposta") : `${fio.respostas} ${t("respostas")}`}
            {fio.ultima_resposta_em && (
              <span className="font-normal text-muted-foreground">
                · {t("última")} {quandoFoi(fio.ultima_resposta_em, idioma)}
              </span>
            )}
          </button>
        )}
      </div>
    </article>
  );
}
