"use client";
import { QueryClientContext } from "@tanstack/react-query";
import { useContext, useEffect, useRef } from "react";

import { enderecoDoChat } from "@/lib/chat-da-equipe/regras";
import { entregarAviso } from "@/lib/notifications/deliver";
import { textoLegivelDeMencao } from "@/lib/notifications/mentions";
import { useNaoLidasDoChat } from "./useChatDaEquipe";

/**
 * Nautilus: o aviso de quando um colega cita a pessoa no chat da equipe.
 *
 * Sai da mesma consulta do número do menu. A primeira leitura só aprende o que
 * já estava lá (abrir o CRM não dispara aviso de menção antiga); daí em diante,
 * cada menção nova vira um aviso, uma vez. Na conversa direta, toda mensagem
 * nova avisa. Quem já está com aquele canal aberto não recebe: a mensagem está
 * na frente dele.
 */
export function useAvisoDeMencaoDoChat(ativo: boolean): void {
  const { data } = useNaoLidasDoChat(ativo);
  const vistas = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!data) return;
    if (vistas.current === null) {
      vistas.current = new Set(data.mencoes.map((m) => m.id));
      return;
    }
    const canalAberto =
      typeof window !== "undefined" && window.location.pathname === "/app/equipe"
        ? new URLSearchParams(window.location.search).get("canal")
        : null;
    for (const m of data.mencoes) {
      if (vistas.current.has(m.id)) continue;
      vistas.current.add(m.id);
      if (m.canal_id === canalAberto) continue;
      const legivel = textoLegivelDeMencao(m.corpo);
      if (m.direta) {
        entregarAviso({
          category: "mention",
          kind: "mention",
          title: "Nova mensagem direta",
          body: m.autor_nome ? `${m.autor_nome}: ${legivel}` : legivel,
          corpoSemPrevia: m.autor_nome ?? "Mensagem direta",
          tag: `equipe:${m.id}`,
          href: enderecoDoChat(m.canal_id, m.resposta_a ?? null),
        });
        continue;
      }
      entregarAviso({
        category: "mention",
        kind: "mention",
        title: "Você foi mencionado no chat da equipe",
        body: m.autor_nome ? `#${m.canal_nome} · ${m.autor_nome}: ${legivel}` : `#${m.canal_nome}: ${legivel}`,
        corpoSemPrevia: `#${m.canal_nome}`,
        tag: `equipe:${m.id}`,
        href: enderecoDoChat(m.canal_id, m.resposta_a ?? null),
      });
    }
  }, [data]);
}

/**
 * O aviso como peça da casca. A casca também é montada sem React Query (testes
 * do rodapé e do menu): sem cliente de consulta, não há o que vigiar.
 */
export function AvisoDeMencaoDoChat({ ativo }: { ativo: boolean }) {
  if (!useContext(QueryClientContext)) return null;
  return <Vigia ativo={ativo} />;
}

function Vigia({ ativo }: { ativo: boolean }) {
  useAvisoDeMencaoDoChat(ativo);
  return null;
}
