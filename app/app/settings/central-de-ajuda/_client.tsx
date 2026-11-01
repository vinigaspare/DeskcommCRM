"use client";
/**
 * Nautilus: o editor da central de ajuda. Lista à esquerda, artigo aberto à
 * direita. Salvar grava pela rota `/api/v1/central-de-ajuda/artigos`, que pede
 * a reindexação da fonte da IA; publicar põe o artigo na página pública.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { Artigo } from "@/lib/central-de-ajuda/regras";
import { cn } from "@/lib/utils";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";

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
      const corpo = { titulo: r.titulo, categoria: r.categoria || "Geral", corpo: r.corpo, publicado: r.publicado };
      return r.id
        ? apiClient.patch<{ data: Artigo }>(`/api/v1/central-de-ajuda/artigos/${r.id}`, corpo)
        : apiClient.post<{ data: Artigo }>("/api/v1/central-de-ajuda/artigos", corpo);
    },
    onError: showApiError,
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: CHAVE });
      const a = res.data;
      setAberto({ id: a.id, titulo: a.titulo, categoria: a.categoria, corpo: a.corpo, publicado: a.publicado });
      toast.success(a.publicado ? t("Artigo publicado. A IA passa a usar em instantes.") : t("Rascunho salvo."));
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

  return (
    <div className="grid max-w-5xl gap-4 md:grid-cols-[18rem_1fr]">
      <Card className="flex flex-col gap-2 p-3">
        <Button type="button" onClick={() => setAberto({ ...VAZIO })}>
          {t("Novo artigo")}
        </Button>
        {enderecoPublico ? (
          <a href={enderecoPublico} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline">
            {t("Ver a página pública")}
          </a>
        ) : null}
        {lista.isLoading ? <EsqueletoDeAjuste semCabecalho blocos={[{ tipo: "lista", linhas: 4 }]} /> : null}
        {!lista.isLoading && artigos.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("Nenhum artigo ainda.")}</p>
        ) : null}
        <ul className="space-y-1" aria-label={t("Artigos")}>
          {artigos.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() =>
                  setAberto({ id: a.id, titulo: a.titulo, categoria: a.categoria, corpo: a.corpo, publicado: a.publicado })
                }
                className={cn(
                  "w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                  aberto?.id === a.id && "bg-muted",
                )}
              >
                <span className="block truncate">{a.titulo}</span>
                <span className="text-xs text-muted-foreground">
                  {a.categoria} · {a.publicado ? t("Publicado") : t("Rascunho")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Card>

      {aberto ? (
        <Card className="space-y-4 p-4" data-testid="editor-de-artigo">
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
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={aberto.publicado}
              onChange={(e) => setAberto({ ...aberto, publicado: e.target.checked })}
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
            />
            <span className="space-y-1">
              <span className="block text-sm font-medium">{t("Publicado")}</span>
              <span className="block text-xs text-muted-foreground">
                {t("Aparece na página pública e entra na base de conhecimento da IA. Rascunho não sai em lugar nenhum.")}
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => salvar.mutate(aberto)}
              disabled={salvar.isPending || !aberto.titulo.trim()}
            >
              {salvar.isPending ? t("Salvando…") : t("Salvar artigo")}
            </Button>
            {artigoAberto?.publicado && enderecoPublico ? (
              <a
                href={`${enderecoPublico}/${artigoAberto.slug}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-muted-foreground underline"
              >
                {t("Abrir na página pública")}
              </a>
            ) : null}
            {aberto.id ? (
              <Button
                type="button"
                variant="ghost"
                className="ml-auto text-destructive"
                disabled={apagar.isPending}
                onClick={() => (confirmandoApagar ? apagar.mutate(aberto.id!) : setConfirmandoApagar(true))}
              >
                {confirmandoApagar ? t("Confirmar: apagar o artigo") : t("Apagar")}
              </Button>
            ) : null}
          </div>
        </Card>
      ) : (
        <Card className="p-4 text-sm text-muted-foreground">
          {t("Escolha um artigo na lista ou crie um novo.")}
        </Card>
      )}
    </div>
  );
}
