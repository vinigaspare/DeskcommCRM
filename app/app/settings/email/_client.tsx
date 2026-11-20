"use client";
/**
 * Nautilus: a tela do e-mail como canal. Lê e grava por `/api/v1/canal-email`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { ChannelAiAccess } from "@/components/connections/ChannelAiAccess";
import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { apiClient } from "@/lib/api/client";
import { CaretRight, EnvelopeSimple } from "@/lib/ui/icons";
import { SeletorNativo } from "@/components/settings/SeletorNativo";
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

export function CanalDeEmailClient() {
  const t = useT();
  const tag = useTagDeIdioma();
  const qc = useQueryClient();
  const estado = useQuery({
    queryKey: CHAVE,
    queryFn: () =>
      apiClient.get<{ data: { caixa: Caixa | null; modelos: Record<string, Modelo> } }>(
        "/api/v1/canal-email",
      ),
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
  // Com a caixa conectada, o formulário de troca só abre quando a pessoa pede.
  const [trocando, setTrocando] = useState(false);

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
      setTrocando(false);
      void qc.invalidateQueries({ queryKey: CHAVE });
      toast.success(
        t("Caixa conectada. Os e-mails que chegarem a partir de agora aparecem em Conversas."),
      );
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
    setForm((f) =>
      m
        ? {
            ...f,
            modelo: id,
            imapHost: m.imapHost,
            imapPort: m.imapPort,
            smtpHost: m.smtpHost,
            smtpPort: m.smtpPort,
          }
        : { ...f, modelo: id },
    );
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

  const mostrarFormulario = !caixa || trocando;

  return (
    <div className="flex w-full flex-col gap-4">
      {caixa ? (
        <Card
          className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5"
          data-testid="caixa-conectada"
        >
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-500">
            <EnvelopeSimple size={24} aria-hidden />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("Caixa conectada")}</h3>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 font-medium break-all">
                {caixa.nome ? `${caixa.nome} · ` : ""}
                {caixa.endereco}
              </span>
              {caixa.erro ? (
                <Badge variant="error" className="whitespace-nowrap">
                  {t("com erro")}
                </Badge>
              ) : caixa.ultimaLeitura ? (
                <Badge variant="success" className="whitespace-nowrap">
                  {t("recebendo")}
                </Badge>
              ) : null}
            </p>
            <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
              {caixa.ultimaLeitura
                ? `${t("Última leitura")}: ${new Date(caixa.ultimaLeitura).toLocaleString(tag)}`
                : t("A primeira leitura acontece em até um minuto.")}
            </p>
            {caixa.erro ? (
              <p className="text-[13px] leading-snug break-words text-destructive">{`${t("A última leitura falhou")}: ${caixa.erro}`}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              aria-expanded={trocando}
              onClick={() => setTrocando((v) => !v)}
            >
              {t("Trocar caixa")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              disabled={desconectar.isPending}
              onClick={() => (confirmandoSair ? desconectar.mutate() : setConfirmandoSair(true))}
            >
              {confirmandoSair ? t("Confirmar: desconectar a caixa") : t("Desconectar")}
            </Button>
          </div>
        </Card>
      ) : null}

      {mostrarFormulario ? (
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="space-y-1">
            <h3 className="ds-titulo-de-cartao text-foreground">
              {caixa ? t("Trocar a caixa ou a senha") : t("Conectar a caixa")}
            </h3>
            {caixa ? null : (
              <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
                {t(
                  "Conecte a caixa de e-mail da empresa. Os e-mails que chegarem a partir de agora viram conversa em Conversas, e a resposta sai pela mesma caixa, no mesmo fio, do endereço da empresa.",
                )}
              </p>
            )}
          </div>
          <p className="max-w-3xl rounded-lg bg-surface-elevated p-3 text-[13px] leading-snug text-muted-foreground">
            {t(
              "Use uma senha de app, não a senha normal da conta. No Gmail ela exige a verificação em duas etapas ligada. A senha fica cifrada e não aparece mais na tela.",
            )}{" "}
            <a
              href="https://myaccount.google.com/apppasswords"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-accent-700 underline underline-offset-2"
            >
              {t("Criar a senha de app no Google")}
            </a>
          </p>
          {/* Os campos param em 576px (revisão de 19/11/2026): na largura do
            cartão o endereço tinha 1.116px e a porta, 552px para 3 dígitos. */}
          <div className="max-w-xl space-y-4">
            <div className="space-y-1">
              <Label htmlFor="email-modelo">{t("Provedor")}</Label>
              <SeletorNativo
                id="email-modelo"
                value={form.modelo}
                onChange={(e) => escolherModelo(e.target.value)}
              >
                {Object.entries(modelos).map(([id, m]) => (
                  <option key={id} value={id}>
                    {m.rotulo}
                  </option>
                ))}
                <option value="outro">{t("Outro (preencher os servidores)")}</option>
              </SeletorNativo>
            </div>
            {campo(t("Endereço da caixa"), "endereco", {
              type: "email",
              placeholder: "contato@suaempresa.com.br",
            })}
            {campo(t("Nome que aparece para o cliente"), "nome", {
              placeholder: t("Ex.: Clínica Bem Estar"),
            })}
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
            <details className="group text-sm">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-muted-foreground lg:min-h-0 [&::-webkit-details-marker]:hidden">
                <CaretRight
                  size={14}
                  aria-hidden
                  className="transition-transform duration-fast group-open:rotate-90"
                />
                {t("Servidores e usuário (avançado)")}
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
                {campo(t("Usuário (em branco = o endereço)"), "usuario")}
                <span />
                {campo(t("Servidor IMAP"), "imapHost")}
                {campo(t("Porta IMAP"), "imapPort", { type: "number" })}
                {campo(t("Servidor SMTP"), "smtpHost")}
                {campo(t("Porta SMTP"), "smtpPort", { type: "number" })}
              </div>
            </details>
          </div>
          {/* Botão do cartão à direita, atrás de um fio, e com o porquê quando
            está travado (revisão de 19/11/2026). */}
          <div className="flex flex-row-reverse flex-wrap items-center gap-3 border-t border-border pt-4">
            <Button
              type="button"
              onClick={() => conectar.mutate()}
              disabled={
                conectar.isPending ||
                !form.endereco.trim() ||
                !form.nome.trim() ||
                form.senhaApp.length < 4
              }
              carregando={conectar.isPending}
            >
              {conectar.isPending ? t("Testando…") : t("Testar e conectar")}
            </Button>
            {!conectar.isPending &&
            (!form.endereco.trim() || !form.nome.trim() || form.senhaApp.length < 4) ? (
              <span className="text-xs text-muted-foreground">
                {t("Preencha o endereço, o nome e a senha de app.")}
              </span>
            ) : null}
          </div>
        </Card>
      ) : null}

      {caixa ? (
        <Card className="space-y-3 p-4 sm:p-5">
          <div className="space-y-1">
            <h3 className="ds-titulo-de-cartao text-foreground">{t("IA no e-mail")}</h3>
            <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
              {t(
                "Como todo canal novo, o e-mail nasce com a IA fechada. Para o agente responder e-mails, abra a IA abaixo e escolha este canal na configuração do agente.",
              )}
            </p>
          </div>
          <ChannelAiAccess channelId={caixa.id} phoneTesting={false} />
        </Card>
      ) : null}
    </div>
  );
}
