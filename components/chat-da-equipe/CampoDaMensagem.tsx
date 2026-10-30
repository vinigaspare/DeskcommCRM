"use client";
import { PaperPlaneTilt } from "@/lib/ui/icons";
import { useRef, useState, type KeyboardEvent } from "react";

import { MentionMenu, opcoesDeMencao, resolverMencao, type OpcaoDeMencao } from "@/components/inbox/composer/MentionMenu";
import { Button } from "@/components/ui/button";
import { useUser } from "@/hooks/auth/AuthProvider";
import { useAssignableMembers } from "@/hooks/inbox/useAssignableMembers";
import { useT } from "@/hooks/i18n/useT";
import { embutirMencoes, podarMencoes, type MencaoEscolhida } from "@/lib/notifications/mentions";

interface Props {
  placeholder: string;
  desabilitado?: boolean;
  enviando?: boolean;
  /** Recebe o corpo já com as menções gravadas; devolve se deu certo, para limpar o campo. */
  onEnviar: (corpo: string) => Promise<boolean>;
  /** Na conversa direta, só estas pessoas aparecem no `@`. */
  mencionaveis?: readonly string[];
}

/**
 * Nautilus: o campo do chat da equipe. Enter manda, Shift+Enter quebra linha.
 *
 * A menção é a MESMA da nota interna: `@` abre a lista de colegas, o campo
 * mostra o nome e o id entra no corpo só na hora de mandar (`embutirMencoes`).
 */
export function CampoDaMensagem({ placeholder, desabilitado, enviando, onEnviar, mencionaveis }: Props) {
  const t = useT();
  const eu = useUser();
  const ta = useRef<HTMLTextAreaElement>(null);
  const [texto, setTexto] = useState("");
  const [caret, setCaret] = useState(0);
  const [mencoes, setMencoes] = useState<MencaoEscolhida[]>([]);
  const [dispensada, setDispensada] = useState(false);
  const [indice, setIndice] = useState(0);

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
    if (!legivel || desabilitado || enviando) return;
    const deuCerto = await onEnviar(embutirMencoes(legivel, mencoes));
    if (deuCerto) {
      setTexto("");
      setMencoes([]);
      setCaret(0);
      setDispensada(false);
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
    <div className="relative flex items-end gap-2 border-t border-border bg-background p-3">
      <MentionMenu open={gatilho !== null} opcoes={opcoes} indice={indice} onPick={escolher} />
      <textarea
        ref={ta}
        value={texto}
        rows={2}
        disabled={desabilitado}
        placeholder={placeholder}
        aria-label={placeholder}
        data-testid="campo-do-chat"
        className="max-h-40 min-h-[44px] flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-accent disabled:opacity-60"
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
        disabled={desabilitado || enviando || texto.trim().length === 0}
        onClick={() => void mandar()}
      >
        <PaperPlaneTilt size={18} weight="fill" aria-hidden />
      </Button>
    </div>
  );
}
