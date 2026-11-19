"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";
import { formatDistanceToNowStrict } from "date-fns";
import Link from "next/link";

import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useCase } from "@/hooks/ai/useCases";
import { STATUS_BADGE_VARIANT, STATUS_LABEL, caseEventLabel } from "@/lib/ai/case-copy";
import { useT } from "@/hooks/i18n/useT";
import { Sparkle } from "@/lib/ui/icons";
import { CaseChatPanel } from "./CaseChatPanel";
import { CaseReplyPanel } from "./CaseReplyPanel";

export function CaseDetail({ caseId }: { caseId: string | null }) {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data, isLoading } = useCase(caseId);

  if (caseId === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 py-16 text-center">
        <p className="text-sm font-medium">{t("Selecione um caso à esquerda")}</p>
        <p className="text-xs text-muted-foreground">
          {t("Os detalhes e a resposta aparecem aqui.")}
        </p>
      </div>
    );
  }

  if (isLoading || !data) {
    // O esqueleto ocupa a altura do que vai chegar: cabeçalho, resumo, decisão.
    return (
      <div aria-busy className="flex flex-col gap-4">
        <div className="ds-esqueleto h-[88px] rounded-xl" />
        <div className="ds-esqueleto h-[132px] rounded-xl" />
        <div className="ds-esqueleto h-[420px] rounded-xl" />
      </div>
    );
  }

  const nome = data.contact_name ?? t("Contato sem nome");

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto pb-1 break-words">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="flex min-w-0 items-center gap-3">
          <AvatarDoContato nome={nome} className="size-12" />
          <div className="min-w-0">
            <h2 className="ds-titulo-de-cartao truncate">{nome}</h2>
            <p className="text-xs text-muted-foreground">
              {data.contact_phone ?? t("Sem telefone")}
            </p>
            <Link
              className="relative text-xs text-accent underline underline-offset-4 pointer-coarse:inline-block pointer-coarse:before:absolute pointer-coarse:before:-inset-3.5 pointer-coarse:before:content-['']"
              href={`/app/inbox/${data.conversation_id}`}
            >
              {t("Ver conversa")}
            </Link>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.source === "guardrail_autofallback" ? (
            <Badge
              variant="neutral"
              className="whitespace-nowrap"
              title={t(
                "Aberto automaticamente pelo sistema — a IA prometeu passar pra humano mas não abriu o caso, então o sistema abriu por ela.",
              )}
            >
              {t("Aberto automaticamente")}
            </Badge>
          ) : null}
          <Badge variant={STATUS_BADGE_VARIANT[data.status]} className="whitespace-nowrap">
            {t(STATUS_LABEL[data.status])}
          </Badge>
        </div>
      </Card>

      {/* O pedido da IA em destaque: é a primeira coisa que quem decide lê. */}
      <div className="flex gap-3 rounded-xl bg-accent-soft p-4 sm:p-5">
        <Sparkle size={22} aria-hidden className="mt-0.5 shrink-0 text-accent-500" />
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-accent">{t("O que o cliente precisa")}</p>
            <p className="mt-1 text-[15px] leading-snug lg:text-sm">{data.summary}</p>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-accent">{t("Por que a IA travou")}</p>
            <p className="mt-1 text-[15px] leading-snug lg:text-sm">{data.blocker}</p>
          </div>
        </div>
      </div>

      <CaseReplyPanel caseId={data.id} status={data.status} />

      {/*
        DEPOIS da decisão, e a ordem é CONTRATO.

        `escalacao-ciclo.spec.ts` acha o campo de decisão por
        `page.locator("textarea").first()`. Subir o chat aqui faria o e2e
        digitar a decisão do atendente dentro da pergunta à IA — e os dois e2e
        que dependem desse localizador ficariam vermelhos com um sintoma que
        não aponta para este arquivo. Quem mede é `tests/unit/case-detail.test.tsx`.
      */}
      <CaseChatPanel caseId={data.id} />

      <Card className="p-4 sm:p-5">
        <h3 className="ds-titulo-de-cartao mb-3">{t("Linha do tempo")}</h3>
        <ul className="relative space-y-3 before:absolute before:top-2 before:bottom-2 before:left-[4px] before:w-0.5 before:rounded-full before:bg-border">
          {data.events.map((ev) => (
            <li key={ev.id} className="relative flex gap-3">
              <span
                aria-hidden
                className="mt-1.5 size-2.5 shrink-0 rounded-full bg-accent-500 ring-2 ring-surface"
              />
              <p className="min-w-0 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{t(caseEventLabel(ev))}</span>
                {ev.body ? <>: {ev.body}</> : null}
                {" · "}
                {formatDistanceToNowStrict(new Date(ev.created_at), {
                  addSuffix: true,
                  locale: localeDaData,
                })}
              </p>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
