"use client";
/**
 * Nautilus (Fase 2 do plano de paridade com a 3C): o telefone para ligar pelo
 * CRM, no Perfil. É a linha da própria pessoa na API4COM: ela cola o token dela,
 * o CRM acha o ramal e passa a pedir as ligações por ele, e ela atende no
 * Webphone da API4COM. O token não volta para a tela, só os quatro últimos.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { Check } from "@/lib/ui/icons";

interface Linha {
  ramal: string;
  titular: string | null;
  token_last4: string;
  situacao: "ativa" | "token_invalido";
  avisos_em_tempo_real: boolean;
}

interface Estado {
  linha: Linha | null;
  avisos_em_tempo_real_disponivel: boolean;
}

export function TelefoneDoPerfil() {
  const t = useT();
  const qc = useQueryClient();
  const chave = ["minha-linha"];
  const [token, setToken] = useState("");
  const [trocando, setTrocando] = useState(false);

  const estado = useQuery({
    queryKey: chave,
    queryFn: async () => (await apiClient.get<{ data: Estado }>("/api/v1/voice/minha-linha")).data,
  });

  const conectar = useMutation({
    mutationFn: () => apiClient.put("/api/v1/voice/minha-linha", { token: token.trim() }),
    onSuccess: () => {
      setToken("");
      setTrocando(false);
      void qc.invalidateQueries({ queryKey: chave });
    },
  });

  const desconectar = useMutation({
    mutationFn: () => apiClient.delete("/api/v1/voice/minha-linha"),
    onSuccess: () => void qc.invalidateQueries({ queryKey: chave }),
  });

  const linha = estado.data?.linha ?? null;
  const pedirToken = !linha || trocando || linha.situacao === "token_invalido";

  return (
    <Card
      id="telefone"
      className="flex scroll-mt-6 flex-col gap-4 p-4 sm:p-5"
      data-testid="telefone-do-perfil"
    >
      {/* Revisão visual de 18/11/2026: o estado da linha vai em selo ao lado do
          título, e a explicação cabe numa frase. */}
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="ds-titulo-de-cartao">{t("Telefone para ligar pelo CRM")}</h3>
          {linha && !trocando && linha.situacao === "ativa" ? (
            <Badge variant="success" className="text-[13px]">
              <Check size={14} weight="bold" aria-hidden />
              {t("Conectado ao ramal {ramal}").replace("{ramal}", linha.ramal)}
            </Badge>
          ) : null}
        </div>
        <p className="text-[15px] leading-snug text-muted-foreground lg:text-[13px]">
          {t("As ligações saem pela API4COM e ficam na ficha do negócio.")}
        </p>
      </div>

      {estado.isLoading ? (
        // Ocupa a altura do caso mais comum (linha conectada), para o cartão não pular.
        <div aria-busy className="flex flex-col gap-2">
          <span className="ds-esqueleto block h-4 w-3/5 rounded-full" />
          <span className="ds-esqueleto block h-4 w-4/5 rounded-full" />
          <span className="ds-esqueleto mt-1 block h-11 w-32 rounded-full lg:h-8" />
        </div>
      ) : linha && !trocando ? (
        <div className="flex flex-col gap-2 text-sm">
          {linha.situacao === "token_invalido" ? (
            <p role="alert" className="text-destructive">
              {t("A API4COM recusou o seu token. Cole um token novo para voltar a ligar.")}
            </p>
          ) : (
            <p className="text-muted-foreground">
              {linha.titular
                ? t("Conectado ao ramal {ramal}, de {titular}.")
                    .replace("{ramal}", linha.ramal)
                    .replace("{titular}", linha.titular)
                : t("Conectado ao ramal {ramal}.").replace("{ramal}", linha.ramal)}{" "}
              {t("Token terminado em {fim}.").replace("{fim}", linha.token_last4)}
            </p>
          )}
          {linha.situacao === "ativa" && !linha.avisos_em_tempo_real && (
            <p className="text-muted-foreground">
              {t(
                "O resultado de cada ligação aparece na ficha cerca de um minuto depois que ela termina.",
              )}
            </p>
          )}
          <p className="text-muted-foreground">
            {t(
              'Para ligar, deixe o Webphone aberto no Chrome, com "Você está online", e use o botão Eu ligo na ficha do negócio.',
            )}
          </p>
          <div className="mt-1 flex flex-wrap gap-2">
            {linha.situacao === "ativa" && (
              <Button
                type="button"
                variant="outline"
                className="text-accent-700"
                onClick={() => setTrocando(true)}
              >
                {t("Trocar token")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => desconectar.mutate()}
              disabled={desconectar.isPending}
            >
              {t("Desconectar")}
            </Button>
          </div>
        </div>
      ) : null}

      {pedirToken && !estado.isLoading && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            conectar.mutate();
          }}
        >
          {!linha && (
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                {t(
                  "No Portal da API4COM, abra o menu Webphone, instale a extensão no Chrome e entre com o seu usuário.",
                )}
              </li>
              <li>
                {t(
                  "Ainda no Portal, em Tokens de acesso, crie um token com a validade Nunca expira.",
                )}
              </li>
              <li>
                {t(
                  "Cole o token abaixo. Ele fica guardado cifrado e só serve para as suas ligações.",
                )}
              </li>
            </ol>
          )}
          <div className="grid max-w-md gap-1.5">
            <Label htmlFor="token-api4com">{t("Token da API4COM")}</Label>
            <Input
              id="token-api4com"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(ev) => setToken(ev.target.value)}
            />
          </div>
          {/* O "Conectar" fica travado até haver token; sem esta linha ele
              parecia quebrado (revisão de 19/11/2026). */}
          {token.trim().length < 20 && !conectar.isPending ? (
            <p className="text-xs text-muted-foreground">{t("Cole o token para conectar.")}</p>
          ) : null}
          {conectar.isError && (
            <p role="alert" className="text-sm text-destructive">
              {conectar.error instanceof Error
                ? conectar.error.message
                : t("Não deu para conectar agora.")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={conectar.isPending || token.trim().length < 20}>
              {conectar.isPending ? t("Conectando…") : t("Conectar")}
            </Button>
            {trocando && (
              <Button type="button" variant="ghost" onClick={() => setTrocando(false)}>
                {t("Cancelar")}
              </Button>
            )}
          </div>
        </form>
      )}
    </Card>
  );
}
