"use client";

import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import {
  agrupaPorPrazo,
  estaAtrasada,
  estaEncerrada,
  type FaixaDePrazo,
  type PrioridadeDaTarefa,
  type Tarefa,
} from "@/lib/tarefas/tipos";
import { Check, DotsThree, Kanban, PencilSimple, Trash, UserCircle } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

interface Props {
  tarefas: Tarefa[];
  podeEditar: boolean;
  aoAlternarConcluida: (tarefa: Tarefa) => Promise<unknown>;
  aoEditar: (tarefa: Tarefa) => void;
  aoApagar: (tarefa: Tarefa) => Promise<unknown>;
  /**
   * Mostrar de qual negócio é cada tarefa, com o atalho para ele. A tela de
   * Tarefas mostra; o dossiê não — lá dentro todas são do mesmo negócio, e
   * repetir o nome dele em cada linha só tomaria espaço.
   */
  mostrarNegocio?: boolean;
  /**
   * `painel` (padrão) é a lista dentro do dossiê do negócio e do painel da
   * conversa: linhas soltas, sem cartão, porque o cartão é de quem a hospeda.
   * `tela` é a tela de Tarefas (base E): um cartão com os grupos dentro e as
   * colunas lado a lado quando há largura; estreita, cada tarefa é um cartão.
   * A largura medida é a da própria lista (container query), não a da janela.
   */
  desenho?: "painel" | "tela";
}

/** A cor é do TEMA, nunca um hex. A média é o padrão e não ganha selo. */
const SELO_DA_PRIORIDADE: Record<PrioridadeDaTarefa, "neutral" | "warning" | "error" | null> = {
  low: "neutral",
  medium: null,
  high: "warning",
  urgent: "error",
};

const UM_DIA_MS = 86_400_000;

/** Quantos dias inteiros de calendário o prazo ficou para trás. Zero = venceu hoje. */
export function diasDeAtraso(prazo: string, agora: Date = new Date()): number {
  const d = new Date(prazo);
  const diaDoPrazo = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  return Math.max(0, Math.round((hoje - diaDoPrazo) / UM_DIA_MS));
}

