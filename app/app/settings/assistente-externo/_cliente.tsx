"use client";

/**
 * Os dois cartões da tela do Assistente externo (Nautilus 6.7): criar, ver e
 * revogar o token pessoal (uso) e, para admin, o de implantação. O segredo
 * aparece UMA vez, logo depois de criado, com o comando pronto para colar.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { copyToClipboard } from "@/lib/clipboard";
import { Copy } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

type Tipo = "uso" | "implantacao";

interface TokenDeMcp {
  id: string;
  name: string;
  prefix: string;
  tipo: Tipo;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

const CHAVE = ["mcp-tokens"];

export function AssistenteExterno({
  endereco,
  ehAdmin,
  descricao,
}: {
  endereco: string;
  ehAdmin: boolean;
  /** A frase que explica a tela, já traduzida pela página. */
  descricao: string;
}) {
  const t = useT();
  const lista = useQuery({
    queryKey: CHAVE,
    queryFn: async () => apiClient.get<{ data: TokenDeMcp[] }>("/api/v1/mcp-tokens"),
    staleTime: 15_000,
  });
  const tokens = lista.data?.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card aria-labelledby="endereco-do-mcp" role="region">
        <CardHeader>
          <h3 id="endereco-do-mcp" className="ds-titulo-de-cartao">
            {t("Endereço do servidor MCP")}
          </h3>
          <CardDescription>{descricao}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code
              className="min-w-0 flex-1 rounded-lg bg-surface-elevated px-3 py-2.5 text-sm break-all lg:py-2"
              data-endereco-do-mcp=""
            >
              {endereco}
            </code>
            <Button
              type="button"
              variant="secondary"
              className="shrink-0 self-start sm:self-auto"
              aria-label={t("Copiar endereço")}
              onClick={() => void copyToClipboard(endereco)}
            >
              <Copy aria-hidden />
              {t("Copiar")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              "O mesmo endereço para os dois tokens. É o token que decide o que o assistente pode fazer.",
            )}
          </p>
          {/* Dito uma vez, aqui, em vez de repetido no pé de cada cartão (revisão visual de 18/11/2026). */}
          <p className="text-xs text-muted-foreground">
            {t("O token vale por 90 dias. Revogado, para de funcionar na hora.")}
          </p>
        </CardContent>
      </Card>

      <div className={cn("grid items-start gap-4", ehAdmin && "lg:grid-cols-2")}>
        <Cartao
          tipo="uso"
          titulo={t("Para você usar")}
          explicacao={t(
            "O assistente age como você: vê o que você vê na tela e faz o que você pode fazer. Pede relatório da equipe, cria tarefa, move negócio de etapa, liga e desliga automação. Se você sair da empresa ou mudar de papel, o token acompanha na hora.",
          )}
          tokens={tokens.filter((x) => x.tipo === "uso")}
          carregando={lista.isLoading}
          endereco={endereco}
        />

        {ehAdmin ? (
          <Cartao
            tipo="implantacao"
            titulo={t("Para quem implanta")}
            explicacao={t(
              "Para quem monta a empresa: lê a configuração guiada, cria funil, agente e automação, convida a equipe e importa contatos. O agente nasce desligado e a automação nasce pausada; ligar fica com a empresa. Não mexe em conversa, negócio nem agenda.",
            )}
            tokens={tokens.filter((x) => x.tipo === "implantacao")}
            carregando={lista.isLoading}
            endereco={endereco}
          />
        ) : null}
      </div>
    </div>
  );
}

