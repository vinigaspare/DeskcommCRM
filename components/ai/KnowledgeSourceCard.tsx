"use client";

import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";

import { useT } from "@/hooks/i18n/useT";
/**
 * UM MATERIAL DO ACERVO.
 *
 * Antes isto era um "slot": quatro cartões fixos, um por categoria, presos ao
 * agente padrão da organização. Dois dos quatro botões eram decorativos —
 * "Editar conteúdo" e "Upload novo arquivo" abriam um `toast.info("em breve")`
 * sobre uma API que já existia e nunca foi ligada à tela.
 *
 * Agora cada cartão é um material de verdade, com as ações que ele aceita: ver
 * o que o agente aprendeu, editar (quando o tipo do material guarda pergunta e
 * resposta), preparar de novo, e arquivar. O que o cartão NÃO oferece é o que
 * aquele tipo de material não aceita — controle que não controla nada gasta a
 * confiança de quem clicou.
 *
 * A ação nasce do TIPO, não do que ele aceita de entrada. `documento` aceita
 * texto colado (é `arquivo_ou_texto`) mas o conteúdo dele é texto corrido: não
 * existe pergunta/resposta para editar ali, e a pergunta certa é
 * `ePerguntaEResposta(tipo)`. Com `aceitaTextoColado` o cartão oferecia
 * "Editar conteúdo" para quem cadastrou um documento e abria o editor de FAQ
 * vazio — um controle que promete conteúdo que aquele material não tem.
 */
import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SourceStatusBadge, deriveBadgeStatus } from "@/components/ai/SourceStatusBadge";
import { TrechosDoMaterialDialog } from "@/components/ai/TrechosDoMaterialDialog";
import { EditarFaqDialog } from "@/components/ai/EditarFaqDialog";
import {
  TIPO_DE_FONTE_POR_ID,
  canonizarTipoDeFonte,
  ePerguntaEResposta,
} from "@/lib/ai/rag/tipos-de-fonte";
import type { SourceRow } from "@/hooks/ai/useKnowledgeSources";
import { BookOpen, FileText, Question, ChatText, Package, ArrowsClockwise, Trash, Eye } from "@/lib/ui/icons";

const ICONE_POR_TIPO: Record<string, typeof Question> = {
  faq: Question,
  documento: FileText,
  conversas: ChatText,
  catalogo: Package,
};

interface Props {
  source: SourceRow;
  /** Nomes dos assistentes que consultam este material. */
  usadoPor: string[];
  /**
   * Endereço da LEITURA do material (`/app/ai/knowledge/sources/[id]`).
   *
   * Opcional de propósito: o cartão é usado em telas que não são o acervo, e
   * controle que não leva a lugar nenhum gasta a confiança de quem clicou.
   */
  href?: string;
  onReindex: () => void;
  onArquivar: () => void;
  onMudou: () => void;
  isReindexing?: boolean;
}

