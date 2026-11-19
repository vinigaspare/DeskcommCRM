"use client";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { InterfaceEditor } from "@/components/team/InterfaceEditor";
import {
  INTERFACE_COMPLETA,
  interfaceSettingsSchema,
  interfaceTemDestino,
} from "@/lib/navigation/interface";
import { useState } from "react";
import { toast } from "sonner";

import { useT } from "@/hooks/i18n/useT";
import { useInviteMembers } from "@/hooks/team/useInviteMembers";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ROLES, type Role } from "@/lib/schemas/team";
import { rotuloDoPapel } from "@/lib/auth/types";
import { descreverMotivoDaFalha } from "./motivo-da-falha";
import { ApiError } from "@/lib/api/types";

interface ResultState {
  sent: Array<{ email: string; accept_url: string; email_dispatched: boolean; expires_at: string }>;
  failed: Array<{ email: string; reason: string }>;
}

/** O cartão da base E, igual nos dois lados da tela. */
const CARTAO = "rounded-xl bg-surface p-4 shadow-sm sm:p-5";

/** O botão de enviar mora no cabeçalho e aponta para este formulário pelo `form`. */
const ID_DO_FORMULARIO = "formulario-de-convite";

export function InviteForm() {
  const t = useT();
  const [emailsRaw, setEmailsRaw] = useState("");
  const [settings, setSettings] = useState(INTERFACE_COMPLETA);
  const [role, setRole] = useState<Role>("agent");
  const [result, setResult] = useState<ResultState | null>(null);
  const [limiteDoPlano, setLimiteDoPlano] = useState<string | null>(null);
  const invite = useInviteMembers();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const emails = emailsRaw
      .split(/[\n,;]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const unique = Array.from(new Set(emails));
    if (unique.length === 0) {
      toast.error(t("Adicione ao menos um email."));
      return;
    }
    if (unique.length > 20) {
      toast.error(t("Máximo 20 emails por convite."));
      return;
    }
    setLimiteDoPlano(null);
    try {
      const res = await invite.mutateAsync({
        invitations: unique.map((email) => ({ email, role, interface_settings: settings })),
      });
      setResult(res.data);
      const ok = res.data.sent.length;
      const ko = res.data.failed.length;
      toast.success(
        `${ok} ${t("convite(s) enviado(s)")}${ko > 0 ? `, ${ko} ${t("falha(s).")}` : "."}`,
      );
      setEmailsRaw("");
    } catch (err) {
      // showApiError já mostrou o toast. O limite do plano FICA na tela: a frase
      // (já no idioma de quem clicou) é a saída — remover alguém ou pedir a troca.
      if (err instanceof ApiError && err.code === "plan_limit_reached")
        setLimiteDoPlano(err.message);
    }
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {/* DESIGN §22: a tela tem um único envio, então ele vai para o cabeçalho
          (como Perfil e Marca). No pé do cartão ele ficava abaixo da dobra a
          900px (revisão de 19/11/2026). Mesmo handler, mesma regra de desligar. */}
      <NoCabecalho>
        <Button
          type="submit"
          form={ID_DO_FORMULARIO}
          disabled={
            invite.isPending ||
            !interfaceSettingsSchema.safeParse(settings).success ||
            !interfaceTemDestino(settings, role)
          }
        >
          {invite.isPending ? t("Enviando…") : t("Enviar convites")}
        </Button>
      </NoCabecalho>
      <form id={ID_DO_FORMULARIO} onSubmit={onSubmit} className={`${CARTAO} space-y-4`}>
        <div>
          <h3 className="ds-titulo-de-cartao">{t("Quem você quer convidar")}</h3>
          <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
            {t("Cole até 20 e-mails (um por linha) e escolha o papel de todos.")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="emails">Emails</Label>
          <Textarea
            id="emails"
            value={emailsRaw}
            onChange={(e) => setEmailsRaw(e.target.value)}
            // 4 linhas: com 8 a caixa tinha 234px no celular para um exemplo de duas.
            rows={4}
            placeholder={"alice@empresa.com\nbob@empresa.com"}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="role">{t("Papel")}</Label>
          <Select value={role} onValueChange={(v) => setRole(v as Role)}>
            <SelectTrigger id="role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  {t(rotuloDoPapel(r))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <InterfaceEditor
          value={settings}
          onChange={setSettings}
          role={role}
          disabled={invite.isPending}
        />
        {limiteDoPlano && (
          <p
            role="alert"
            data-testid="convite-limite-do-plano"
            className="rounded-lg bg-warning-bg p-3 text-sm text-warning-fg"
          >
            {limiteDoPlano}
          </p>
        )}
      </form>

      <div className={`${CARTAO} space-y-4`} aria-live="polite">
        <h3 className="ds-titulo-de-cartao">{t("Resultado do envio")}</h3>
        {result ? (
          <>
            {result.sent.length > 0 ? (
              <section>
                <h2 className="text-sm font-semibold">
                  {t("Enviados")} ({result.sent.length})
                </h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {result.sent.map((s) => (
                    <li key={s.email} className="rounded-lg bg-surface-elevated p-3">
                      <div className="font-medium">{s.email}</div>
                      <div className="text-xs text-muted-foreground">
                        {s.email_dispatched
                          ? t("Email enviado.")
                          : t("Resend não configurado — link copiável abaixo (DEV).")}
                      </div>
                      {!s.email_dispatched ? (
                        <code className="mt-1 block text-xs break-all">{s.accept_url}</code>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {result.failed.length > 0 ? (
              <section>
                <h2 className="text-sm font-semibold text-destructive">
                  {t("Falhas")} ({result.failed.length})
                </h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {result.failed.map((f) => (
                    <li key={f.email}>
                      <span className="font-medium">{f.email}</span>{" "}
                      <span className="text-muted-foreground">
                        — {t(descreverMotivoDaFalha(f.reason))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("Resultados aparecerão aqui após o envio.")}
          </p>
        )}
      </div>
    </div>
  );
}
