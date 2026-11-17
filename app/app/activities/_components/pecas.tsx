"use client";

/**
 * Peças que as duas abas de Atividades repetem (base E): o período em controle
 * segmentado, o avatar de quem fez e o cartão de erro com tentar de novo.
 */
import { AvatarDoContato } from "@/components/nautilus/AvatarDoContato";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ControleSegmentado } from "@/components/ui/controle-segmentado";
import { useT } from "@/hooks/i18n/useT";
import type { LinhaDeAtor } from "@/lib/reports/atividades";
import { Gear, Sparkle } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

/** As três janelas que a rota aceita. Nem mais, nem menos. */
export const PERIODOS = ["7", "30", "90"] as const;
export type Periodo = (typeof PERIODOS)[number];

export function SeletorDePeriodo({
  dias,
  aoMudar,
  carregando = false,
}: {
  dias: number;
  aoMudar: (dias: number) => void;
  carregando?: boolean;
}) {
  const t = useT();
  return (
    <ControleSegmentado<Periodo>
      rotulo={t("Período")}
      valor={String(dias) as Periodo}
      onMudar={(p) => aoMudar(Number(p))}
      carregando={carregando}
      opcoes={PERIODOS.map((p) => ({ id: p, rotulo: `${p} ${t("dias")}` }))}
    />
  );
}

/**
 * Quem fez, em FORMA e não só em cor: os mesmos três desenhos do kanban e da
 * timeline. Preenchido com as iniciais = gente, anel com a estrela = agente,
 * tracejado com a engrenagem = nem um nem outro.
 */
export function AvatarDoAtor({
  forma,
  nome,
  className,
}: {
  forma: LinhaDeAtor["forma"];
  nome: string;
  className?: string;
}) {
  if (forma === "filled")
    return <AvatarDoContato nome={nome} className={cn("size-8", className)} />;
  return (
    <span
      aria-hidden
      data-forma={forma}
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full bg-surface",
        forma === "ring" && "border border-accent-500 text-accent",
        forma === "dashed" && "border border-dashed border-border-strong text-muted-foreground",
        className,
      )}
    >
      {forma === "ring" ? <Sparkle size={16} aria-hidden /> : <Gear size={16} aria-hidden />}
    </span>
  );
}

export function ErroDoRelatorio({ aoTentar }: { aoTentar: () => void }) {
  const t = useT();
  return (
    <Card className="flex flex-col items-start gap-3 p-5" role="alert">
      <p className="text-sm text-destructive">{t("Erro ao carregar o relatório.")}</p>
      <Button type="button" variant="outline" onClick={aoTentar}>
        {t("Tentar de novo")}
      </Button>
    </Card>
  );
}
