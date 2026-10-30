"use client";
/**
 * NAUTILUS: O EDITOR DA CAMPANHA DE E-MAIL — assunto, pré-cabeçalho e corpo.
 *
 * Duas abas: "Editor" (texto com a marcação curta de `lib/email-marketing/
 * conteudo.ts`, que a barra escreve por quem não sabe a sintaxe) e "Colar HTML"
 * (o HTML feito em outra ferramenta). A prévia ao lado é o MESMO `montarEmail`
 * que o envio usa, com um contato de exemplo: o que se vê é o que sai.
 */
import { useMemo, useRef } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { DESCRICAO_DA_VARIAVEL, VARIAVEIS_DA_CAMPANHA } from "@/lib/campanhas/renderizador";
import { montarEmail, type FormatoDeEmail } from "@/lib/email-marketing/conteudo";
import { cn } from "@/lib/utils";

export interface ConteudoDoEmail {
  formato: FormatoDeEmail;
  assunto: string;
  preCabecalho: string;
  texto: string;
  html: string;
}

export const CONTEUDO_VAZIO: ConteudoDoEmail = { formato: "simples", assunto: "", preCabecalho: "", texto: "", html: "" };

export function conteudoPronto(c: ConteudoDoEmail): boolean {
  return c.assunto.trim() !== "" && (c.formato === "html" ? c.html.trim() : c.texto.trim()) !== "";
}

export function EditorDeEmail({
  valor,
  onChange,
  nomeDaEmpresa,
}: {
  valor: ConteudoDoEmail;
  onChange: (c: ConteudoDoEmail) => void;
  nomeDaEmpresa: string;
}) {
  const t = useT();
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const muda = (parcial: Partial<ConteudoDoEmail>) => onChange({ ...valor, ...parcial });

  /** Põe a marcação no cursor (ou em volta do que está selecionado). */
  function inserir(antes: string, depois = "", padrao = "") {
    const el = areaRef.current;
    const campo = valor.formato === "html" ? "html" : "texto";
    const atual = valor[campo];
    const ini = el?.selectionStart ?? atual.length;
    const fim = el?.selectionEnd ?? atual.length;
    const meio = atual.slice(ini, fim) || padrao;
    muda({ [campo]: `${atual.slice(0, ini)}${antes}${meio}${depois}${atual.slice(fim)}` } as Partial<ConteudoDoEmail>);
    requestAnimationFrame(() => el?.focus());
  }

  const previa = useMemo(() => {
    try {
      return montarEmail({
        campanha: {
          formato: valor.formato,
          assunto: valor.assunto || t("(sem assunto)"),
          preCabecalho: valor.preCabecalho,
          texto: valor.texto,
          html: valor.html,
        },
        valores: { nome: "Maria Silva" },
        marca: { nome: nomeDaEmpresa },
        linkDescadastro: "#",
        quando: { agora: new Date(), fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo" },
      });
    } catch {
      return null;
    }
  }, [valor, nomeDaEmpresa, t]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="email-assunto">{t("Assunto")}</Label>
          <Input
            id="email-assunto"
            value={valor.assunto}
            maxLength={200}
            onChange={(e) => muda({ assunto: e.target.value })}
            placeholder={t("Ex.: {{primeiro_nome}}, separamos uma condição para você")}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="email-pre">{t("Pré-cabeçalho (opcional)")}</Label>
          <Input
            id="email-pre"
            value={valor.preCabecalho}
            maxLength={200}
            onChange={(e) => muda({ preCabecalho: e.target.value })}
            placeholder={t("O texto que aparece ao lado do assunto na caixa de entrada")}
          />
        </div>

        <div className="flex gap-1 border-b border-border" role="tablist">
          {(["simples", "html"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={valor.formato === f}
              className={cn(
                "-mb-px border-b-2 px-3 py-1.5 text-sm",
                valor.formato === f ? "border-accent font-medium" : "border-transparent text-muted-foreground",
              )}
              onClick={() => muda({ formato: f })}
            >
              {f === "simples" ? t("Editor") : t("Colar HTML")}
            </button>
          ))}
        </div>

        {valor.formato === "simples" ? (
          <>
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="outline" onClick={() => inserir("**", "**", t("texto em negrito"))}>
                {t("Negrito")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => inserir("[", "](https://)", t("texto do link"))}
              >
                {t("Link")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => inserir("\n![", "](https://)\n", t("descrição da imagem"))}
              >
                {t("Imagem")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => inserir("\n[[", " | https://]]\n", t("Texto do botão"))}
              >
                {t("Botão")}
              </Button>
            </div>
            <Textarea
              ref={areaRef}
              rows={14}
              value={valor.texto}
              onChange={(e) => muda({ texto: e.target.value })}
              placeholder={t("Escreva o e-mail. Linha em branco separa os parágrafos.")}
              aria-label={t("Texto do e-mail")}
            />
          </>
        ) : (
          <Textarea
            ref={areaRef}
            rows={16}
            className="font-mono text-xs"
            value={valor.html}
            onChange={(e) => muda({ html: e.target.value })}
            placeholder="<html>…</html>"
            aria-label={t("HTML do e-mail")}
          />
        )}

        <div className="space-y-1 text-sm text-muted-foreground">
          <p>{t("Você pode usar no assunto e no corpo:")}</p>
          <div className="flex flex-wrap gap-1">
            {VARIAVEIS_DA_CAMPANHA.map((v) => (
              <button
                key={v}
                type="button"
                className="rounded-md bg-surface-elevated px-1 font-mono text-xs"
                title={t(DESCRICAO_DA_VARIAVEL[v])}
                onClick={() => inserir(`{{${v}}}`)}
              >
                {`{{${v}}}`}
              </button>
            ))}
          </div>
          <p>{t("O link para a pessoa sair da lista entra sozinho no rodapé de todo e-mail.")}</p>
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-sm font-medium">{t("Prévia")}</p>
        {previa && (
          <p className="truncate text-sm">
            <span className="text-muted-foreground">{t("Assunto")}: </span>
            {previa.assunto}
          </p>
        )}
        <iframe
          title={t("Prévia do e-mail")}
          sandbox=""
          className="h-[520px] w-full rounded-md border border-border bg-white"
          srcDoc={previa?.html ?? ""}
        />
        <p className="text-xs text-muted-foreground">{t("Com os dados de um contato de exemplo (Maria Silva).")}</p>
      </div>
    </div>
  );
}
