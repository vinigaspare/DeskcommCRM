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
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { copyToClipboard } from "@/lib/clipboard";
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
        className="w-full rounded-md border border-border bg-muted/40 px-2 py-1.5 text-left font-mono text-xs break-all hover:bg-muted"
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
    if (resultado === "conectado") toast.success(t("Instagram conectado. As mensagens do Direct aparecem em Conversas."));
    else if (resultado === "cancelado") toast.info(t("Conexão cancelada no Instagram."));
    else if (motivo === "conta_em_outra_empresa") toast.error(t("Esta conta do Instagram já está conectada em outra empresa."));
    else if (motivo === "limite_do_plano") toast.error(t("O plano da empresa não tem vaga para mais um canal."));
    else if (motivo === "navegador_diferente")
      toast.error(t("O login do Instagram precisa terminar no mesmo navegador e no mesmo endereço em que começou. Clique em Conectar de novo."));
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
    <div className="flex max-w-3xl flex-col gap-4">
      {conta ? (
        <Card className="space-y-2 p-4" data-testid="instagram-conectado">
          <div className="flex items-center gap-3">
            {conta.foto ? (
              // eslint-disable-next-line @next/next/no-img-element -- foto do CDN da Meta, URL assinada e passageira
              <img src={conta.foto} alt="" className="h-10 w-10 rounded-full object-cover" />
            ) : null}
            <div>
              <h2 className="text-sm font-semibold">{conta.usuario ? `@${conta.usuario}` : t("Conta conectada")}</h2>
              {conta.nome ? <p className="text-xs text-muted-foreground">{conta.nome}</p> : null}
            </div>
          </div>
          {conta.conectadoEm ? (
            <p className="text-xs text-muted-foreground">
              {`${t("Conectada em")} ${new Date(conta.conectadoEm).toLocaleString(tag)}`}
            </p>
          ) : null}
          {caiu ? (
            <p className="text-xs text-destructive">
              {t("A Meta derrubou o acesso desta conta. Conecte de novo para voltar a receber o Direct.")}
            </p>
          ) : null}
          {conta.erro ? <p className="text-xs text-destructive">{`${t("Último erro")}: ${conta.erro}`}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" asChild>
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
        <Card className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("Conectar o Instagram")}</h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Você vai entrar no Instagram com a conta profissional da empresa e autorizar o acesso ao Direct e aos comentários. A senha fica no Instagram: o CRM recebe só uma chave de acesso, guardada cifrada.",
            )}
          </p>
          {appConfigurado ? (
            <Button type="button" asChild className="w-fit">
              <a href="/api/v1/canal-instagram/conectar">{t("Conectar Instagram")}</a>
            </Button>
          ) : (
            <p className="text-xs text-destructive">
              {t("O app do Instagram ainda não foi configurado pelo administrador da plataforma.")}
            </p>
          )}
        </Card>
      )}

      {conta ? (
        <Card className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("IA no Instagram")}</h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Como todo canal novo, o Instagram nasce com a IA fechada. Para testar, ponha o @ de quem vai testar em Configurar acesso da IA e escolha este canal na configuração do agente. Fora da lista, a IA não responde ninguém.",
            )}
          </p>
          <ChannelAiAccess channelId={conta.id} phoneTesting={false} handleTesting />
        </Card>
      ) : null}

      {plataforma ? (
        <Card className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("Para o administrador da plataforma")}</h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "No painel da Meta, app Nautilus CRM, em Configuração da API com login do Instagram: cole a URL e o código abaixo em Configurar webhooks, e a URL de retorno nas URIs de redirecionamento do login.",
            )}
          </p>
          <Copiavel rotulo={t("URL de callback do webhook")} valor={plataforma.urlDoWebhook} />
          <Copiavel rotulo={t("Verificar token")} valor={plataforma.tokenDeVerificacao} />
          <Copiavel rotulo={t("URI de redirecionamento do login")} valor={plataforma.urlDoRetorno} />
        </Card>
      ) : null}
    </div>
  );
}
