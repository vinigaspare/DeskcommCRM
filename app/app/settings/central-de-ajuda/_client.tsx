"use client";
/**
 * Nautilus: o editor da central de ajuda. Lista à esquerda, artigo aberto à
 * direita (base E: lista agrupada e cartão; no celular, um de cada vez). Salvar grava pela rota `/api/v1/central-de-ajuda/artigos`, que pede
 * a reindexação da fonte da IA; publicar põe o artigo na página pública.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty/EmptyState";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListaAgrupada, LinhaDaLista } from "@/components/ui/lista-agrupada";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { Artigo } from "@/lib/central-de-ajuda/regras";
import { ArrowSquareOut, CaretLeft, FileText, Info, Plus } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const CHAVE = ["central-de-ajuda", "artigos"] as const;

interface Rascunho {
  id: string | null;
  titulo: string;
  categoria: string;
  corpo: string;
  publicado: boolean;
}

const VAZIO: Rascunho = { id: null, titulo: "", categoria: "Geral", corpo: "", publicado: false };

export function CentralDeAjudaClient({ enderecoPublico }: { enderecoPublico: string | null }) {
  const t = useT();
  const qc = useQueryClient();
  const lista = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiClient.get<{ data: Artigo[] }>("/api/v1/central-de-ajuda/artigos"),
    select: (res) => (Array.isArray(res?.data) ? res.data : []),
  });
  const [aberto, setAberto] = useState<Rascunho | null>(null);
  const [confirmandoApagar, setConfirmandoApagar] = useState(false);
  useEffect(() => setConfirmandoApagar(false), [aberto?.id]);

  const salvar = useMutation({
    mutationFn: (r: Rascunho) => {
      const corpo = {
        titulo: r.titulo,
        categoria: r.categoria || "Geral",
        corpo: r.corpo,
        publicado: r.publicado,
      };
      return r.id
        ? apiClient.patch<{ data: Artigo }>(`/api/v1/central-de-ajuda/artigos/${r.id}`, corpo)
        : apiClient.post<{ data: Artigo }>("/api/v1/central-de-ajuda/artigos", corpo);
    },
    onError: showApiError,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: CHAVE });
      const a = res.data;
      setAberto({
        id: a.id,
        titulo: a.titulo,
        categoria: a.categoria,
        corpo: a.corpo,
        publicado: a.publicado,
      });
      toast.success(
        a.publicado ? t("Artigo publicado. A IA passa a usar em instantes.") : t("Rascunho salvo."),
      );
    },
  });
  const apagar = useMutation({
    mutationFn: (id: string) => apiClient.delete<void>(`/api/v1/central-de-ajuda/artigos/${id}`),
    onError: showApiError,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: CHAVE });
      setAberto(null);
      toast.success(t("Artigo apagado."));
    },
  });

  const artigos = lista.data ?? [];
  const artigoAberto = aberto?.id ? artigos.find((a) => a.id === aberto.id) : null;

  const abrirNovo = () => setAberto({ ...VAZIO });

  return (
    <div className="grid w-full items-start gap-4 md:grid-cols-[20rem_minmax(0,1fr)]">
      {/* O botão principal mora no cabeçalho da casca; no celular fica só o ícone. */}
      <NoCabecalho>
        <Button
          type="button"
          onClick={abrirNovo}
          aria-label={t("Novo artigo")}
          className="max-md:w-11 max-md:px-0"
        >
          <Plus weight="bold" aria-hidden />{" "}
          <span className="max-md:sr-only">{t("Novo artigo")}</span>
        </Button>
      </NoCabecalho>

      {/* No celular a lista sai enquanto um artigo está aberto: uma coisa por vez. */}
      <div className={cn("flex min-w-0 flex-col gap-3", aberto && "max-md:hidden")}>
        <ListaAgrupada
          aria-label={t("Artigos")}
          carregando={lista.isLoading}
          linhasNoEsqueleto={4}
          vazio={
            // Sem botão aqui: o "Novo artigo" do cabeçalho é o principal da tela
            // (um principal por tela, DESIGN.md 5.1).
            <EmptyState icon={FileText} headline={t("Nenhum artigo ainda.")} />
          }
        >
          {artigos.map((a) => (
            <LinhaDaLista
              key={a.id}
              inicio={<FileText size={20} aria-hidden className="text-muted-foreground" />}
              titulo={a.titulo}
              descricao={a.categoria}
              fim={
                <Badge variant={a.publicado ? "success" : "neutral"} className="whitespace-nowrap">
                  {a.publicado ? t("Publicado") : t("Rascunho")}
                </Badge>
              }
              selecionada={aberto?.id === a.id}
              onClick={() =>
                setAberto({
                  id: a.id,
                  titulo: a.titulo,
                  categoria: a.categoria,
                  corpo: a.corpo,
                  publicado: a.publicado,
                })
              }
            />
          ))}
        </ListaAgrupada>
        {enderecoPublico ? (
          <a
            href={enderecoPublico}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-accent underline-offset-2 hover:underline lg:min-h-0"
          >
            {t("Ver a página pública")} <ArrowSquareOut size={14} aria-hidden />
          </a>
        ) : null}
      </div>

      {aberto ? (
        <Card className="flex min-w-0 flex-col gap-4 p-4 sm:p-5" data-testid="editor-de-artigo">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="md:hidden"
              onClick={() => setAberto(null)}
            >
              <CaretLeft aria-hidden /> {t("Artigos")}
            </Button>
            {artigoAberto?.publicado ? (
              <Badge variant="info" className="whitespace-nowrap">
                <Info size={14} aria-hidden /> {t("A IA também usa este artigo")}
              </Badge>
            ) : null}
            {artigoAberto?.publicado && enderecoPublico ? (
              <a
                href={`${enderecoPublico}/${artigoAberto.slug}`}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent underline-offset-2 hover:underline lg:min-h-0"
              >
                {t("Abrir na página pública")} <ArrowSquareOut size={14} aria-hidden />
              </a>
            ) : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="artigo-titulo">{t("Título")}</Label>
            <Input
              id="artigo-titulo"
              maxLength={140}
              value={aberto.titulo}
              onChange={(e) => setAberto({ ...aberto, titulo: e.target.value })}
            />
          </div>
          <div className="max-w-xs space-y-1">
            <Label htmlFor="artigo-categoria">{t("Categoria")}</Label>
            <Input
              id="artigo-categoria"
              maxLength={60}
              value={aberto.categoria}
              onChange={(e) => setAberto({ ...aberto, categoria: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="artigo-corpo">{t("Texto")}</Label>
            <Textarea
              id="artigo-corpo"
              rows={14}
              maxLength={20000}
              value={aberto.corpo}
              onChange={(e) => setAberto({ ...aberto, corpo: e.target.value })}
            />
          </div>
          <div className="flex items-start justify-between gap-4 rounded-lg bg-surface-elevated p-3">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="artigo-publicado">{t("Publicado")}</Label>
              <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                {t(
                  "Aparece na página pública e entra na base de conhecimento da IA. Rascunho não sai em lugar nenhum.",
                )}
              </p>
            </div>
            <Switch
              id="artigo-publicado"
              checked={aberto.publicado}
              onCheckedChange={(publicado) => setAberto({ ...aberto, publicado })}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => salvar.mutate(aberto)}
              disabled={salvar.isPending || !aberto.titulo.trim()}
              carregando={salvar.isPending}
            >
              {salvar.isPending ? t("Salvando…") : t("Salvar artigo")}
            </Button>
            {aberto.id ? (
              <Button
                type="button"
                variant="ghost"
                className="ml-auto text-destructive"
                disabled={apagar.isPending}
                onClick={() =>
                  confirmandoApagar ? apagar.mutate(aberto.id!) : setConfirmandoApagar(true)
                }
              >
                {confirmandoApagar ? t("Confirmar: apagar o artigo") : t("Apagar")}
              </Button>
            ) : null}
          </div>
        </Card>
      ) : (
        <Card className="max-md:hidden">
          <EmptyState
            icon={FileText}
            // Com a lista vazia não há o que escolher: as duas metades da tela
            // diziam coisas diferentes (revisão de 19/11/2026).
            headline={
              !lista.isLoading && artigos.length === 0
                ? t("Crie o primeiro artigo pelo botão Novo artigo.")
                : t("Escolha um artigo na lista ou crie um novo.")
            }
            subcopy={t(
              "Aparece na página pública e entra na base de conhecimento da IA. Rascunho não sai em lugar nenhum.",
            )}
          />
        </Card>
      )}
    </div>
  );
}
