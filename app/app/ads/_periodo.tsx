"use client";

/**
 * O que as telas de Meta e de Google repetem (base E): o período em controle
 * segmentado, as duas datas do período personalizado, o botão Atualizar no
 * cabeçalho da casca e o esqueleto da tabela.
 *
 * Os períodos são os mesmos de antes (7, 14, 30, 90 dias e personalizado). Só o
 * desenho mudou: era uma caixa de seleção, agora é uma fileira de pílulas.
 */
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/hooks/i18n/useT";
import { ArrowsClockwise } from "@/lib/ui/icons";

export const PERSONALIZADO = "personalizado";
export type Preset = "7" | "14" | "30" | "90" | typeof PERSONALIZADO;
export interface Intervalo {
  de: string;
  ate: string;
}

export function comoData(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Ontem, nunca hoje. O dia corrente está incompleto e a plataforma ainda o reprocessa. */
export function ontem(): Date {
  return new Date(Date.now() - 24 * 60 * 60 * 1000);
}

export function haDias(dias: number): Intervalo {
  const fim = ontem();
  const inicio = new Date(fim.getTime() - (dias - 1) * 24 * 60 * 60 * 1000);
  return { de: comoData(inicio), ate: comoData(fim) };
}

export function PeriodoDosAnuncios({
  preset,
  aoTrocarPreset,
  intervalo,
  aoMudarIntervalo,
}: {
  preset: Preset;
  aoTrocarPreset: (valor: Preset) => void;
  intervalo: Intervalo;
  aoMudarIntervalo: (mudar: (atual: Intervalo) => Intervalo) => void;
}) {
  const t = useT();
  return (
    <>
      <ControleSegmentado<Preset>
        rotulo={t("Período")}
        valor={preset}
        onMudar={aoTrocarPreset}
        opcoes={[
          { id: "7", rotulo: t("7 dias") },
          { id: "14", rotulo: t("14 dias") },
          { id: "30", rotulo: t("30 dias") },
          { id: "90", rotulo: t("90 dias") },
          { id: PERSONALIZADO, rotulo: t("Personalizado") },
        ]}
      />
      {preset === PERSONALIZADO && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="de">{t("De")}</Label>
            <Input
              id="de"
              type="date"
              className="w-40"
              value={intervalo.de}
              max={intervalo.ate}
              onChange={(e) => aoMudarIntervalo((i) => ({ ...i, de: e.target.value }))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ate">{t("Até")}</Label>
            <Input
              id="ate"
              type="date"
              className="w-40"
              value={intervalo.ate}
              min={intervalo.de}
              max={comoData(ontem())}
              onChange={(e) => aoMudarIntervalo((i) => ({ ...i, ate: e.target.value }))}
            />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * O botão Atualizar, no cabeçalho da casca. Desligado enquanto busca: cada
 * clique gasta chamadas na plataforma, e botão clicável durante a busca convida
 * ao clique repetido que provoca o limite de chamadas.
 */
export function AtualizarNoCabecalho({
  aoAtualizar,
  carregando,
  desligado = false,
}: {
  aoAtualizar: () => void;
  carregando: boolean;
  desligado?: boolean;
}) {
  const t = useT();
  return (
    <NoCabecalho>
      <Button
        type="button"
        variant="outline"
        onClick={aoAtualizar}
        disabled={carregando || desligado}
        aria-label={carregando ? t("Atualizando…") : t("Atualizar")}
        className="max-md:w-11 max-md:px-0"
      >
        <ArrowsClockwise aria-hidden className={carregando ? "animate-spin" : undefined} />
        <span className="max-md:sr-only">{carregando ? t("Atualizando…") : t("Atualizar")}</span>
      </Button>
    </NoCabecalho>
  );
}

/** Esqueleto da tabela de campanhas: o cabeçalho e seis linhas, na altura das de verdade. */
export function EsqueletoDaTabela() {
  const t = useT();
  return (
    <Card role="status" aria-busy="true" className="flex flex-col gap-2 p-2">
      <span className="sr-only">{t("Carregando campanhas…")}</span>
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full lg:h-9" />
      ))}
    </Card>
  );
}