function Linha({
  tarefa,
  podeEditar,
  aoAlternarConcluida,
  aoEditar,
  aoApagar,
  mostrarNegocio,
  nomeDoResponsavel,
  faixa,
  tela,
}: {
  tarefa: Tarefa;
  podeEditar: boolean;
  aoAlternarConcluida: (t: Tarefa) => Promise<unknown>;
  aoEditar: (t: Tarefa) => void;
  aoApagar: (t: Tarefa) => Promise<unknown>;
  mostrarNegocio: boolean;
  /** Já resolvido por quem monta a lista; `null` = sem responsável conhecido. */
  nomeDoResponsavel: string | null;
  faixa: FaixaDePrazo;
  tela: boolean;
}) {
  const t = useT();
  const tag = useTagDeIdioma();
  const [ocupada, setOcupada] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  const encerrada = estaEncerrada(tarefa);
  const atrasada = estaAtrasada(tarefa);

  const rotuloDaPrioridade: Record<PrioridadeDaTarefa, string> = {
    low: t("Baixa"),
    medium: t("Média"),
    high: t("Alta"),
    urgent: t("Urgente"),
  };
  const seloDaPrioridade = SELO_DA_PRIORIDADE[tarefa.priority];

  async function comBloqueio(acao: () => Promise<unknown>) {
    setOcupada(true);
    try {
      await acao();
    } finally {
      setOcupada(false);
    }
  }

  // O que a pílula da direita diz: há quantos dias atrasou, a hora de hoje ou
  // o dia e a hora. A data segue o idioma de quem lê.
  function textoDoPrazo(): string {
    if (!tarefa.due_date) return t("Sem prazo");
    const prazo = new Date(tarefa.due_date);
    const hora = prazo.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit" });
    if (atrasada) {
      const dias = diasDeAtraso(tarefa.due_date);
      // Dentro da faixa "Atrasadas" o título do grupo já diz o estado: a linha
      // diz só há quanto tempo ("há 5 dias"), sem repetir "atrasada" sete vezes.
      if (faixa === "atrasada" && dias === 1) return t("há 1 dia");
      if (faixa === "atrasada" && dias > 1) return t("há {n} dias").replace("{n}", String(dias));
      if (dias === 1) return t("atrasada 1 dia");
      if (dias > 1) return t("atrasada {n} dias").replace("{n}", String(dias));
      return hora;
    }
    if (faixa === "hoje") return hora;
    return prazo.toLocaleString(tag, {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const prazo = textoDoPrazo();
  // Vermelho só na faixa "Atrasadas": a tarefa de hoje cuja hora já passou
  // continua em "Hoje", e ali o desenho aprovado mostra a hora em cinza
  // (revisão de 18/11/2026). Pintar a hora também repetia o aviso da faixa.
  //
  // Revisão de 19/11/2026: na faixa "Atrasadas" o prazo é TEXTO vermelho, sem
  // pílula. A faixa já tem o selo vermelho com a contagem; uma pílula vermelha
  // por linha fazia oito manchas da mesma cor dizendo a mesma coisa.
  const classeDoPrazo = cn(
    "shrink-0 text-[13px] font-medium leading-none tabular-nums",
    atrasada && faixa === "atrasada"
      ? "text-error-fg"
      : "rounded-full bg-surface-elevated px-2.5 py-1 text-foreground",
  );

  return (
    <div
      className={cn(
        "group flex items-center gap-3 transition-colors",
        tela
          ? "rounded-xl bg-surface px-4 py-3 shadow-sm @3xl:rounded-lg @3xl:px-2 @3xl:py-2.5 @3xl:shadow-none @3xl:hover:bg-surface-elevated/60"
          : "rounded-lg px-3 py-2.5 hover:bg-surface-elevated/60",
        encerrada && "opacity-60",
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={encerrada}
        aria-label={encerrada ? t("Reabrir a tarefa") : t("Marcar como concluída")}
        disabled={ocupada || !podeEditar}
        onClick={() => comBloqueio(() => aoAlternarConcluida(tarefa))}
        className={cn(
          // O `before` estende a área de toque a 44px sem crescer o desenho de 20px.
          "relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors pointer-coarse:before:absolute pointer-coarse:before:-inset-3 pointer-coarse:before:content-['']",
          encerrada
            ? "border-accent bg-accent text-accent-foreground"
            : "border-neutral-400 hover:border-accent-500",
        )}
      >
        {encerrada ? <Check size={12} weight="bold" aria-hidden /> : null}
      </button>

      <div
        className={cn(
          "min-w-0 flex-1",
          tela &&
            "@3xl:grid @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)] @3xl:items-center @3xl:gap-4",
        )}
      >
        <div className="min-w-0">
          <p
            className={cn(
              tela
                ? // No computador, 14px seminegrito como o nome na lista de
                  // Contatos; 16px negrito era corpo de texto em título de linha.
                  "text-base leading-snug font-bold text-foreground lg:text-sm lg:font-semibold"
                : "text-[15px] leading-snug font-semibold text-foreground lg:text-sm",
              encerrada && "font-medium text-muted-foreground line-through",
            )}
          >
            {tarefa.title}
          </p>
          {tarefa.description ? (
            <p className="mt-0.5 truncate text-[13px] leading-snug text-muted-foreground">
              {tarefa.description}
            </p>
          ) : null}
          {seloDaPrioridade ? (
            <Badge variant={seloDaPrioridade} className="mt-1">
              {rotuloDaPrioridade[tarefa.priority]}
            </Badge>
          ) : null}
        </div>

        {/* Estreita, o negócio e a pessoa dividem uma linha embaixo do título;
            larga, cada um ocupa a sua coluna (a caixa some com `contents`). */}
        <div
          className={cn(
            "mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px]",
            tela && "@3xl:mt-0 @3xl:contents",
          )}
        >
          <span className={cn(classeDoPrazo, tela && "@3xl:hidden")}>{prazo}</span>
          <div className="max-w-full min-w-0 empty:hidden @3xl:empty:block">
            {mostrarNegocio && tarefa.lead ? (
              <Link
                href={`/app/leads/${tarefa.lead.id}`}
                // `ds-alvo-44`: o link tinha 20px de altura no celular; a área
                // de toque cresce a 44px sem mudar o desenho.
                className="ds-alvo-44 flex max-w-[16rem] min-w-0 items-center gap-1.5 text-accent hover:underline @3xl:max-w-none"
                title={tarefa.lead.title}
              >
                <Kanban size={14} aria-hidden className="shrink-0" />
                <span className="truncate">{tarefa.lead.title}</span>
              </Link>
            ) : null}
          </div>
          <div className="max-w-full min-w-0 empty:hidden @3xl:empty:block">
            {nomeDoResponsavel ? (
              <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <UserCircle size={16} aria-hidden className="shrink-0" />
                <span className="truncate">{nomeDoResponsavel}</span>
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Larga, a pílula do prazo fecha a linha, como no desenho. Estreita (e
          nos painéis), ela desce para junto do negócio e da pessoa: ao lado do
          lápis e da lixeira de 44px não sobraria largura para o título. */}
      {tela ? <span className={cn(classeDoPrazo, "hidden @3xl:inline-flex")}>{prazo}</span> : null}

      {podeEditar && tela ? (
        // Na tela de Tarefas, editar e apagar moram num menu "…" (revisão de
        // 18/11/2026): o lápis e a lixeira de 44px tomavam 40% do cartão no
        // celular e quebravam o título em duas linhas; o desenho não tem os dois.
        // Apagar segue pedindo o segundo toque, agora dentro do menu.
        <DropdownMenu onOpenChange={(aberto) => !aberto && setConfirmando(false)}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 text-muted-foreground transition-opacity focus-visible:opacity-100 data-[state=open]:opacity-100 md:h-8 md:w-8 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
              aria-label={t("Ações da tarefa")}
            >
              <DotsThree size={18} weight="bold" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => aoEditar(tarefa)}>
              <PencilSimple size={16} aria-hidden className="mr-2" />
              {t("Editar a tarefa")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={ocupada}
              className="text-error-fg focus:text-error-fg"
              onSelect={(e) => {
                if (!confirmando) {
                  // O primeiro toque só arma: o menu fica aberto e o item
                  // passa a dizer "Confirmar".
                  e.preventDefault();
                  setConfirmando(true);
                  return;
                }
                void comBloqueio(() => aoApagar(tarefa));
              }}
            >
              <Trash size={16} aria-hidden className="mr-2" />
              {confirmando ? t("Confirmar") : t("Apagar a tarefa")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {podeEditar && !tela ? (
        // Escondidas até o hover SÓ onde existe hover: no toque elas ficavam
        // invisíveis. Mesma regra de `components/kanban/KanbanCardActions.tsx`.
        <div className="flex shrink-0 items-center gap-1 transition-opacity focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100">
          <Button
            variant="ghost"
            size="icon"
            className="md:h-7 md:w-7"
            aria-label={t("Editar a tarefa")}
            onClick={() => aoEditar(tarefa)}
          >
            <PencilSimple size={14} aria-hidden />
          </Button>
          {/*
            Confirmação em DOIS TOQUES no lugar de `confirm()`, que era o do
            original: `window.confirm` é bloqueado em iframe, ignora o tema e
            não passa por `t()` — o texto sai no idioma do navegador, não no da
            organização.
          */}
          {confirmando ? (
            <Button
              variant="destructive"
              size="sm"
              className="px-2 text-[11px] md:h-7"
              disabled={ocupada}
              onClick={() => comBloqueio(() => aoApagar(tarefa))}
            >
              {t("Confirmar")}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className="md:h-7 md:w-7"
              aria-label={t("Apagar a tarefa")}
              onClick={() => setConfirmando(true)}
              onBlur={() => setConfirmando(false)}
            >
              <Trash size={14} aria-hidden />
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ListaDeTarefas({
  tarefas,
  podeEditar,
  aoAlternarConcluida,
  aoEditar,
  aoApagar,
  mostrarNegocio = true,
  desenho = "painel",
}: Props) {
  const t = useT();
  const usuario = useUser();
  const grupos = agrupaPorPrazo(tarefas);
  const tela = desenho === "tela";
  // Os nomes vêm da lista de responsáveis, que é `agent`+ na rota: para quem só
  // lê, a consulta nem sai e a linha fica sem o nome — nunca com um id cru.
  const membros = useAssignableMembers(podeEditar);
  const nomes = new Map((membros.data ?? []).map((m) => [m.user_id, m.full_name]));

  function nomeDoResponsavel(tarefa: Tarefa): string | null {
    if (!tarefa.assigned_to) return null;
    if (tarefa.assigned_to === usuario.id) return t("Eu");
    return nomes.get(tarefa.assigned_to) ?? null;
  }

  const rotuloDaFaixa: Record<FaixaDePrazo, string> = {
    atrasada: t("Atrasadas"),
    hoje: t("Hoje"),
    esta_semana: t("Esta semana"),
    mais_tarde: t("Mais tarde"),
    sem_prazo: t("Sem prazo"),
    encerrada: t("Encerradas"),
  };

  if (grupos.length === 0) {
    return (
      <div className="rounded-xl bg-surface-elevated/60 px-4 py-8 text-center">
        <p className="text-[15px] font-semibold lg:text-sm">{t("Nenhuma tarefa por aqui")}</p>
        <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
          {t("Enquanto isto estiver vazio, o que foi combinado vive só na memória de alguém.")}
        </p>
      </div>
    );
  }

  return (
    <div className={cn(tela && "@container")}>
      <div
        className={cn(
          tela
            ? "space-y-5 @3xl:space-y-0 @3xl:divide-y @3xl:divide-border @3xl:rounded-xl @3xl:bg-surface @3xl:px-4 @3xl:shadow-sm"
            : "space-y-4",
        )}
      >
        {grupos.map((grupo) => (
          <section key={grupo.faixa} className={cn(tela && "@3xl:py-4")}>
            <h3
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-3 py-1 text-[15px] leading-snug font-semibold lg:text-sm",
                grupo.faixa === "atrasada"
                  ? "bg-error-bg text-error-fg"
                  : "bg-surface-elevated text-foreground",
                !tela && "ml-3 text-[13px]",
                // Estreita, o nome da faixa é texto e não pílula, como o desenho
                // do celular ("Atrasadas 2" em vermelho, "Hoje 4" em preto).
                tela && "@max-3xl:bg-transparent @max-3xl:px-1",
              )}
            >
              {rotuloDaFaixa[grupo.faixa]}
              <span className="font-medium tabular-nums">{grupo.tarefas.length}</span>
            </h3>
            <div className={cn("mt-2", tela ? "space-y-2 @3xl:space-y-0" : "space-y-0.5")}>
              {grupo.tarefas.map((tarefa) => (
                <Linha
                  key={tarefa.id}
                  tarefa={tarefa}
                  podeEditar={podeEditar}
                  aoAlternarConcluida={aoAlternarConcluida}
                  aoEditar={aoEditar}
                  aoApagar={aoApagar}
                  mostrarNegocio={mostrarNegocio}
                  nomeDoResponsavel={nomeDoResponsavel(tarefa)}
                  faixa={grupo.faixa}
                  tela={tela}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
