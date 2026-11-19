"use client";

import { useState } from "react";
import { toast } from "sonner";

import { useT } from "@/hooks/i18n/useT";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useTeamInvites, type TeamInvite } from "@/hooks/team/useTeamInvites";
import { useTeamMembers } from "@/hooks/team/useTeamMembers";
import { useResendInvite } from "@/hooks/team/useResendInvite";
import { useRevokeInvite } from "@/hooks/team/useRevokeInvite";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListaAgrupada } from "@/components/ui/lista-agrupada";
import { EmptyState } from "@/components/empty/EmptyState";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ArrowsClockwise, Copy, DotsThree, EnvelopeSimple, Warning } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";
import { copyToClipboard } from "@/lib/clipboard";
import type { StatusConvite } from "@/lib/team/convite-status";
import { rotuloDoPapel } from "@/lib/auth/types";

interface Props {
  /** admin: mostra as ações de reenviar/revogar. Manager só lê. */
  canManage: boolean;
}

const BADGE_VARIANT: Record<StatusConvite, "default" | "outline" | "secondary" | "destructive"> = {
  aceito: "default",
  pendente: "outline",
  expirado: "secondary",
  revogado: "destructive",
};

/** O cartão dos convites: a mesma caixa carregando, com erro e com dados. */
const CARTAO = "flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-sm sm:p-5";

