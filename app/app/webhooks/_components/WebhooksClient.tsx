"use client";
import * as React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { SourcesTab } from "./SourcesTab";
import { EsqueletoDasAutomacoes, RulesTab } from "./RulesTab";
import { ActivityTab } from "./ActivityTab";
import { CapturasTab } from "./CapturasTab";
import { useT } from "@/hooks/i18n/useT";
import { ClockCounterClockwise, DownloadSimple, TreeStructure, Users } from "@/lib/ui/icons";

/** As abas que um link pode abrir direto (`/app/webhooks?aba=automacoes`, a volta do designer). */
const ABAS = { receber: "sources", leads: "capturas", automacoes: "rules", atividade: "activity" } as const;
export type AbaDosWebhooks = keyof typeof ABAS;

export function WebhooksClient({ abaInicial }: { abaInicial?: AbaDosWebhooks }) {
  const t = useT();
  // Nautilus: a tela abre nas automações, que vêm primeiro.
  // Radix Tabs gera ids via useId; com SSR streamado (Next 15) os ids divergem
  // entre server e client e o React acusa hydration mismatch. Nenhuma outra
  // página do app SSRa Tabs no primeiro paint (todas montam pós-fetch) —
  // seguimos o mesmo padrão: skeleton no SSR, Tabs após mount.
  const mounted = React.useSyncExternalStore(
    React.useCallback(() => () => {}, []),
    () => true,
    () => false,
  );

  if (!mounted) {
    // O esqueleto tem a altura da fila de abas e do que vem embaixo, para a
    // tela não pular no primeiro paint. No computador a fila tem 36px (`h-9`).
    // Abaixo de `lg` a aba tem 44px (`min-h-11` do trigger) e a lista quebra
    // linha: uma fila = 44 + 8 do `p-1` = 52px. Abaixo de `sm` (a 390px) as
    // quatro abas viram DUAS filas, 96px (abaixo de `md` os ícones somem, então
    // a conta é a mesma de antes). A largura de 580px é estimada pelas classes (quatro
    // rótulos com ícone), não medida; ela não empurra nada, só o `max-w-full`
    // impede que passe da tela no celular.
    return (
      <div className="flex-1 space-y-6">
        <Skeleton className="h-24 w-[580px] max-w-full rounded-2xl sm:h-[52px] sm:rounded-full lg:h-9" />
        {abaInicial === undefined || abaInicial === "automacoes" ? <EsqueletoDasAutomacoes /> : null}
      </div>
    );
  }

  // Ícone só a partir de `md`: abaixo disso a fila fica com a largura de antes.
  const icone = "max-md:hidden";
  return (
    <Tabs defaultValue={abaInicial ? ABAS[abaInicial] : "rules"} className="flex-1">
      {/* No celular a fila quebra em duas linhas (nenhuma aba rola escondida), e
          aí o trilho deixa de ser pílula. */}
      <TabsList className="h-auto flex-wrap justify-start max-sm:rounded-2xl">
        <TabsTrigger value="rules" className="gap-1.5">
          <TreeStructure size={16} aria-hidden className={icone} />
          {t("Automações")}
        </TabsTrigger>
        <TabsTrigger value="sources" className="gap-1.5">
          <DownloadSimple size={16} aria-hidden className={icone} />
          {t("Receber dados")}
        </TabsTrigger>
        <TabsTrigger value="capturas" className="gap-1.5">
          <Users size={16} aria-hidden className={icone} />
          {t("Contatos recebidos")}
        </TabsTrigger>
        <TabsTrigger value="activity" className="gap-1.5">
          <ClockCounterClockwise size={16} aria-hidden className={icone} />
          {t("Atividade")}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="sources"><SourcesTab /></TabsContent>
      <TabsContent value="capturas"><CapturasTab /></TabsContent>
      <TabsContent value="rules"><RulesTab /></TabsContent>
      <TabsContent value="activity"><ActivityTab /></TabsContent>
    </Tabs>
  );
}
