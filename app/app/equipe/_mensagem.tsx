"use client";
import { useState } from "react";

import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import {
  enderecoDoAnexo,
  type AnexoNaTela,
  type MensagemDoChat as Mensagem,
} from "@/lib/chat-da-equipe/regras";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { embutirMencoes, partesDoCorpo, textoLegivelDeMencao } from "@/lib/notifications/mentions";
import { ChatCircle, DownloadSimple, FileText, PencilSimple, Trash } from "@/lib/ui/icons";
import { rotuloDoAtendente } from "@/lib/users/rotulo-do-atendente";
import { cn } from "@/lib/utils";

import { quandoFoi, tamanhoLegivel } from "./_regras";

/**
 * Nautilus, base E: uma mensagem do chat da equipe.
 *
 * No computador é uma linha (foto, nome, hora e texto) com um fio embaixo,
 * dentro do cartão da conversa. No celular cada mensagem é um cartão branco, com
 * a foto e o nome em cima e o texto na largura inteira. O DOM é um só: quem
 * muda o arranjo é a grade.
 */

/** O corpo com a menção em pílula, sem HTML: o nome vem do próprio token. */
export function CorpoDaMensagem({ corpo }: { corpo: string }) {
  const eu = useUser();
  return (
    <p className="text-base leading-[1.45] break-words whitespace-pre-wrap text-foreground md:text-[15px]">
      {partesDoCorpo(corpo).map((parte, i) =>
        parte.mencao ? (
          <span
            key={i}
            data-mencao=""
            className={cn(
              "rounded-full px-2 py-0.5 font-medium",
              // Quem foi chamado vê a própria menção em âmbar; as outras, no azul claro.
              parte.mencao.id.toLowerCase() === eu.id.toLowerCase()
                ? "bg-warning-bg text-warning-fg"
                : "bg-accent-soft text-accent-700",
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
  /** Grava o texto novo; devolve se deu certo. Ausente = quem vê não edita. */
  onEditar?: (corpo: string) => Promise<boolean>;
  /** Apaga a mensagem. Ausente = quem vê não apaga. */
  onApagar?: () => Promise<void>;
}

/** Ação pequena da linha: aparece com o cursor em cima, com o foco, e sempre no toque. */
const ACAO =
  "ds-alvo-44 inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors duration-fast hover:bg-accent-soft hover:text-accent-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden pointer-coarse:h-9 pointer-coarse:min-w-9 pointer-coarse:justify-center";

export function MensagemDoChat({
  mensagem,
  fio,
  onAbrirFio,
  destacada,
  foto,
  onEditar,
  onApagar,
}: Props) {
  const t = useT();
  const idioma = useIdioma();
  const [editando, setEditando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const apagada = !!mensagem.apagada_em;
  const anexos = mensagem.anexos ?? [];
  return (
    <article
      data-testid="mensagem-do-chat"
      className={cn(
        "group grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1",
        "max-md:rounded-xl max-md:bg-surface max-md:p-4 max-md:shadow-sm",
        "md:border-b md:border-border md:px-5 md:py-3.5 md:last:border-b-0 md:hover:bg-surface-elevated/50",
        destacada && "max-md:ring-2 max-md:ring-accent-500 md:bg-accent-50",
      )}
    >
      <FotoDaPessoa
        nome={mensagem.autor_nome}
        url={foto}
        className="h-10 w-10 md:row-span-2 md:mt-0.5"
      />
      <header className="flex min-w-0 items-baseline gap-2 max-md:self-center">
        <span className="truncate text-[15px] font-semibold text-foreground lg:text-sm">
          {rotuloDoAtendente(mensagem.autor_nome, t)}
        </span>
        <time
          className="shrink-0 text-[13px] text-muted-foreground tabular-nums"
          dateTime={mensagem.created_at}
        >
          {quandoFoi(mensagem.created_at, idioma)}
        </time>
        {mensagem.editada_em && !apagada && (
          <span className="shrink-0 text-xs text-muted-foreground" data-testid="mensagem-editada">
            ({t("editada")})
          </span>
        )}
        {!apagada && !editando && !confirmando && (
          <span className="ml-auto hidden shrink-0 gap-0.5 self-center group-focus-within:flex group-hover:flex pointer-coarse:flex">
            {onAbrirFio && (
              <button type="button" onClick={onAbrirFio} className={ACAO}>
                <ChatCircle size={14} aria-hidden />
                <span className="max-md:sr-only">{t("Responder")}</span>
              </button>
            )}
            {onEditar && (
              <button
                type="button"
                onClick={() => setEditando(true)}
                className={ACAO}
                aria-label={t("Editar")}
              >
                <PencilSimple size={14} aria-hidden />
              </button>
            )}
            {onApagar && (
              <button
                type="button"
                onClick={() => setConfirmando(true)}
                className={ACAO}
                aria-label={t("Apagar")}
              >
                <Trash size={14} aria-hidden />
              </button>
            )}
          </span>
        )}
      </header>
      <div className="min-w-0 max-md:col-span-2 max-md:mt-1 md:col-start-2">
        {apagada ? (
          <p
            className="text-[15px] text-muted-foreground italic lg:text-sm"
            data-testid="mensagem-apagada"
          >
            {t("Mensagem apagada")}
          </p>
        ) : editando && onEditar ? (
          <EdicaoDaMensagem
            corpo={mensagem.corpo}
            onCancelar={() => setEditando(false)}
            onSalvar={async (novo) => {
              if (await onEditar(novo)) setEditando(false);
            }}
          />
        ) : (
          mensagem.corpo && <CorpoDaMensagem corpo={mensagem.corpo} />
        )}
        {confirmando && onApagar && (
          <div
            className="mt-2 flex flex-wrap items-center gap-2 text-[13px]"
            role="alertdialog"
            aria-label={t("Apagar esta mensagem?")}
          >
            <span className="text-muted-foreground">{t("Apagar esta mensagem?")}</span>
            <Button
              size="sm"
              variant="destructive"
              onClick={async () => {
                await onApagar();
                setConfirmando(false);
              }}
            >
              {t("Apagar")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmando(false)}>
              {t("Cancelar")}
            </Button>
          </div>
        )}
        {!apagada && anexos.length > 0 && (
          <AnexosDaMensagem mensagemId={mensagem.id} anexos={anexos} />
        )}
        {onAbrirFio && fio && fio.respostas > 0 && (
          <button
            type="button"
            onClick={onAbrirFio}
            data-testid="resumo-do-fio"
            className="ds-alvo-44 mt-1.5 inline-flex items-center gap-1 rounded-sm text-left text-[13px] font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden max-md:mt-3 max-md:flex max-md:w-full max-md:border-t max-md:border-border max-md:pt-3 max-md:text-[15px]"
          >
            {fio.respostas === 1 ? t("1 resposta") : `${fio.respostas} ${t("respostas")}`}
            {fio.ultima_resposta_em && (
              <span className="font-normal">
                · {t("última")} {quandoFoi(fio.ultima_resposta_em, idioma)}
              </span>
            )}
          </button>
        )}
      </div>
    </article>
  );
}

/**
 * Editar no lugar. O campo mostra o texto legível (`@Ana`, não o token) e, ao
 * salvar, as menções que continuam no texto voltam a ser gravadas com o id.
 * Enter salva, Shift+Enter quebra linha, Esc cancela.
 */
function EdicaoDaMensagem({
  corpo,
  onSalvar,
  onCancelar,
}: {
  corpo: string;
  onSalvar: (corpo: string) => Promise<void>;
  onCancelar: () => void;
}) {
  const t = useT();
  const mencoes = partesDoCorpo(corpo)
    .map((p) => p.mencao)
    .filter((m): m is NonNullable<typeof m> => !!m);
  const [texto, setTexto] = useState(textoLegivelDeMencao(corpo));
  const [salvando, setSalvando] = useState(false);
  async function salvar() {
    if (salvando) return;
    setSalvando(true);
    try {
      await onSalvar(embutirMencoes(texto.trim(), mencoes));
    } finally {
      setSalvando(false);
    }
  }
  return (
    <div className="mt-1 space-y-2">
      <textarea
        value={texto}
        autoFocus
        rows={2}
        aria-label={t("Editar mensagem")}
        data-testid="edicao-do-chat"
        className="w-full resize-none rounded-md border border-border-strong bg-surface px-3 py-2 text-base focus:ring-2 focus:ring-accent-500 focus:outline-hidden md:text-[15px]"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancelar();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void salvar();
          }
        }}
      />
      <div className="flex gap-2">
        <Button size="sm" carregando={salvando} onClick={() => void salvar()}>
          {t("Salvar")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancelar}>
          {t("Cancelar")}
        </Button>
      </div>
    </div>
  );
}

/** O bloco do anexo: miniatura e nome (a imagem abre grande); arquivo comum baixa. */
const BLOCO_DO_ANEXO =
  "flex max-w-full items-center overflow-hidden rounded-lg border border-border bg-surface text-left text-[13px] text-foreground transition-colors duration-fast hover:bg-surface-elevated/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:max-w-sm";

function AnexosDaMensagem({ mensagemId, anexos }: { mensagemId: string; anexos: AnexoNaTela[] }) {
  const t = useT();
  const [aberta, setAberta] = useState<number | null>(null);
  const imagemAberta = aberta !== null ? anexos[aberta] : null;
  return (
    <div className="mt-2 flex flex-wrap items-start gap-2">
      {anexos.map((a, i) =>
        a.imagem ? (
          <button
            key={i}
            type="button"
            onClick={() => setAberta(i)}
            className={BLOCO_DO_ANEXO}
            aria-label={`${t("Abrir imagem")} ${a.nome}`}
            data-testid="anexo-imagem"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- rota autenticada do próprio app */}
            <img
              src={enderecoDoAnexo(mensagemId, i)}
              alt={a.nome}
              className="h-20 w-28 shrink-0 bg-surface-elevated object-cover"
              loading="lazy"
            />
            <span className="min-w-0 truncate px-4">{a.nome}</span>
          </button>
        ) : (
          <a
            key={i}
            href={enderecoDoAnexo(mensagemId, i)}
            download={a.nome}
            data-testid="anexo-arquivo"
            className={cn(BLOCO_DO_ANEXO, "gap-3 py-2 pr-3 pl-2")}
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-surface-elevated text-muted-foreground">
              <FileText size={18} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{a.nome}</span>
              <span className="block text-xs text-muted-foreground tabular-nums">
                {tamanhoLegivel(a.tamanho)}
              </span>
            </span>
            <DownloadSimple size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          </a>
        ),
      )}
      <Dialog open={imagemAberta !== null} onOpenChange={(v) => !v && setAberta(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate">{imagemAberta?.nome}</DialogTitle>
          </DialogHeader>
          {imagemAberta && aberta !== null && (
            <div className="space-y-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- rota autenticada do próprio app */}
              <img
                src={enderecoDoAnexo(mensagemId, aberta)}
                alt={imagemAberta.nome}
                className="mx-auto max-h-[70vh] w-auto rounded-md object-contain"
              />
              <a
                href={enderecoDoAnexo(mensagemId, aberta)}
                download={imagemAberta.nome}
                className="inline-flex items-center gap-1 text-sm text-accent hover:underline"
              >
                <DownloadSimple size={16} aria-hidden />
                {t("Baixar")}
              </a>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
