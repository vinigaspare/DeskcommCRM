"use client";
/**
 * Nautilus: a tela do Instagram como canal. Lê por `/api/v1/canal-instagram`;
 * conectar é ir para `/api/v1/canal-instagram/conectar` (login do Instagram).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ChannelAiAccess } from "@/components/connections/ChannelAiAccess";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { copyToClipboard } from "@/lib/clipboard";
import { Info, InstagramLogo } from "@/lib/ui/icons";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { FORMA_DO_AJUSTE } from "@/lib/nautilus/esqueletos-de-ajuste";

interface Conta {
  id: string;
  usuario: string | null;
  nome: string | null;
  foto: string | null;
  conectadoEm: string | null;
  assinados: string[];
  erro: string | null;
  expiraEm: string | null;
  status: string;
  motivo: string | null;
}
interface Estado {
  conta: Conta | null;
  appConfigurado: boolean;
  plataforma: { urlDoWebhook: string; tokenDeVerificacao: string; urlDoRetorno: string } | null;
}

const CHAVE = ["canal-instagram"] as const;

function Copiavel({ rotulo, valor }: { rotulo: string; valor: string }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <button
        type="button"
        className="min-h-11 w-full rounded-lg bg-surface-elevated px-3 py-2 text-left font-mono text-xs break-all transition-colors duration-fast hover:bg-neutral-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:min-h-9"
        title={t("Copiar")}
        onClick={() => {
          void copyToClipboard(valor).then((copiou) => copiou && toast.success(t("Copiado")));
        }}
      >
        {valor}
      </button>
    </div>
  );
}

export function CanalDoInstagramClient() {
  const t = useT();
  const tag = useTagDeIdioma();
  const qc = useQueryClient();
  const estado = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiClient.get<{ data: Estado }>("/api/v1/canal-instagram"),
    select: (r) => r.data,
  });
  const [confirmandoSair, setConfirmandoSair] = useState(false);

  // O retorno do login volta com ?instagram=conectado|cancelado|erro&motivo=…
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const resultado = p.get("instagram");
    if (!resultado) return;
    const motivo = p.get("motivo");
    if (resultado === "conectado")
      toast.success(t("Instagram conectado. As mensagens do Direct aparecem em Conversas."));
    else if (resultado === "cancelado") toast.info(t("Conexão cancelada no Instagram."));
    else if (motivo === "conta_em_outra_empresa")
      toast.error(t("Esta conta do Instagram já está conectada em outra empresa."));
    else if (motivo === "limite_do_plano")
      toast.error(t("O plano da empresa não tem vaga para mais um canal."));
    else if (motivo === "navegador_diferente")
      toast.error(
        t(
          "O login do Instagram precisa terminar no mesmo navegador e no mesmo endereço em que começou. Clique em Conectar de novo.",
        ),
      );
    else toast.error(t("Não deu para conectar o Instagram. Tente de novo."));
    window.history.replaceState(null, "", window.location.pathname);
  }, [t]);

  const desconectar = useMutation({
    mutationFn: () => apiClient.delete("/api/v1/canal-instagram"),
    onError: showApiError,
    onSuccess: () => {
      setConfirmandoSair(false);
      void qc.invalidateQueries({ queryKey: CHAVE });
      toast.success(t("Instagram desconectado."));
    },
  });

  if (estado.isLoading || !estado.data) {
    return <EsqueletoDeAjuste semCabecalho blocos={FORMA_DO_AJUSTE["/app/settings/instagram"]} />;
  }
  const { conta, appConfigurado, plataforma } = estado.data;
  const caiu = conta?.status === "FAILED";

  return (
    <div className="flex w-full flex-col gap-4">
      {conta ? (
        <Card
          className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5"
          data-testid="instagram-conectado"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {conta.foto ? (
              // eslint-disable-next-line @next/next/no-img-element -- foto do CDN da Meta, URL assinada e passageira
              <img src={conta.foto} alt="" className="size-14 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-500">
                <InstagramLogo size={28} aria-hidden />
              </span>
            )}
            <div className="min-w-0 space-y-1">
              <h3 className="ds-titulo-de-cartao break-words text-foreground">
                {conta.usuario ? `@${conta.usuario}` : t("Conta conectada")}
              </h3>
              {conta.nome ? (
                <p className="truncate text-[13px] text-muted-foreground">{conta.nome}</p>
              ) : null}
              {caiu ? (
                <Badge variant="error" className="whitespace-nowrap">
                  {t("acesso derrubado")}
                </Badge>
              ) : conta.conectadoEm ? (
                <Badge variant="success" className="whitespace-nowrap">
                  {`${t("Conectada em")} ${new Date(conta.conectadoEm).toLocaleString(tag)}`}
                </Badge>
              ) : null}
              {caiu ? (
                <p className="text-[13px] leading-snug text-destructive">
                  {t(
                    "A Meta derrubou o acesso desta conta. Conecte de novo para voltar a receber o Direct.",
                  )}
                </p>
              ) : null}
              {conta.erro ? (
                <p className="text-[13px] leading-snug break-words text-destructive">{`${t("Último erro")}: ${conta.erro}`}</p>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" variant="secondary" asChild>
              <a href="/api/v1/canal-instagram/conectar">{t("Conectar de novo")}</a>
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              disabled={desconectar.isPending}
              onClick={() => (confirmandoSair ? desconectar.mutate() : setConfirmandoSair(true))}
            >
              {confirmandoSair ? t("Confirmar: desconectar o Instagram") : t("Desconectar")}
            </Button>
          </div>
        </Card>
      ) : (
        // Revisão visual de 18/11/2026: texto alinhado à esquerda, na largura do
        // cartão, como os outros cartões de Ajustes (era uma coluna centrada).
        <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-500">
            <InstagramLogo size={24} aria-hidden />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("Conectar o Instagram")}</h3>
            <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
              {t(
                "Conecte a conta profissional do Instagram da empresa. As mensagens do Direct entram em Conversas, e a resposta sai por lá enquanto a janela de 24 horas da pessoa estiver aberta.",
              )}
            </p>
            <p className="text-[15px] leading-snug text-muted-foreground lg:text-sm">
              {t(
                "Você vai entrar no Instagram com a conta profissional da empresa e autorizar o acesso ao Direct e aos comentários. A senha fica no Instagram: o CRM recebe só uma chave de acesso, guardada cifrada.",
              )}
            </p>
            {appConfigurado ? (
              <Button type="button" asChild className="w-fit">
                <a href="/api/v1/canal-instagram/conectar">{t("Conectar Instagram")}</a>
              </Button>
            ) : (
              <p className="text-[13px] leading-snug text-destructive">
                {t(
                  "O app do Instagram ainda não foi configurado pelo administrador da plataforma.",
                )}
              </p>
            )}
          </div>
        </Card>
      )}

      {conta ? (
        <Card className="space-y-3 p-4 sm:p-5">
          <div className="space-y-1">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("IA no Instagram")}</h3>
            <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
              {t(
                "Como todo canal novo, o Instagram nasce com a IA fechada. Para testar, ponha o @ de quem vai testar em Configurar acesso da IA e escolha este canal na configuração do agente. Fora da lista, a IA não responde ninguém.",
              )}
            </p>
          </div>
          <ChannelAiAccess channelId={conta.id} phoneTesting={false} handleTesting />
          <p className="flex items-start gap-2 rounded-lg bg-surface-elevated p-3 text-[13px] leading-snug text-muted-foreground">
            <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
            {t(
              "A resposta sai por Conversas enquanto a janela de 24 horas da pessoa estiver aberta.",
            )}
          </p>
        </Card>
      ) : null}

      {plataforma ? (
        <Card className="space-y-3 p-4 sm:p-5">
          <div className="space-y-1">
            <h3 className="ds-titulo-de-cartao text-foreground">
              {t("Para o administrador da plataforma")}
            </h3>
            <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
              {t(
                "No painel da Meta, app Nautilus CRM, em Configuração da API com login do Instagram: cole a URL e o código abaixo em Configurar webhooks, e a URL de retorno nas URIs de redirecionamento do login.",
              )}
            </p>
          </div>
          <Copiavel rotulo={t("URL de callback do webhook")} valor={plataforma.urlDoWebhook} />
          <Copiavel rotulo={t("Verificar token")} valor={plataforma.tokenDeVerificacao} />
          <Copiavel
            rotulo={t("URI de redirecionamento do login")}
            valor={plataforma.urlDoRetorno}
          />
        </Card>
      ) : null}
    </div>
  );
}
