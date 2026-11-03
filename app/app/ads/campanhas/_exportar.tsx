"use client";

/**
 * "Baixar planilha" do relatório por campanha (Nautilus 5.9). O CSV é montado
 * no navegador a partir das linhas que a tela já mostra (`relatorioEmCsv`):
 * nenhuma ida ao servidor, e a planilha é exatamente o que está na tela.
 */
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { relatorioEmCsv } from "@/lib/conversoes/relatorio-em-planilha";
import type { Relatorio } from "@/lib/conversoes/relatorio-por-campanha";
import { DownloadSimple } from "@/lib/ui/icons";

export function ExportarPlanilha({ relatorio, arquivo }: { relatorio: Relatorio; arquivo: string }) {
  const t = useT();
  function baixar() {
    const cabecalho = [
      t("Plataforma"),
      t("Campanha"),
      t("Nome"),
      t("Negócios novos"),
      t("Agendamentos"),
      t("Vendas"),
      t("Valor"),
      t("Custo"),
      t("Custo por negócio"),
      t("Custo por venda"),
      t("Retorno"),
    ];
    // BOM no começo: sem ele o Excel abre os acentos quebrados.
    const blob = new Blob(["﻿" + relatorioEmCsv(relatorio, cabecalho)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = arquivo;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={baixar} disabled={relatorio.linhas.length === 0}>
      <DownloadSimple aria-hidden className="size-4" />
      {t("Baixar planilha")}
    </Button>
  );
}
