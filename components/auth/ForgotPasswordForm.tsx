"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";

import { useT } from "@/hooks/i18n/useT";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@/lib/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset } from "@/app/actions/auth/requestPasswordReset";
import { AvisoSemResposta, useEnvioComTeto } from "@/components/auth/teto-da-espera";
import { AVISO_DE_ERRO, BLOCO_DE_RETORNO, ERRO_DO_CAMPO } from "@/components/auth/MolduraDeAcesso";

export function ForgotPasswordForm() {
  const t = useT();
  const { pendente: isPending, semResposta, enviar } = useEnvioComTeto();
  const [serverError, setServerError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = (values: ForgotPasswordInput) => {
    setServerError(null);
    void enviar(
      () => requestPasswordReset(values),
      (res) => {
        if (res.ok) {
          setSent(true);
          return;
        }
        if (res.error === "rate_limited") {
          setServerError(t("Muitas tentativas. Aguarde alguns minutos."));
        } else if (res.error === "validation_error") {
          setServerError(t("Email inválido. Confira o campo."));
        } else if (res.error === "smtp_not_configured") {
          // #2755 — sem SMTP a instalação não envia e-mail NENHUM: dizer
          // "tente novamente" mandava quem esqueceu a senha repetir um gesto que
          // nunca vai funcionar. Dizemos o que é, e quem resolve é o administrador.
          setServerError(
            t(
              "A recuperação de senha não está disponível nesta instalação: sem SMTP configurado não sai e-mail nenhum. Contate o administrador para configurar em /admin/email.",
            ),
          );
        } else {
          setServerError(t("Não foi possível enviar o e-mail. Tente novamente."));
        }
      },
    );
  };

  if (sent) {
    return (
      <div className={`space-y-2 ${BLOCO_DE_RETORNO}`} role="status">
        <p className="text-[15px] font-semibold text-foreground lg:text-sm">
          {t("Verifique seu e-mail")}
        </p>
        <p className="text-sm text-muted-foreground">
          {t("Se existir uma conta com esse e-mail, enviamos um link para redefinir a senha.")}
        </p>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="email">{t("Email")}</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          autoFocus
          aria-invalid={errors.email ? true : undefined}
          {...register("email")}
        />
        {errors.email && <p className={ERRO_DO_CAMPO}>{t(errors.email.message ?? "")}</p>}
      </div>
      {serverError && (
        <div className={AVISO_DE_ERRO} role="alert">
          {serverError}
        </div>
      )}
      {semResposta && <AvisoSemResposta />}
      <Button type="submit" className="w-full" disabled={isPending}>
        {isPending ? t("Enviando...") : t("Enviar link de redefinição")}
      </Button>
    </form>
  );
}
