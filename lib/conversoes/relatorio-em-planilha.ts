/**
 * O relatório por campanha em planilha (Nautilus 5.9).
 *
 * Arquivo à parte, sem nada de servidor, porque quem monta a planilha é o
 * botão "Baixar planilha", no navegador: importar de
 * `relatorio-por-campanha.ts` levaria junto a leitura de custo da Meta e do
 * Google, e com ela módulos de rede que o navegador não tem.
 */
import { neutralizarFormula } from "@/lib/csv/neutralizar-formula";
import type { Relatorio } from "./relatorio-por-campanha";

/** O relatório em planilha (CSV com `;`, como o Excel em português abre). */
export function relatorioEmCsv(r: Relatorio, cabecalho: readonly string[]): string {
  const celula = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Plataforma, campanha e nome podem nascer do texto do contato (o marcador da
  // mensagem vira `utm_campaign`): a planilha mostra esse texto como texto, sem
  // avaliar fórmula. Número e dinheiro não passam por aqui, para a vírgula
  // decimal não ganhar aspa.
  const texto = (v: string | null) => celula(v === null ? null : neutralizarFormula(v));
  const dinheiro = (c: number | null) => (c === null ? null : (c / 100).toFixed(2).replace(".", ","));
  const linhas = r.linhas.map((l) =>
    [
      texto(l.plataforma ?? ""),
      texto(l.campanha ?? ""),
      texto(l.nome),
      ...[
        l.leads,
        l.agendamentos,
        l.vendas,
        dinheiro(l.valorCentavos),
        dinheiro(l.custoCentavos),
        dinheiro(l.custoPorLeadCentavos),
        dinheiro(l.custoPorVendaCentavos),
        l.retorno === null ? null : String(l.retorno).replace(".", ","),
      ].map(celula),
    ].join(";"),
  );
  return [cabecalho.map(texto).join(";"), ...linhas].join("\n");
}
