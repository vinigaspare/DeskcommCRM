/**
 * NAUTILUS (6.6, Fase 4 do plano de paridade com a 3C): as ligações da IA no
 * Painel do gestor.
 *
 * Contas puras, sem nada de servidor, porque o botão "Baixar planilha" monta o
 * CSV no navegador a partir do que a tela já mostra. Quem lê o banco é
 * `carregarLigacoesDaIa`, em `painel-carregar.ts`.
 *
 * Régua: "concluída" é ligação que teve desfecho (a recusada antes de discar
 * fica de fora); "atendida" é a concluída em que alguém falou, isto é, nem
 * "não atendeu" nem "falhou". A caixa postal já chega como "não atendeu".
 */
import { neutralizarFormula } from "@/lib/csv/neutralizar-formula";
import type { ResultadoDaLigacao } from "./missao";

export interface LigacaoParaPainel {
  /** Quando a ligação saiu (ou foi pedida, se ainda não saiu). */
  quando: string;
  resultado: ResultadoDaLigacao | null;
  duracaoS: number | null;
  nota: number | null;
  campanhaId: string | null;
}

export interface LinhaPorCampanha {
  id: string | null;
  nome: string;
  ligacoes: number;
  atendidas: number;
  validadas: number;
  qualificadas: number;
  confirmaram: number;
  acordos: number;
  notaMedia: number | null;
}

export interface LinhaPorFaixa {
  /** Hora local de início da faixa de 2 horas (8 = das 8h às 10h). */
  inicio: number;
  ligacoes: number;
  atendidas: number;
}

export interface ResumoDasLigacoesDaIa {
  total: number;
  concluidas: number;
  atendidas: number;
  taxaDeAtendimento: number | null;
  tempoFaladoS: number;
  notaMedia: number | null;
  porCampanha: LinhaPorCampanha[];
  porFaixa: LinhaPorFaixa[];
}

const SEM_CONVERSA = new Set<ResultadoDaLigacao>(["nao_atendeu", "falhou"]);

function media(notas: number[]): number | null {
  if (notas.length === 0) return null;
  return Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10;
}

function horaLocal(iso: string, fuso: string): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: fuso, hour: "numeric", hourCycle: "h23" }).format(new Date(iso));
  return Number(h) % 24;
}

/**
 * `nomes` traz o nome de cada campanha. Ligação sem campanha (o botão "IA
 * liga", a fila, a automação) entra na linha "Fora de campanha", sempre a última.
 */
export function resumirLigacoesDaIa(
  ligacoes: readonly LigacaoParaPainel[],
  opcoes: { fuso: string; nomes: ReadonlyMap<string, string>; foraDeCampanha: string },
): ResumoDasLigacoesDaIa {
  const r: ResumoDasLigacoesDaIa = {
    total: 0,
    concluidas: 0,
    atendidas: 0,
    taxaDeAtendimento: null,
    tempoFaladoS: 0,
    notaMedia: null,
    porCampanha: [],
    porFaixa: [],
  };
  const notas: number[] = [];
  const campanhas = new Map<string | null, LinhaPorCampanha & { notas: number[] }>();
  const faixas = new Map<number, LinhaPorFaixa>();

  for (const l of ligacoes) {
    r.total += 1;
    const concluida = l.resultado !== null && l.resultado !== "recusada";
    const atendida = concluida && !SEM_CONVERSA.has(l.resultado as ResultadoDaLigacao);
    if (concluida) r.concluidas += 1;
    if (atendida) {
      r.atendidas += 1;
      r.tempoFaladoS += l.duracaoS ?? 0;
    }
    if (l.nota !== null) notas.push(l.nota);

    const id = l.campanhaId;
    let c = campanhas.get(id);
    if (!c) {
      c = {
        id,
        nome: id ? (opcoes.nomes.get(id) ?? opcoes.foraDeCampanha) : opcoes.foraDeCampanha,
        ligacoes: 0,
        atendidas: 0,
        validadas: 0,
        qualificadas: 0,
        confirmaram: 0,
        acordos: 0,
        notaMedia: null,
        notas: [],
      };
      campanhas.set(id, c);
    }
    if (concluida) c.ligacoes += 1;
    if (atendida) c.atendidas += 1;
    if (l.resultado === "numero_confirmado") c.validadas += 1;
    if (l.resultado === "qualificado") c.qualificadas += 1;
    if (l.resultado === "confirmou") c.confirmaram += 1;
    if (l.resultado === "acordo_fechado") c.acordos += 1;
    if (l.nota !== null) c.notas.push(l.nota);

    if (concluida) {
      const inicio = horaLocal(l.quando, opcoes.fuso) - (horaLocal(l.quando, opcoes.fuso) % 2);
      const f = faixas.get(inicio) ?? { inicio, ligacoes: 0, atendidas: 0 };
      f.ligacoes += 1;
      if (atendida) f.atendidas += 1;
      faixas.set(inicio, f);
    }
  }

  r.taxaDeAtendimento = r.concluidas > 0 ? r.atendidas / r.concluidas : null;
  r.notaMedia = media(notas);
  r.porCampanha = [...campanhas.values()]
    .map(({ notas: n, ...c }) => ({ ...c, notaMedia: media(n) }))
    .sort((a, b) => (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) || b.ligacoes - a.ligacoes || a.nome.localeCompare(b.nome));
  r.porFaixa = [...faixas.values()].sort((a, b) => a.inicio - b.inicio);
  return r;
}

/** A tabela por campanha em planilha (CSV com `;`, como o Excel em português abre). */
export function ligacoesDaIaEmCsv(r: ResumoDasLigacoesDaIa, cabecalho: readonly string[]): string {
  const celula = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // O nome da campanha é texto: a planilha o mostra como texto em todo trecho
  // que poderia virar célula, não só no começo. Os números ficam de fora, para a
  // vírgula decimal não ganhar aspa.
  const texto = (v: string) => celula(neutralizarFormula(v));
  const decimal = (n: number | null) => (n === null ? null : String(n).replace(".", ","));
  const linhas = r.porCampanha.map((c) =>
    [
      texto(c.nome),
      ...[
        c.ligacoes,
        c.atendidas,
        c.ligacoes > 0 ? decimal(Math.round((c.atendidas / c.ligacoes) * 1000) / 10) : null,
        c.validadas,
        c.qualificadas,
        c.confirmaram,
        c.acordos,
        decimal(c.notaMedia),
      ].map(celula),
    ].join(";"),
  );
  return [cabecalho.map(texto).join(";"), ...linhas].join("\n");
}
