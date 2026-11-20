"use client";

import { useLocaleDeData } from "@/hooks/i18n/useLocaleDeData";

import type { Locale } from "date-fns";
import * as React from "react";
import { formatDistanceToNowStrict } from "date-fns";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, Pause, PlugsConnected, Plus } from "@/lib/ui/icons";
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { SeloDeAutoria } from "@/components/operacao/SeloDeAutoria";
import { useWebhookSources, type WebhookSourceRow } from "@/hooks/webhooks/useWebhookSources";
import { CreateSourceDialog } from "./CreateSourceDialog";
import { SourceDetail } from "./SourceDetail";
import { useT } from "@/hooks/i18n/useT";

function lastReceivedLabel(
  iso: string | null,
  t: (texto: string) => string,
  locale: Locale,
): string {
  if (!iso) return t("nunca recebeu");
  return `${t("último recebimento")} ${formatDistanceToNowStrict(new Date(iso), { addSuffix: true, locale: locale })}`;
}

export function SourcesTab() {
  const localeDaData = useLocaleDeData();
  const t = useT();
  const { data, isLoading } = useWebhookSources();
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<WebhookSourceRow | null>(null);

  const sources = data?.data ?? [];

  // Nesta aba o botão principal do cabeçalho é o de criar fonte.
  const botaoPrincipal = (
    <NoCabecalho>
      <Button type="button" onClick={() => setCreateOpen(true)} className="max-md:w-11 max-md:px-0">
        <Plus weight="bold" aria-hidden /> <span className="max-md:sr-only">{t("Nova fonte")}</span>
      </Button>
    </NoCabecalho>
  );

  if (isLoading) {
    return (
      <div className="grid gap-3 pt-2 md:grid-cols-2 xl:grid-cols-3" aria-hidden>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[112px] w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (sources.length === 0) {
    return (
      <div className="flex justify-center pt-6">
        <Card className="max-w-md">
          <CardHeader className="items-center text-center">
            <span className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <PlugsConnected size={24} aria-hidden />
            </span>
            <CardTitle className="ds-titulo-de-cartao">
              {t("Conecte sua landing page em 2 minutos")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <ol className="space-y-2 text-left text-sm text-muted-foreground">
              <li>{t("1. Crie uma fonte e diga em qual funil o contato entra.")}</li>
              <li>{t("2. Copie o endereço ou o formulário pronto.")}</li>
              <li>{t("3. Cole no seu site. Cada envio vira um negócio aqui dentro.")}</li>
            </ol>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus /> {t("Criar primeira fonte")}
            </Button>
          </CardContent>
        </Card>
        <CreateSourceDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={setSelected}
        />
        {selected ? (
          <SourceDetail
            source={selected}
            open={!!selected}
            onOpenChange={() => setSelected(null)}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4 pt-2">
      {botaoPrincipal}
      <h2 className="sr-only">{t("Receber dados")}</h2>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {sources.map((s) => (
          <li key={s.id}>
            {/* `border-border` sem largura não desenha borda: fica só o nome da
                classe, que é por onde as specs de tela acham o cartão. */}
            <Card
              className="relative flex h-full cursor-pointer flex-col gap-2 border-border p-4 transition-shadow duration-fast ease-out hover:shadow-md sm:p-5"
              onClick={() => setSelected(s)}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="min-w-0 text-[15px] leading-snug font-semibold text-text lg:text-sm">
                  {/* O nome é o botão de teclado; o cartão inteiro segue clicável. */}
                  <button
                    type="button"
                    className="rounded-sm text-left break-words focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(s);
                    }}
                  >
                    {s.name}
                  </button>
                </h3>
                <Badge
                  variant={s.is_active ? "success" : "neutral"}
                  className="gap-1 whitespace-nowrap"
                >
                  {s.is_active ? <Check size={12} aria-hidden /> : <Pause size={12} aria-hidden />}
                  {s.is_active ? t("Ativa") : t("Pausada")}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {lastReceivedLabel(s.last_received_at, t, localeDaData)}
              </p>
              {/* Desligada, ela para de receber contatos e ninguém do outro lado
                  é avisado — então quem a desligou entra na leitura do card. */}
              <SeloDeAutoria kind={s.last_change_actor_kind} em={s.last_change_at} />
            </Card>
          </li>
        ))}
      </ul>

      <CreateSourceDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={setSelected} />
      {selected ? (
        <SourceDetail source={selected} open={!!selected} onOpenChange={() => setSelected(null)} />
      ) : null}
    </div>
  );
}