function formatRelative(
  iso: string | null,
  tagDoIdioma: string,
  t: (texto: string) => string = (texto) => texto,
): string {
  if (!iso) return t("nunca");
  const then = new Date(iso).getTime();
  const diffSec = Math.floor((Date.now() - then) / 1000);
  if (diffSec < 60) return t("agora há pouco");
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `há ${diffHr} h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `há ${diffDay} d`;
  return new Date(iso).toLocaleDateString(tagDoIdioma);
}

export function KnowledgeSourceCard({
  source,
  usadoPor,
  href,
  onReindex,
  onArquivar,
  onMudou,
  isReindexing,
}: Props) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const [vendoTrechos, setVendoTrechos] = useState(false);
  const [editando, setEditando] = useState(false);

  const tipo = canonizarTipoDeFonte(source.source_type) ?? "faq";
  const meta = TIPO_DE_FONTE_POR_ID.get(tipo);
  const Icon = ICONE_POR_TIPO[tipo] ?? BookOpen;

  const derived = deriveBadgeStatus(source);
  const arquivado = derived === "archived";
  const mostraErro =
    (derived === "failed" || derived === "sem_credencial") && source.last_index_error;
  const temTrechos = (source.chunks_count ?? 0) > 0;

  // Desenho da base E: ícone em quadrado, nome e tipo; uma linha com o selo e a
  // contagem de trechos; quem usa em selos; e as duas ações que mais se usam
  // (ler e preparar) no rodapé, com as outras em botões discretos.
  const nuncaPreparado = derived === "not_indexed";
  const trechos = source.chunks_count ?? 0;

  return (
    <Card className="flex h-full flex-col gap-4 p-4 sm:p-5" data-testid={`material-${source.id}`}>
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-700">
          <Icon className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="ds-titulo-de-cartao break-words">
            {/* O nome é a porta mais óbvia para ler o material: quem olha a
                grade clica no título antes de procurar um botão. */}
            {href ? (
              <Link
                href={href}
                className="hover:text-accent focus-visible:underline"
                data-testid={`material-abrir-nome-${source.id}`}
              >
                {source.name}
              </Link>
            ) : (
              source.name
            )}
          </h3>
          <p className="text-sm text-muted-foreground">
            {meta?.rotulo ? t(meta.rotulo) : source.source_type}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
        <SourceStatusBadge source={source} />
        <span>
          <span className="tabular-nums" data-testid={`material-trechos-${source.id}`}>
            {trechos}
          </span>{" "}
          {trechos === 1 ? t("trecho") : t("trechos")}
        </span>
        <span>
          {t("Preparado")} {formatRelative(source.last_indexed_at, tagDoIdioma, t)}
        </span>
      </div>

      {/* Quem usa este material. Sem isto, arquivar é um tiro no escuro: não dá
          para saber quantos assistentes param de saber daquilo. */}
      <div className="space-y-1.5">
        <p className="text-sm text-muted-foreground">{t("Usado por")}</p>
        {usadoPor.length === 0 ? (
          <p className="text-sm text-warning-fg" data-testid={`material-orfao-${source.id}`}>
            {t("nenhum assistente ainda")}
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {usadoPor.map((nome) => (
              <li key={nome} className="max-w-full">
                <Badge variant="neutral" className="max-w-full whitespace-nowrap">
                  <span className="truncate">{nome}</span>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>

      {mostraErro ? (
        <details className="rounded-lg bg-error-bg/40 p-3 text-xs text-error-fg">
          <summary className="cursor-pointer font-medium">{t("Por que não entrou")}</summary>
          <p className="mt-1 break-words whitespace-pre-wrap">{source.last_index_error}</p>
        </details>
      ) : null}

      <div className="mt-auto flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {/* ABRIR O MATERIAL: ler o que está guardado nele. Fica ANTES de "Ver o
              que ele aprendeu" porque a pergunta da tela é "o que tem neste
              material?", e os trechos do índice respondem outra pergunta. */}
          {href ? (
            <Button variant="secondary" size="sm" asChild className="flex-1">
              <Link href={href} data-testid={`material-abrir-${source.id}`}>
                <Eye aria-hidden />
                {t("Ler o material")}
              </Link>
            </Button>
          ) : null}
          <Button
            variant={nuncaPreparado ? "primary" : "secondary"}
            size="sm"
            className="flex-1"
            disabled={arquivado || isReindexing}
            onClick={onReindex}
            data-testid={`material-reindexar-${source.id}`}
          >
            <ArrowsClockwise className={isReindexing ? "animate-spin" : undefined} aria-hidden />
            {isReindexing ? t("Preparando…") : nuncaPreparado ? t("Preparar") : t("Preparar de novo")}
          </Button>
        </div>

        <div className="flex flex-wrap gap-x-1 gap-y-2">
          {temTrechos ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setVendoTrechos(true)}
                data-testid={`material-ver-${source.id}`}
              >
                {t("Ver o que ele aprendeu")}
              </Button>
              {/* Montado só quando aberto: o diálogo faz `useQuery`, e mantê-lo
                  no ar fechado custa um observer por cartão numa tela que lista
                  dezenas deles. */}
              {vendoTrechos ? (
                <TrechosDoMaterialDialog
                  sourceId={source.id}
                  nome={source.name}
                  aberto
                  onFechar={() => setVendoTrechos(false)}
                />
              ) : null}
            </>
          ) : null}

          {/* A ação nasce do TIPO: só quem guarda pergunta/resposta tem o que
              editar no editor de FAQ. Um documento (texto corrido) não tem. */}
          {ePerguntaEResposta(tipo) && !arquivado ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditando(true)}
                data-testid={`material-editar-${source.id}`}
              >
                {t("Editar conteúdo")}
              </Button>
              {editando ? (
                <EditarFaqDialog
                  sourceId={source.id}
                  nome={source.name}
                  aberto
                  onFechar={() => setEditando(false)}
                  onSalvo={onMudou}
                />
              ) : null}
            </>
          ) : null}

          {!arquivado ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onArquivar}
              data-testid={`material-arquivar-${source.id}`}
            >
              <Trash aria-hidden />
              {t("Arquivar")}
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
