"use client";

import { Fragment } from "react";

import { useT } from "@/hooks/i18n/useT";
import { RESERVA_DA_VARIAVEL } from "@/lib/texto/reserva-da-variavel";
import { cn } from "@/lib/utils";

/**
 * O texto de uma mensagem com as variáveis LEGÍVEIS: `{{primeiro_nome|"tudo bem"}}`
 * vira uma pastilha "Primeiro nome", e `{{contact.name}}` vira "Nome do contato".
 *
 * Só desenho: o texto gravado não muda, e o token cru fica no `title` da
 * pastilha para quem precisa conferir a sintaxe. A regra de quais variáveis
 * existem e como se resolvem continua em `lib/campanhas/renderizador.ts` (e no
 * motor das automações); esta peça só lê o mesmo formato de token. Token que
 * ela não conhece vira pastilha com a própria chave, nunca some.
 *
 * Usada no balão da campanha aberta e no resumo da caixa de mensagem do
 * designer de automações, que mostravam o código como foi digitado.
 */
const TOKEN = new RegExp(
  String.raw`\{\{\s*([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*)\s*${RESERVA_DA_VARIAVEL}\}\}`,
  "g",
);

/** Os nomes das variáveis que a tela conhece. Chave em minúscula. */
const NOME_DA_VARIAVEL: Record<string, string> = {
  nome: "Nome do contato",
  primeiro_nome: "Primeiro nome",
  saudacao: "Saudação",
  "contact.name": "Nome do contato",
  "contato.nome": "Nome do contato",
  "lead.title": "Título do negócio",
};

/** Campo personalizado (`lead.x`, `contato.x`): a chave do campo, sem sublinhado. */
function nomeDoCampo(chave: string): string | null {
  const m = /^(?:lead|contato|contact)\.(.+)$/.exec(chave);
  if (!m) return null;
  return m[1]!.replace(/[._]+/g, " ");
}

type Pedaco = { texto: string } | { chave: string; literal: string };

export function pedacosDoTexto(texto: string): Pedaco[] {
  const pedacos: Pedaco[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(TOKEN)) {
    const inicio = m.index ?? 0;
    if (inicio > ultimo) pedacos.push({ texto: texto.slice(ultimo, inicio) });
    pedacos.push({ chave: m[1]!, literal: m[0] });
    ultimo = inicio + m[0].length;
  }
  if (ultimo < texto.length) pedacos.push({ texto: texto.slice(ultimo) });
  return pedacos;
}

export function TextoComVariaveis({
  texto,
  className,
}: {
  texto: string;
  /** Classes da pastilha, para o fundo contrastar com o de onde ela está. */
  className?: string;
}) {
  const t = useT();
  return (
    <>
      {pedacosDoTexto(texto).map((p, i) => {
        if ("texto" in p) return <Fragment key={i}>{p.texto}</Fragment>;
        const chave = p.chave.toLowerCase();
        const nome = NOME_DA_VARIAVEL[chave]
          ? t(NOME_DA_VARIAVEL[chave]!)
          : (nomeDoCampo(p.chave) ?? p.chave);
        return (
          <span
            key={i}
            title={p.literal}
            data-variavel={p.chave}
            className={cn(
              "inline rounded-md bg-surface px-1.5 py-px font-medium whitespace-nowrap text-accent-700",
              className,
            )}
          >
            {nome}
          </span>
        );
      })}
    </>
  );
}
