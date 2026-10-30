"use client";
import { useState } from "react";

import { ChatCircle, DownloadSimple, FileText, PencilSimple, Trash } from "@/lib/ui/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { FotoDaPessoa } from "@/components/equipe/FotoDaPessoa";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import {
  enderecoDoAnexo,
  type AnexoNaTela,
  type MensagemDoChat as Mensagem,
} from "@/lib/chat-da-equipe/regras";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { embutirMencoes, partesDoCorpo, textoLegivelDeMencao } from "@/lib/notifications/mentions";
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
  /** Grava o texto novo; devolve se deu certo. Ausente = quem vê não edita. */
  onEditar?: (corpo: string) => Promise<boolean>;
  /** Apaga a mensagem. Ausente = quem vê não apaga. */
  onApagar?: () => Promise<void>;
}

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
  const acao =
    "items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent-soft hover:text-accent";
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
          {mensagem.editada_em && !apagada && (
            <span className="text-xs text-muted-foreground" data-testid="mensagem-editada">
              ({t("editada")})
            </span>
          )}
          {!apagada && !editando && !confirmando && (
            <span className="ml-auto hidden gap-0.5 group-focus-within:flex group-hover:flex">
              {onAbrirFio && (
                <button type="button" onClick={onAbrirFio} className={cn("flex", acao)}>
                  <ChatCircle size={14} aria-hidden />
                  {t("Responder")}
                </button>
              )}
              {onEditar && (
                <button
                  type="button"
                  onClick={() => setEditando(true)}
                  className={cn("flex", acao)}
                  aria-label={t("Editar")}
                >
                  <PencilSimple size={14} aria-hidden />
                </button>
              )}
              {onApagar && (
                <button
                  type="button"
                  onClick={() => setConfirmando(true)}
                  className={cn("flex", acao)}
                  aria-label={t("Apagar")}
                >
                  <Trash size={14} aria-hidden />
                </button>
              )}
            </span>
          )}
        </header>
        {apagada ? (
          <p className="text-sm text-muted-foreground italic" data-testid="mensagem-apagada">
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
            className="mt-1 flex items-center gap-2 text-xs"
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
    <div className="mt-1 space-y-1">
      <textarea
        value={texto}
        autoFocus
        rows={2}
        aria-label={t("Editar mensagem")}
        data-testid="edicao-do-chat"
        className="w-full resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm focus:ring-2 focus:ring-accent focus:outline-hidden"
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
        <Button size="sm" disabled={salvando} onClick={() => void salvar()}>
          {t("Salvar")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancelar}>
          {t("Cancelar")}
        </Button>
      </div>
    </div>
  );
}

function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

/** Imagem em miniatura (abre grande); PDF e arquivo comum como link de download. */
function AnexosDaMensagem({ mensagemId, anexos }: { mensagemId: string; anexos: AnexoNaTela[] }) {
  const t = useT();
  const [aberta, setAberta] = useState<number | null>(null);
  const imagemAberta = aberta !== null ? anexos[aberta] : null;
  return (
    <div className="mt-1.5 flex flex-wrap items-start gap-2">
      {anexos.map((a, i) =>
        a.imagem ? (
          <button
            key={i}
            type="button"
            onClick={() => setAberta(i)}
            className="overflow-hidden rounded-md border border-border"
            aria-label={`${t("Abrir imagem")} ${a.nome}`}
            data-testid="anexo-imagem"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- rota autenticada do próprio app */}
            <img
              src={enderecoDoAnexo(mensagemId, i)}
              alt={a.nome}
              className="h-32 max-w-[220px] object-cover"
              loading="lazy"
            />
          </button>
        ) : (
          <a
            key={i}
            href={enderecoDoAnexo(mensagemId, i)}
            download={a.nome}
            data-testid="anexo-arquivo"
            className="inline-flex max-w-[260px] items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-surface-elevated"
          >
            <FileText size={16} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="truncate">{a.nome}</span>
            <span className="shrink-0 text-muted-foreground">{tamanhoLegivel(a.tamanho)}</span>
            <DownloadSimple size={14} aria-hidden className="shrink-0 text-muted-foreground" />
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
