"use client";
/**
 * Nautilus: a tela do e-mail como canal. Lê e grava por `/api/v1/canal-email`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { ChannelAiAccess } from "@/components/connections/ChannelAiAccess";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { EsqueletoDeAjuste } from "@/components/nautilus/EsqueletoDeAjuste";
import { FORMA_DO_AJUSTE } from "@/lib/nautilus/esqueletos-de-ajuste";

interface Caixa {
  id: string;
  endereco: string;
  nome: string | null;
  imapHost: string | null;
  smtpHost: string | null;
  ultimaLeitura: string | null;
  erro: string | null;
  status: string;
}
interface Modelo {
  rotulo: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

const CHAVE = ["canal-email"] as const;
const CAMPO =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus:ring-1 focus:ring-ring focus:outline-hidden";

export function CanalDeEmailClient() {
  const t = useT();
  const tag = useTagDeIdioma();
  const qc = useQueryClient();
  const estado = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiClient.get<{ data: { caixa: Caixa | null; modelos: Record<string, Modelo> } }>("/api/v1/canal-email"),
    select: (r) => r.data,
  });
  const [form, setForm] = useState({
    modelo: "gmail",
    endereco: "",
    nome: "",
    usuario: "",
    senhaApp: "",
    imapHost: "imap.gmail.com",
    imapPort: 993,
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
  });
  const [confirmandoSair, setConfirmandoSair] = useState(false);

  const conectar = useMutation({
    mutationFn: () =>
      apiClient.post("/api/v1/canal-email", {
        endereco: form.endereco,
        nome: form.nome,
        ...(form.usuario.trim() ? { usuario: form.usuario } : {}),
        senha: form.senhaApp,
        imapHost: form.imapHost,
        imapPort: Number(form.imapPort),
        smtpHost: form.smtpHost,
        smtpPort: Number(form.smtpPort),
      }),
    onError: showApiError,
    onSuccess: () => {
      setForm((f) => ({ ...f, senhaApp: "" }));
      void qc.invalidateQueries({ queryKey: CHAVE });
      toast.success(t("Caixa conectada. Os e-mails que chegarem a partir de agora aparecem em Conversas."));
    },
  });
  const desconectar = useMutation({
    mutationFn: () => apiClient.delete("/api/v1/canal-email"),
    onError: showApiError,
    onSuccess: () => {
      setConfirmandoSair(false);
      void qc.invalidateQueries({ queryKey: CHAVE });
      toast.success(t("Caixa desconectada."));
    },
  });

  if (estado.isLoading || !estado.data) {
    return <EsqueletoDeAjuste semCabecalho blocos={FORMA_DO_AJUSTE["/app/settings/email"]} />;
  }
  const { caixa, modelos } = estado.data;

  const escolherModelo = (id: string) => {
    const m = modelos[id];
    setForm((f) => (m ? { ...f, modelo: id, imapHost: m.imapHost, imapPort: m.imapPort, smtpHost: m.smtpHost, smtpPort: m.smtpPort } : { ...f, modelo: id }));
  };
  const campo = (rotulo: string, chave: keyof typeof form, extra: Record<string, unknown> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`email-${chave}`}>{rotulo}</Label>
      <Input
        id={`email-${chave}`}
        value={String(form[chave])}
        onChange={(e) => setForm((f) => ({ ...f, [chave]: e.target.value }))}
        {...extra}
      />
    </div>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {caixa ? (
        <Card className="space-y-2 p-4" data-testid="caixa-conectada">
          <h2 className="text-sm font-semibold">{t("Caixa conectada")}</h2>
          <p className="text-sm">
            {caixa.nome ? `${caixa.nome} · ` : ""}
            {caixa.endereco}
          </p>
          <p className="text-xs text-muted-foreground">
            {caixa.ultimaLeitura
              ? `${t("Última leitura")}: ${new Date(caixa.ultimaLeitura).toLocaleString(tag)}`
              : t("A primeira leitura acontece em até um minuto.")}
          </p>
          {caixa.erro ? <p className="text-xs text-destructive">{`${t("A última leitura falhou")}: ${caixa.erro}`}</p> : null}
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            disabled={desconectar.isPending}
            onClick={() => (confirmandoSair ? desconectar.mutate() : setConfirmandoSair(true))}
          >
            {confirmandoSair ? t("Confirmar: desconectar a caixa") : t("Desconectar")}
          </Button>
        </Card>
      ) : null}

      <Card className="space-y-4 p-4">
        <h2 className="text-sm font-semibold">{caixa ? t("Trocar a caixa ou a senha") : t("Conectar a caixa")}</h2>
        <p className="text-xs text-muted-foreground">
          {t(
            "Use uma senha de app, não a senha normal da conta. No Gmail ela exige a verificação em duas etapas ligada e sai em myaccount.google.com/apppasswords. A senha fica cifrada e não aparece mais na tela.",
          )}
        </p>
        <div className="space-y-1">
          <Label htmlFor="email-modelo">{t("Provedor")}</Label>
          <select id="email-modelo" className={CAMPO} value={form.modelo} onChange={(e) => escolherModelo(e.target.value)}>
            {Object.entries(modelos).map(([id, m]) => (
              <option key={id} value={id}>
                {m.rotulo}
              </option>
            ))}
            <option value="outro">{t("Outro (preencher os servidores)")}</option>
          </select>
        </div>
        {campo(t("Endereço da caixa"), "endereco", { type: "email", placeholder: "contato@suaempresa.com.br" })}
        {campo(t("Nome que aparece para o cliente"), "nome", { placeholder: t("Ex.: Clínica Bem Estar") })}
        <div className="space-y-1">
          <Label htmlFor="email-senha-de-app">{t("Senha de app")}</Label>
          <Input
            id="email-senha-de-app"
            type="password"
            autoComplete="new-password"
            value={form.senhaApp}
            onChange={(e) => setForm((f) => ({ ...f, senhaApp: e.target.value }))}
          />
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground">{t("Servidores e usuário (avançado)")}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {campo(t("Usuário (em branco = o endereço)"), "usuario")}
            <span />
            {campo(t("Servidor IMAP"), "imapHost")}
            {campo(t("Porta IMAP"), "imapPort", { type: "number" })}
            {campo(t("Servidor SMTP"), "smtpHost")}
            {campo(t("Porta SMTP"), "smtpPort", { type: "number" })}
          </div>
        </details>
        <Button
          type="button"
          onClick={() => conectar.mutate()}
          disabled={conectar.isPending || !form.endereco.trim() || !form.nome.trim() || form.senhaApp.length < 4}
        >
          {conectar.isPending ? t("Testando…") : t("Testar e conectar")}
        </Button>
      </Card>

      {caixa ? (
        <Card className="space-y-3 p-4">
          <h2 className="text-sm font-semibold">{t("IA no e-mail")}</h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "Como todo canal novo, o e-mail nasce com a IA fechada. Para o agente responder e-mails, abra a IA abaixo e escolha este canal na configuração do agente.",
            )}
          </p>
          <ChannelAiAccess channelId={caixa.id} phoneTesting={false} />
        </Card>
      ) : null}
    </div>
  );
}
