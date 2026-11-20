"use client";

import Link from "next/link";

import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/hooks/i18n/useT";
import { cn } from "@/lib/utils";

import { ActivityReportClient } from "./ActivityReportClient";
import { TagReportClient } from "./TagReportClient";

/**
 * Relatórios (`/app/activities`) em DUAS abas — Atividades e Por etiqueta
 * (#1891).
 *
 * A porta no menu continua sendo a entrada `/app/activities` de
 * `lib/navigation/catalogo.ts` (sidebar do grupo Análise): a aba é navegação
 * interna da tela, como Atendimento em `/app/team` e as de Conexões.
 * `tests/unit/navegacao-completude.test.ts` recusa href com query string no
 * registro ("todo destino do registro aponta para uma tela que existe"), então
 * registrar `/app/activities?aba=etiquetas` reprovaria o gate — quem chega
 * aqui chega pela porta que já existe, e `?aba=` deixa a aba endereçável.
 *
 * `defaultValue` e não `value`: como em `/app/team`, quem troca de aba não
 * briga com o histórico — o parâmetro só escolhe por onde a tela ABRIR.
 */
const ABA =
  "text-[15px] font-normal text-foreground data-[state=active]:bg-accent-50 data-[state=active]:text-accent-700 lg:px-3 lg:text-sm";

/**
 * Um trilho só: "Atividades · Por etiqueta · Histórico". Antes eram dois
 * (Atividades | Histórico em cima, Atividades | Por etiqueta embaixo), de
 * alturas diferentes, e "Atividades" aparecia quatro vezes antes do conteúdo.
 *
 * As duas abas continuam abas (`role="tab"`, troca sem recarregar); o Histórico
 * é outra rota e entra como link no MESMO trilho, depois delas. A lista de abas
 * perde o fundo próprio para não desenhar um trilho dentro do outro. O link só
 * aparece para quem `/app/audit` deixa entrar (`podeVerHistorico`, a mesma
 * regra da `FileiraDeAtividades`).
 */
export function Relatorios({
  abaInicial,
  podeVerHistorico = false,
}: {
  abaInicial: string;
  podeVerHistorico?: boolean;
}) {
  const t = useT();
  return (
    <Tabs defaultValue={abaInicial} className="flex flex-1 flex-col">
      {/* Ajustado ao conteúdo e à esquerda, com a ativa em azul, como os outros
          controles segmentados da base E. Antes o trilho esticava na largura toda
          com as opções no meio. */}
      <nav
        aria-label={t("Telas de Atividades")}
        className={cn(trilhoSegmentado, "self-start max-md:flex max-md:self-stretch")}
      >
        <TabsList className="h-auto justify-start gap-0.5 rounded-none border-0! bg-transparent! p-0 shadow-none! backdrop-filter-none! max-md:flex-1">
          <TabsTrigger value="atividades" className={cn(ABA, "max-md:flex-1")}>
            {t("Atividades")}
          </TabsTrigger>
          <TabsTrigger value="etiquetas" className={cn(ABA, "max-md:flex-1")}>
            {t("Por etiqueta")}
          </TabsTrigger>
        </TabsList>
        {podeVerHistorico ? (
          <Link
            href="/app/audit"
            className={cn(opcaoSegmentada(false), "max-md:flex-1 max-md:justify-center")}
          >
            {t("Histórico")}
          </Link>
        ) : null}
      </nav>
      <TabsContent value="atividades" className="mt-4 flex flex-col gap-6">
        <ActivityReportClient />
      </TabsContent>
      <TabsContent value="etiquetas" className="mt-4 flex flex-col gap-6">
        <TagReportClient />
      </TabsContent>
    </Tabs>
  );
}
