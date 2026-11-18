"use client";

/**
 * "Baixar planilha" do relatório por campanha (Nautilus 5.9). O CSV é montado
 * no navegador a partir das linhas que a tela já mostra (`relatorioEmCsv`):
 * nenhuma ida ao servidor, e a planilha é exatamente o que está na tela.
 */
import { NoCabecalho } from "@/components/nautilus/CabecalhoDaTela";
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
  // Base E: o botão mora no cabeçalho da casca. No celular fica só o ícone,
  // e o nome continua lá para o leitor de tela.
  return (
    <NoCabecalho>
      <Button
        type="button"
        variant="outline"
        onClick={baixar}
        disabled={relatorio.linhas.length === 0}
        className="max-md:w-11 max-md:px-0"
      >
        <DownloadSimple aria-hidden />
        <span className="max-md:sr-only">{t("Baixar planilha")}</span>
      </Button>
    </NoCabecalho>
  );
}
