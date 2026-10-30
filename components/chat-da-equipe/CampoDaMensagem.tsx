"use client";
import { PaperPlaneTilt, Paperclip, X } from "@/lib/ui/icons";
import { useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";

import {
  MentionMenu,
  opcoesDeMencao,
  resolverMencao,
  type OpcaoDeMencao,
} from "@/components/inbox/composer/MentionMenu";
import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useT } from "@/hooks/i18n/useT";
import { MAX_ANEXOS, TAMANHO_MAXIMO_DO_ANEXO } from "@/lib/chat-da-equipe/regras";
import { embutirMencoes, podarMencoes, type MencaoEscolhida } from "@/lib/notifications/mentions";

interface Props {
  placeholder: string;
  desabilitado?: boolean;
  enviando?: boolean;
  /** Recebe o corpo já com as menções gravadas; devolve se deu certo, para limpar o campo. */
  onEnviar: (corpo: string) => Promise<boolean>;
  /** Na conversa direta, só estas pessoas aparecem no `@`. */
  mencionaveis?: readonly string[];
  /** Manda com arquivo (foto, PDF, qualquer um). Ausente = o clipe não aparece. */
  onEnviarComAnexos?: (corpo: string, arquivos: File[]) => Promise<boolean>;
}

/**
 * Nautilus: o campo do chat da equipe. Enter manda, Shift+Enter quebra linha.
 *
 * A menção é a MESMA da nota interna: `@` abre a lista de colegas, o campo
 * mostra o nome e o id entra no corpo só na hora de mandar (`embutirMencoes`).
 */
export function CampoDaMensagem({
  placeholder,
  desabilitado,
  enviando,
  onEnviar,
  mencionaveis,
  onEnviarComAnexos,
}: Props) {
  const t = useT();
  const eu = useUser();
  const ta = useRef<HTMLTextAreaElement>(null);
  const [texto, setTexto] = useState("");
  const [caret, setCaret] = useState(0);
  const [mencoes, setMencoes] = useState<MencaoEscolhida[]>([]);
  const [dispensada, setDispensada] = useState(false);
  const [indice, setIndice] = useState(0);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const cheio = arquivos.length >= MAX_ANEXOS;
  const entrada = useRef<HTMLInputElement>(null);

  function escolherArquivos(lista: FileList | null) {
    const novos = [...(lista ?? [])];
    const grandes = novos.filter((f) => f.size > TAMANHO_MAXIMO_DO_ANEXO);
    if (grandes.length > 0) toast.error(t("Cada arquivo pode ter até 10 MB."));
    const juntos = [...arquivos, ...novos.filter((f) => f.size <= TAMANHO_MAXIMO_DO_ANEXO)];
    if (juntos.length > MAX_ANEXOS) toast.error(t("No máximo 5 arquivos por mensagem."));
    setArquivos(juntos.slice(0, MAX_ANEXOS));
    if (entrada.current) entrada.current.value = "";
  }

  const gatilho = !dispensada && !desabilitado ? resolverMencao(texto, caret) : null;
  const membros = useAssignableMembers(gatilho !== null);
  const colegas = (membros.data ?? []).filter(
    (m) => m.user_id !== eu.id && (!mencionaveis || mencionaveis.includes(m.user_id)),
  );
  const opcoes = gatilho ? opcoesDeMencao(colegas, gatilho.query, t) : [];
  const opcaoAtual = opcoes[indice] ?? opcoes[0];

  function escolher(opcao: OpcaoDeMencao) {
    const aqui = resolverMencao(texto, caret);
    if (!aqui) return;
    const inserido = `@${opcao.rotulo} `;
    const novo = texto.slice(0, aqui.start) + inserido + texto.slice(caret);
    setTexto(novo);
    setMencoes((atual) => [...atual, { id: opcao.membro.user_id, nome: opcao.rotulo }]);
    const pos = aqui.start + inserido.length;
    setCaret(pos);
    setIndice(0);
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(pos, pos);
    });
  }

  async function mandar() {
    const legivel = texto.trim();
    if ((!legivel && arquivos.length === 0) || desabilitado || enviando) return;
    const corpo = embutirMencoes(legivel, mencoes);
    const deuCerto =
      arquivos.length > 0 && onEnviarComAnexos
        ? await onEnviarComAnexos(corpo, arquivos)
        : await onEnviar(corpo);
    if (deuCerto) {
      setTexto("");
      setMencoes([]);
      setCaret(0);
      setDispensada(false);
      setArquivos([]);
    }
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (gatilho && opcoes.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setIndice((i) => (i + 1) % opcoes.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setIndice((i) => (i - 1 + opcoes.length) % opcoes.length);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && opcaoAtual) {
        e.preventDefault();
        escolher(opcaoAtual);
        return;
      }
    }
    if (gatilho && e.key === "Escape") {
      e.preventDefault();
      setDispensada(true);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void mandar();
    }
  }

  return (
    <div className="relative border-t border-border bg-background p-3">
      {arquivos.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5" aria-label={t("Arquivos para mandar")}>
          {arquivos.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              data-testid="arquivo-escolhido"
              className="inline-flex max-w-[220px] items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs"
            >
              <span className="truncate">{f.name}</span>
              <button
                type="button"
                aria-label={`${t("Tirar")} ${f.name}`}
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setArquivos((atual) => atual.filter((_, j) => j !== i))}
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <MentionMenu open={gatilho !== null} opcoes={opcoes} indice={indice} onPick={escolher} />
        {onEnviarComAnexos && (
          <>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t("Anexar arquivo")}
              disabled={desabilitado || enviando || cheio}
              onClick={() => entrada.current?.click()}
            >
              <Paperclip size={18} aria-hidden />
            </Button>
            <input
              ref={entrada}
              type="file"
              multiple
              className="hidden"
              data-testid="anexo-do-chat"
              onChange={(e) => escolherArquivos(e.target.files)}
            />
          </>
        )}
        <textarea
          ref={ta}
          value={texto}
          rows={2}
          disabled={desabilitado}
          placeholder={placeholder}
          aria-label={placeholder}
          data-testid="campo-do-chat"
          className="max-h-40 min-h-[44px] flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm focus:ring-2 focus:ring-accent focus:outline-hidden disabled:opacity-60"
          onChange={(e) => {
            const novo = e.target.value;
            setTexto(novo);
            setCaret(e.target.selectionStart ?? novo.length);
            setDispensada(false);
            setIndice(0);
            setMencoes((atual) => podarMencoes(novo, atual));
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={aoTeclar}
        />
        <Button
          type="button"
          size="icon"
          aria-label={t("Enviar")}
          disabled={
            desabilitado || enviando || (texto.trim().length === 0 && arquivos.length === 0)
          }
          onClick={() => void mandar()}
        >
          <PaperPlaneTilt size={18} weight="fill" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
