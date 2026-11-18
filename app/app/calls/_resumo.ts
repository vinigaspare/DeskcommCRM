/**
 * Os números do topo de Chamadas, tirados da lista que a tela já carregou.
 *
 * Não há rota de resumo: a conta é feita sobre as ligações mais recentes que
 * `GET /api/v1/calls` devolve (50 por padrão). Quando a lista veio cheia e a
 * mais antiga ainda é desta semana, a semana está cortada, e `cortada` diz isso
 * para a tela avisar em vez de mostrar um número menor como se fosse o total.
 *
 * Função pura, com `agora` de parâmetro, para o teste fixar o relógio.
 */
import type { CallRow } from "@/hooks/calls/useCallsQuery";

/** O padrão de `listCallsQuerySchema` (`lib/schemas/calls.ts`). */
export const TETO_DA_LISTA = 50;
export const DIAS_DA_SEMANA = 7;

const UM_DIA_MS = 86_400_000;

export type LigacaoDoResumo = Pick<
  CallRow,
  "status" | "started_at" | "duration_seconds" | "handled_by" | "ligacao_ia"
>;

export interface ResumoDaSemana {
  total: number;
  /** As que já terminaram (atendidas ou não): a base do percentual. */
  encerradas: number;
  atendidas: number;
  /** `null` quando nenhuma ligação da semana terminou. */
  percentualAtendidas: number | null;
  /** Média das atendidas com duração. `null` sem nenhuma. */
  tempoMedioSegundos: number | null;
  daIa: number;
  /** Média da nota que a IA deu às próprias conversas. `null` sem nota. */
  notaMedia: number | null;
  /** Sete dias, do mais antigo para hoje. */
  porDia: Array<{ dia: Date; total: number }>;
  /** A lista veio cheia e não alcança o começo da semana: os números são parciais. */
  cortada: boolean;
}

const EM_CURSO: ReadonlySet<CallRow["status"]> = new Set(["queued", "ringing", "in_progress"]);

export function resumoDaSemana(
  ligacoes: readonly LigacaoDoResumo[],
  agora: Date = new Date(),
): ResumoDaSemana {
  const inicioDeHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  const inicio = inicioDeHoje - (DIAS_DA_SEMANA - 1) * UM_DIA_MS;

  const porDia = Array.from({ length: DIAS_DA_SEMANA }, (_, i) => ({
    dia: new Date(inicio + i * UM_DIA_MS),
    total: 0,
  }));
  let total = 0;
  let encerradas = 0;
  let atendidas = 0;
  let daIa = 0;
  let somaDaDuracao = 0;
  let comDuracao = 0;
  let somaDasNotas = 0;
  let comNota = 0;
  let maisAntiga = Number.POSITIVE_INFINITY;

  for (const l of ligacoes) {
    if (!l.started_at) continue;
    const quando = new Date(l.started_at).getTime();
    if (Number.isNaN(quando)) continue;
    maisAntiga = Math.min(maisAntiga, quando);
    if (quando < inicio) continue;

    total += 1;
    // Pelo dia de calendário de quem lê, e não por blocos de 24h: no dia em que
    // o horário de verão vira, o dia tem 23h ou 25h.
    const d = new Date(quando);
    const doDia = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const indice = Math.round((doDia - inicio) / UM_DIA_MS);
    const balde = porDia[indice];
    if (balde) balde.total += 1;

    if (l.handled_by !== "human") daIa += 1;
    if (!EM_CURSO.has(l.status)) encerradas += 1;
    if (l.status === "completed") {
      atendidas += 1;
      if (l.duration_seconds != null) {
        somaDaDuracao += l.duration_seconds;
        comDuracao += 1;
      }
    }
    const nota = l.ligacao_ia?.avaliacao?.nota;
    if (nota != null) {
      somaDasNotas += nota;
      comNota += 1;
    }
  }

  return {
    total,
    encerradas,
    atendidas,
    percentualAtendidas: encerradas > 0 ? Math.round((atendidas / encerradas) * 100) : null,
    tempoMedioSegundos: comDuracao > 0 ? Math.round(somaDaDuracao / comDuracao) : null,
    daIa,
    notaMedia: comNota > 0 ? Math.round((somaDasNotas / comNota) * 10) / 10 : null,
    porDia,
    cortada: ligacoes.length >= TETO_DA_LISTA && maisAntiga >= inicio,
  };
}

/** Segundos em "3:12". Sem valor, um traço. */
export function duracaoEmMinutos(segundos: number | null): string {
  if (segundos == null) return "—";
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
