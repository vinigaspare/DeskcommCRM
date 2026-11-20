"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";

import {
  MentionMenu,
  opcoesDeMencao,
  resolverMencao,
  type OpcaoDeMencao,
} from "@/components/inbox/composer/MentionMenu";
import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { MAX_ANEXOS, TAMANHO_MAXIMO_DO_ANEXO } from "@/lib/chat-da-equipe/regras";
import { embutirMencoes, podarMencoes, type MencaoEscolhida } from "@/lib/notifications/mentions";
import { PaperPlaneTilt, Paperclip, X } from "@/lib/ui/icons";

import { inserirArroba } from "./_regras";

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
 * Nautilus, base E: a caixa de escrever do chat da equipe, em pílula. Clipe,
 * campo, arroba e o botão redondo de enviar. Enter manda, Shift+Enter quebra
 * linha, e o campo cresce com o texto até o teto.
 *
 * A menção é a MESMA da nota interna: `@` abre a lista de colegas, o campo
 * mostra o nome e o id entra no corpo só na hora de mandar (`embutirMencoes`).
 * O botão do arroba só digita o `@` no lugar do cursor: quem abre a lista é o
 * mesmo gatilho de quem digita.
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

  // A pílula nasce com uma linha e cresce com o texto; o teto é da classe.
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [texto]);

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

  function porOCursorEm(pos: number) {
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(pos, pos);
    });
  }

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
    porOCursorEm(pos);
  }

  function digitarArroba() {
    const depois = inserirArroba(texto, caret);
    setTexto(depois.texto);
    setCaret(depois.cursor);
    setDispensada(false);
    setIndice(0);
    porOCursorEm(depois.cursor);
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
    <div className="shrink-0 md:px-4 md:pt-2 md:pb-4">
      {arquivos.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5" aria-label={t("Arquivos para mandar")}>
          {arquivos.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              data-testid="arquivo-escolhido"
              className="inline-flex max-w-[220px] items-center gap-1.5 rounded-full bg-surface-elevated py-1 pr-2 pl-3 text-[13px] text-foreground max-md:bg-surface max-md:shadow-xs"
            >
              <span className="truncate">{f.name}</span>
              <button
                type="button"
                aria-label={`${t("Tirar")} ${f.name}`}
                className="ds-alvo-44 grid h-5 w-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-neutral-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                onClick={() => setArquivos((atual) => atual.filter((_, j) => j !== i))}
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* A pílula. No cartão do computador ela tem contorno; solta no fundo
          cinza do celular, sombra. As duas coisas não se somam. É ela a
          referência de posição da lista de menção, que abre logo acima. */}
      <div
        data-caixa-de-escrever=""
        className="relative flex items-end gap-1 rounded-2xl bg-surface p-1.5 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-accent-500 max-md:shadow-sm md:border md:border-border-strong lg:p-0.5"
      >
        <MentionMenu open={gatilho !== null} opcoes={opcoes} indice={indice} onPick={escolher} />
        {onEnviarComAnexos && (
          <>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="shrink-0 text-muted-foreground"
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
          rows={1}
          disabled={desabilitado}
          placeholder={placeholder}
          aria-label={placeholder}
          data-testid="campo-do-chat"
          className="max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-base leading-snug text-foreground placeholder:text-muted-foreground focus:outline-hidden disabled:opacity-60 md:text-[15px] lg:min-h-9 lg:py-2"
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
          variant="ghost"
          className="shrink-0 text-muted-foreground"
          aria-label={t("Mencionar alguém")}
          disabled={desabilitado}
          onClick={digitarArroba}
        >
          <span aria-hidden className="text-[15px] leading-none font-medium lg:text-sm">
            @
          </span>
        </Button>
        <Button
          type="button"
          size="icon"
          className="shrink-0"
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