function Cartao({
  tipo,
  titulo,
  explicacao,
  tokens,
  carregando,
  endereco,
}: {
  tipo: Tipo;
  titulo: string;
  explicacao: string;
  tokens: TokenDeMcp[];
  carregando: boolean;
  endereco: string;
}) {
  const t = useT();
  const tag = useTagDeIdioma();
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState<string | null>(null);

  const criar = useMutation({
    mutationFn: async () =>
      apiClient.post<{ data: TokenDeMcp & { plaintext: string } }>("/api/v1/mcp-tokens", {
        tipo,
        nome: nome.trim(),
      }),
    onError: showApiError,
    onSuccess: (r) => {
      setNovo(r.data.plaintext);
      setNome("");
      void qc.invalidateQueries({ queryKey: CHAVE });
    },
  });
  const revogar = useMutation({
    mutationFn: async (id: string) => apiClient.post(`/api/v1/mcp-tokens/${id}/revogar`, {}),
    onError: showApiError,
    onSuccess: () => void qc.invalidateQueries({ queryKey: CHAVE }),
  });

  const ativos = tokens.filter((x) => !x.revoked_at);
  const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(tag) : "—");
  const nomeDoServidor = tipo === "uso" ? "nautilus" : "nautilus-implantacao";
  const comando = novo
    ? `claude mcp add --transport http ${nomeDoServidor} ${endereco} --header "Authorization: Bearer ${novo}"`
    : null;

  return (
    <Card
      className="flex flex-col gap-3 p-4 sm:p-5"
      data-cartao-mcp={tipo}
      aria-label={titulo}
      role="region"
    >
      <h3 className="ds-titulo-de-cartao">{titulo}</h3>
      <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">{explicacao}</p>

      {novo ? (
        <div className="flex flex-col gap-2 rounded-lg bg-warning-bg p-3" data-segredo-novo="">
          <p className="text-sm font-medium text-warning-fg">
            {t("Copie agora: este token não aparece de novo.")}
          </p>
          <code className="rounded-md bg-surface px-2 py-1 text-xs break-all">{novo}</code>
          <p className="text-xs text-text-muted">{t("No Claude Code, cole no terminal:")}</p>
          <code className="rounded-md bg-surface px-2 py-1 text-xs break-all">{comando}</code>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyToClipboard(novo)}
            >
              {t("Copiar token")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyToClipboard(comando ?? "")}
            >
              {t("Copiar comando")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setNovo(null)}>
              {t("Já copiei")}
            </Button>
          </div>
        </div>
      ) : null}

      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-start"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!nome.trim()) {
            setErro(t("Dê um nome ao token, por exemplo onde você vai usar."));
            return;
          }
          setErro(null);
          criar.mutate();
        }}
      >
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor={`nome-${tipo}`} className="sr-only">
            {t("Nome do token")}
          </Label>
          <Input
            id={`nome-${tipo}`}
            placeholder={
              tipo === "uso" ? t("Ex.: Claude no meu computador") : t("Ex.: Implantação da agência")
            }
            value={nome}
            maxLength={80}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `erro-${tipo}` : undefined}
            onChange={(e) => {
              setNome(e.target.value);
              setErro(null);
            }}
          />
          {erro ? (
            <p id={`erro-${tipo}`} role="alert" className="text-xs text-error-fg">
              {erro}
            </p>
          ) : null}
        </div>
        {/* Um principal por tela: o "Criar token" de quem implanta é secundário. */}
        <Button
          type="submit"
          variant={tipo === "uso" ? "primary" : "outline"}
          disabled={criar.isPending}
        >
          {criar.isPending ? t("Criando…") : t("Criar token")}
        </Button>
      </form>

      {/* A lista tem altura mínima de uma linha, para o cartão não pular quando os tokens chegam. */}
      <div className="min-h-11">
        {carregando ? (
          <Skeleton
            className="h-11 w-full rounded-lg lg:h-9"
            aria-label={t("Carregando os tokens")}
          />
        ) : ativos.length === 0 ? (
          <p className="flex min-h-11 items-center text-sm text-muted-foreground">
            {t("Nenhum token ativo.")}
          </p>
        ) : (
          <ul className="flex flex-col" data-tokens={tipo}>
            {ativos.map((x) => (
              <li
                key={x.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border py-2.5 text-sm last:border-b-0"
              >
                <span className="min-w-0 flex-1 truncate font-semibold">{x.name}</span>
                <code className="text-xs text-muted-foreground">{x.prefix}…</code>
                <Badge variant="success" className="whitespace-nowrap">
                  {t("Vence")}: {data(x.expires_at)}
                </Badge>
                <span className="text-xs whitespace-nowrap text-muted-foreground">
                  {t("Último uso")}: {data(x.last_used_at)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={revogar.isPending}
                  onClick={() => revogar.mutate(x.id)}
                >
                  {t("Revogar")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
