"use client";

/**
 * "Baixar planilha" das ligações da IA no Painel do gestor (6.6, Fase 4). O CSV
 * sai das linhas que a tela já mostra (`ligacoesDaIaEmCsv`), sem ida ao servidor.
 */
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { ligacoesDaIaEmCsv, type ResumoDasLigacoesDaIa } from "@/lib/voice/ligacao-ia/painel";
import { DownloadSimple } from "@/lib/ui/icons";

export function PlanilhaDasLigacoesDaIa({ resumo, arquivo }: { resumo: ResumoDasLigacoesDaIa; arquivo: string }) {
  const t = useT();
  function baixar() {
    const cabecalho = [
      t("Campanha"),
      t("Ligações"),
      t("Atendidas"),
      t("Atendimento (%)"),
      t("Números validados"),
      t("Qualificados"),
      t("Confirmaram"),
      t("Acordos"),
      t("Nota média"),
    ];
    // BOM no começo: sem ele o Excel abre os acentos quebrados.
    const blob = new Blob(["﻿" + ligacoesDaIaEmCsv(resumo, cabecalho)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = arquivo;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={baixar} disabled={resumo.porCampanha.length === 0}>
      <DownloadSimple aria-hidden className="size-4" />
      {t("Baixar planilha")}
    </Button>
  );
}