export function TeamInvitesClient({ canManage }: Props) {
  const t = useT();
  const tagDoIdioma = useTagDeIdioma();
  const { data, isLoading, isError, refetch, isFetching } = useTeamInvites();
  // Esta seção fica abaixo da lista de membros, que carrega por conta própria.
  // Se os convites aparecem antes, a lista chega depois e empurra a linha para
  // baixo, com o menu Ações já aberto e a rolagem travada por ele: medido em
  // 1280x720, Revogar terminava em y=755 e a roda do mouse não o alcançava.
  // Mesma chave de consulta, então não há requisição a mais.
  const membros = useTeamMembers();
  const resend = useResendInvite();
  const revoke = useRevokeInvite();

  const [revokeDialog, setRevokeDialog] = useState<TeamInvite | null>(null);

  const STATUS_LABEL: Record<StatusConvite, string> = {
    aceito: t("Aceito"),
    pendente: t("Pendente"),
    expirado: t("Expirado"),
    revogado: t("Revogado"),
  };

  async function copyLink(url: string) {
    // Helper do repo (funciona em http://IP, self-host sem TLS), nunca a API crua.
    if (await copyToClipboard(url)) toast.success(t("Link do convite copiado."));
    else toast.error(t("Não foi possível copiar. Copie da barra do navegador."));
  }

  if (isLoading || membros.isLoading) {
    // O esqueleto ocupa a altura do cartão com uma linha: o título, a
    // explicação e a linha do convite.
    return (
      <section aria-busy className={CARTAO} data-testid="convites-carregando">
        <span className="sr-only">{t("Carregando…")}</span>
        <span className="ds-esqueleto block h-5 w-28 rounded-full" />
        <span className="ds-esqueleto block h-4 w-3/5 rounded-full" />
        <span className="ds-esqueleto block h-14 w-full rounded-lg" />
      </section>
    );
  }
  if (isError) {
    return (
      <section
        role="alert"
        className={cn(CARTAO, "sm:flex-row sm:items-center sm:justify-between")}
      >
        <p className="text-sm text-destructive">{t("Erro ao carregar convites.")}</p>
        <Button variant="outline" size="sm" carregando={isFetching} onClick={() => void refetch()}>
          {t("Tentar de novo")}
        </Button>
      </section>
    );
  }
  const invites = data?.data ?? [];

  const interfaceDo = (inv: TeamInvite) =>
    inv.interface_settings?.destinos
      ? t("Personalizada")
      : inv.interface_settings?.preset === "simplificada"
        ? t("Simplificada")
        : t("Completa");

  return (
    <section className={CARTAO}>
      <div>
        <h2 className="ds-titulo-de-cartao">{t("Convites")}</h2>
        <p className="max-w-3xl text-[13px] leading-snug text-muted-foreground">
          {t("Convites enviados e seu status. Um convite aceito vira membro na lista acima.")}
        </p>
      </div>

      <ListaAgrupada
        semCartao
        data-testid="lista-de-convites"
        vazio={
          <EmptyState
            icon={EnvelopeSimple}
            headline={t("Nenhum convite enviado.")}
            // Sem botão aqui (revisão de 19/11/2026): a tela já tem o "Convidar"
            // do cabeçalho e o cartão tracejado "Convidar pessoa" na equipe;
            // um terceiro convite na mesma tela só competia com eles.
          />
        }
      >
        {invites.map((inv) => {
          const emAberto = inv.status === "pendente" || inv.status === "expirado";
          return (
            <li
              key={inv.id}
              data-testid="convite"
              className="flex items-start gap-3 border-b border-border py-3 last:border-b-0"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 text-[15px] leading-snug font-semibold wrap-anywhere lg:text-sm">
                    {inv.email}
                  </span>
                  <Badge variant="secondary" className="whitespace-nowrap">
                    {t(rotuloDoPapel(inv.role))}
                  </Badge>
                  <Badge variant={BADGE_VARIANT[inv.status]} className="whitespace-nowrap">
                    {STATUS_LABEL[inv.status]}
                  </Badge>
                </div>
                <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-snug text-muted-foreground">
                  <div className="flex gap-1">
                    <dt>{t("Interface")}</dt>
                    <dd className="text-foreground">{interfaceDo(inv)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>{t("E-mail enviado")}</dt>
                    <dd>
                      {inv.email_dispatched ? (
                        <span className="text-foreground">{t("Sim")}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-destructive">
                          <Warning size={14} weight="fill" aria-hidden />
                          {t("Não saiu")}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>{t("Enviado em")}</dt>
                    <dd className="text-foreground">
                      {new Date(inv.last_sent_at).toLocaleString(tagDoIdioma)}
                      {inv.resend_count > 0 ? (
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({t("reenviado")} {inv.resend_count}×)
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>{t("Expira em")}</dt>
                    <dd className="text-foreground">
                      {inv.status === "aceito"
                        ? "—"
                        : new Date(inv.expires_at).toLocaleString(tagDoIdioma)}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>{t("Convidado por")}</dt>
                    <dd className="text-foreground">{inv.inviter_name ?? "—"}</dd>
                  </div>
                </dl>
                {!inv.email_dispatched && emAberto && inv.accept_url ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-fit gap-1"
                    onClick={() => copyLink(inv.accept_url!)}
                  >
                    <Copy size={14} aria-hidden />
                    {t("Copiar link")}
                  </Button>
                ) : null}
              </div>
              {canManage && emAberto ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0"
                      aria-label={t("Ações")}
                    >
                      <DotsThree size={20} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={resend.isPending}
                      onClick={async () => {
                        try {
                          await resend.mutateAsync(inv.id);
                          toast.success(t("Convite reenviado."));
                        } catch {
                          /* showApiError já disparou */
                        }
                      }}
                    >
                      <ArrowsClockwise size={16} />
                      {t("Reenviar")}
                    </DropdownMenuItem>
                    {inv.accept_url ? (
                      <DropdownMenuItem onClick={() => copyLink(inv.accept_url!)}>
                        <Copy size={16} />
                        {t("Copiar link")}
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onClick={() => setRevokeDialog(inv)}
                    >
                      {t("Revogar")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </li>
          );
        })}
      </ListaAgrupada>

      <Dialog open={!!revokeDialog} onOpenChange={(o) => !o && setRevokeDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Revogar convite")}</DialogTitle>
            <DialogDescription>
              {revokeDialog?.email}{" "}
              {t("não poderá mais usar este convite para entrar. Você pode enviar um novo depois.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRevokeDialog(null)}>
              {t("Cancelar")}
            </Button>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={async () => {
                if (!revokeDialog) return;
                try {
                  await revoke.mutateAsync(revokeDialog.id);
                  toast.success(t("Convite revogado."));
                  setRevokeDialog(null);
                } catch {
                  /* showApiError já disparou */
                }
              }}
            >
              {t("Revogar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
