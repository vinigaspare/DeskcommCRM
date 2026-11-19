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
const ABAS = {
  receber: "sources",
  leads: "capturas",
  automacoes: "rules",
  atividade: "activity",
} as const;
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

  // Aberta por link numa aba do fim da fila (`?aba=atividade`), a fila rola até
  // ela no celular, para a pessoa ver onde está.
  const fila = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const trilho = fila.current;
    const alvo = trilho?.querySelector<HTMLElement>('[data-state="active"]');
    if (!trilho || !alvo || trilho.scrollWidth <= trilho.clientWidth) return;
    trilho.scrollLeft = Math.max(0, alvo.offsetLeft - (trilho.clientWidth - alvo.offsetWidth) / 2);
  }, [mounted]);

  if (!mounted) {
    // O esqueleto tem a altura da fila de abas e do que vem embaixo, para a
    // tela não pular no primeiro paint. No computador a fila tem 36px (`h-9`);
    // abaixo de `lg` a aba tem 44px (`min-h-11`), mais 8 do `p-1` = 52px. A fila
    // não quebra mais linha: no celular ela rola para o lado (DESIGN.md 8).
    return (
      <div className="flex-1 space-y-6">
        <Skeleton className="h-[52px] w-[580px] max-w-full rounded-full lg:h-9" />
        {abaInicial === undefined || abaInicial === "automacoes" ? (
          <EsqueletoDasAutomacoes />
        ) : null}
      </div>
    );
  }

  // Ícone só a partir de `md`: abaixo disso a fila fica com a largura de antes.
  const icone = "max-md:hidden";
  // A aba ativa com a cara do controle segmentado da base E (azul sobre pílula
  // azulada), igual às abas da área logo acima. O `TabsTrigger` da fundação
  // ainda pinta a ativa em preto sobre branco.
  const aba =
    "gap-2 text-[15px] font-normal text-foreground data-[state=active]:bg-accent-50 data-[state=active]:text-accent-700 lg:text-sm";
  return (
    <Tabs defaultValue={abaInicial ? ABAS[abaInicial] : "rules"} className="flex-1">
      {/* Uma fila só, que rola para o lado no celular quando não cabe
          (DESIGN.md 8). Antes ela quebrava em duas linhas num bloco cinza alto. */}
      <TabsList ref={fila} className="h-auto [scrollbar-width:none] flex-nowrap justify-start">
        {/* "Fluxos", não "Automações": a aba de cima da casca já se chama
            Automações, e no celular as duas apareciam ativas, uma sobre a outra. */}
        <TabsTrigger value="rules" className={aba}>
          <TreeStructure size={20} aria-hidden className={icone} />
          {t("Fluxos")}
        </TabsTrigger>
        <TabsTrigger value="sources" className={aba}>
          <DownloadSimple size={20} aria-hidden className={icone} />
          {t("Receber dados")}
        </TabsTrigger>
        <TabsTrigger value="capturas" className={aba}>
          <Users size={20} aria-hidden className={icone} />
          {t("Contatos recebidos")}
        </TabsTrigger>
        <TabsTrigger value="activity" className={aba}>
          <ClockCounterClockwise size={20} aria-hidden className={icone} />
          {t("Atividade")}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="sources">
        <SourcesTab />
      </TabsContent>
      <TabsContent value="capturas">
        <CapturasTab />
      </TabsContent>
      <TabsContent value="rules">
        <RulesTab />
      </TabsContent>
      <TabsContent value="activity">
        <ActivityTab />
      </TabsContent>
    </Tabs>
  );
}
