"use client";
/**
 * NAUTILUS: O QUADRO "E-MAIL DE CAMPANHAS" — o domínio de envio da empresa.
 *
 * A empresa digita o domínio, o CRM cria no serviço de e-mail e mostra os
 * registros DNS para pôr no provedor do domínio (Registro.br, Hostinger,
 * Cloudflare…). "Conferir" pede a verificação de novo. Campanha de e-mail só
 * sai de domínio verificado.
 *
 * O domínio que ainda não verificou mostra até quando pode verificar (depois
 * disso ele sai da lista sozinho) e tem o botão Remover.
 *
 * Embaixo, para o administrador da plataforma, o webhook que traz entregue,
 * aberto, clicado e devolvido de volta para as métricas.
 */
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useCadastrarWebhookDoEmail,
  useConectarDominio,
  useConferirDominio,
  useDominiosDeEmail,
  useRemoverDominio,
  useWebhookDoEmail,
  type DominioDeEmail,
} from "@/hooks/email/useDominiosDeEmail";
import { useT } from "@/hooks/i18n/useT";
import { copyToClipboard } from "@/lib/clipboard";
import { tagDeIdioma } from "@/lib/i18n/datas";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { cn } from "@/lib/utils";

function SeloDoStatus({ status }: { status: string }) {
  const t = useT();
  const verificado = status === "verified";
  const falhou = status === "failed" || status === "partially_failed";
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs font-medium",
        verificado
          ? "bg-success/15 text-success-fg"
          : falhou
            ? "bg-destructive/10 text-destructive"
            : "bg-warning/15 text-warning-fg",
      )}
    >
      {verificado ? t("Verificado") : falhou ? t("Falhou") : t("Aguardando o DNS")}
    </span>
  );
}

function Registros({ dominio }: { dominio: DominioDeEmail }) {
  const t = useT();
  const registros = Array.isArray(dominio.registros) ? dominio.registros : [];
  if (registros.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1 pr-2 font-medium">{t("Tipo")}</th>
            <th className="py-1 pr-2 font-medium">{t("Nome")}</th>
            <th className="py-1 pr-2 font-medium">{t("Valor")}</th>
            <th className="py-1 font-medium">{t("Situação")}</th>
          </tr>
        </thead>
        <tbody>
          {registros.map((r, i) => (
            <tr key={`${r.tipo}-${r.nome}-${i}`} className="border-t border-border align-top">
              <td className="py-1 pr-2 font-mono">
                {r.tipo}
                {r.prioridade !== undefined ? ` ${r.prioridade}` : ""}
              </td>
              <td className="py-1 pr-2 font-mono break-all">{r.nome}</td>
              <td className="py-1 pr-2 font-mono break-all">
                <button
                  type="button"
                  className="text-left hover:underline"
                  title={t("Copiar")}
                  onClick={() => {
                    void copyToClipboard(r.valor).then((ok) => ok && toast.success(t("Copiado")));
                  }}
                >
                  {r.valor}
                </button>
              </td>
              <td className="py-1">{r.status === "verified" ? "✓" : r.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DominiosDeEmail() {
  const t = useT();
  const dominios = useDominiosDeEmail();
  const conectar = useConectarDominio();
  const conferir = useConferirDominio();
  const remover = useRemoverDominio();
  const idioma = useIdioma();
  const webhook = useWebhookDoEmail();
  const cadastrarWebhook = useCadastrarWebhookDoEmail();
  const [novo, setNovo] = useState("");

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h3 className="ds-titulo-de-cartao text-foreground">{t("E-mail de campanhas")}</h3>
        <p className="text-sm text-muted-foreground">
          {t(
            "As campanhas de e-mail saem do domínio da sua empresa. Adicione o domínio, ponha os registros abaixo no provedor dele e clique em Conferir.",
          )}
        </p>
      </div>

      {(dominios.data ?? []).map((d) => (
        <div key={d.id} className="space-y-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-medium">{d.dominio}</span>
              <SeloDoStatus status={d.status} />
            </div>
            {d.status !== "verified" && (
              <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={remover.isPending}
                onClick={() => {
                  if (!window.confirm(t("Remover este domínio? Ele sai da lista e da conta de e-mail da plataforma."))) return;
                  remover.mutate(d.id, { onSuccess: () => toast.success(t("Domínio removido")) });
                }}
              >
                {t("Remover")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={conferir.isPending}
                onClick={() =>
                  conferir.mutate(d.id, {
                    onSuccess: (r) =>
                      r.data.status === "verified"
                        ? toast.success(t("Domínio verificado"))
                        : toast.info(t("Ainda não verificou. O DNS pode levar algumas horas para propagar.")),
                  })
                }
              >
                {conferir.isPending ? t("Conferindo…") : t("Conferir")}
              </Button>
              </div>
            )}
          </div>
          {d.status !== "verified" && d.expira_em && (
            <p className="text-xs text-muted-foreground">
              {t("Se o DNS não conferir até")}{" "}
              {new Date(d.expira_em).toLocaleDateString(tagDeIdioma(idioma), { day: "2-digit", month: "2-digit", year: "numeric" })}
              {", "}
              {t("o domínio sai da lista e pode ser adicionado de novo.")}
            </p>
          )}
          {d.status !== "verified" && <Registros dominio={d} />}
        </div>
      ))}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!novo.trim()) return;
          conectar.mutate(novo.trim(), {
            onSuccess: () => {
              setNovo("");
              toast.success(t("Domínio adicionado. Agora ponha os registros no provedor do domínio."));
            },
          });
        }}
      >
        <div className="min-w-56 flex-1 space-y-1">
          <Label htmlFor="novo-dominio">{t("Domínio")}</Label>
          <Input
            id="novo-dominio"
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            placeholder={t("suaempresa.com.br")}
          />
        </div>
        <Button type="submit" disabled={!novo.trim() || conectar.isPending}>
          {conectar.isPending ? t("Adicionando…") : t("Adicionar domínio")}
        </Button>
      </form>

      {webhook.data && (
        <div className="space-y-1 border-t border-border pt-3 text-sm">
          <p className="font-medium">{t("Eventos dos e-mails")}</p>
          {webhook.data.cadastrado ? (
            <p className="text-muted-foreground">
              {t("Entregue, aberto, clicado e devolvido voltam para as métricas de cada campanha.")}
            </p>
          ) : (
            <p className="text-warning-fg">
              {t("Sem o webhook, as campanhas mostram só os enviados: entregue, aberto e devolvido não voltam.")}
            </p>
          )}
          {webhook.data.pode_cadastrar && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cadastrarWebhook.isPending}
              onClick={() =>
                cadastrarWebhook.mutate(undefined, { onSuccess: () => toast.success(t("Webhook cadastrado")) })
              }
            >
              {webhook.data.cadastrado ? t("Cadastrar de novo") : t("Cadastrar o webhook")}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
