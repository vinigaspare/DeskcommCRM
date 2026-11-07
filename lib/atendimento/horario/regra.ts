/**
 * O RELÓGIO da resposta de fora do horário: aberto ou fechado, e QUAL período
 * fechado é este. Puro.
 *
 * Irmão de `lib/agent-engine/agent/janela-de-atendimento.ts`, com duas diferenças
 * que impedem o reuso. Lá a janela é uma só para todos os dias, e aqui cada dia
 * tem a sua. E lá a identidade do período é um instante calculado em minutos de
 * relógio de parede, que se desloca numa virada de horário de verão; aqui é a
 * data e a hora LOCAIS do fechamento, que não mudam: um fuso com horário de verão
 * não recebe duas respostas no mesmo período por causa da virada.
 */
import type { IntervaloDoDia } from "./config";

interface MomentoLocal {
  ano: number;
  mes: number;
  dia: number;
  /** 0 = domingo … 6 = sábado. */
  diaDaSemana: number;
  /** Minutos desde a meia-noite local. */
  minutos: number;
}

const DIAS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function momentoLocal(fuso: string, quando: Date): MomentoLocal {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    hour12: false,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(quando);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((p) => p.type === tipo)?.value ?? "";
  return {
    ano: Number(valor("year")),
    mes: Number(valor("month")),
    dia: Number(valor("day")),
    diaDaSemana: DIAS[valor("weekday")] ?? 0,
    // 24 é a meia-noite em algumas ICUs com hour12:false.
    minutos: (Number(valor("hour")) % 24) * 60 + Number(valor("minute")),
  };
}

function minutos(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

/** Aberto de `inicio` (inclusive) até `fim` (exclusive), como a janela do agente. */
export function estaAberto(dias: Array<IntervaloDoDia | null>, fuso: string, quando: Date): boolean {
  const agora = momentoLocal(fuso, quando);
  const hoje = dias[agora.diaDaSemana];
  if (!hoje) return false;
  return agora.minutos >= minutos(hoje.inicio) && agora.minutos < minutos(hoje.fim);
}

/**
 * A identidade do período fechado em que `quando` cai: a data e a hora locais do
 * último fechamento, como `2026-11-05T18:00`. Muda só quando o negócio abre e
 * fecha de novo, então é ela que garante "uma vez por período".
 *
 * `null` = aberto agora, ou nenhum dia aberto na semana (sem período definível).
 */
export function periodoFechado(
  dias: Array<IntervaloDoDia | null>,
  fuso: string,
  quando: Date,
): string | null {
  if (estaAberto(dias, fuso, quando)) return null;
  const agora = momentoLocal(fuso, quando);
  for (let voltas = 0; voltas <= 7; voltas += 1) {
    const dia = dias[(agora.diaDaSemana - voltas + 14) % 7];
    if (!dia) continue;
    // Hoje, antes de fechar e sem estar aberto: ainda não abriu. O período em
    // curso começou no fechamento de um dia anterior.
    if (voltas === 0 && agora.minutos < minutos(dia.fim)) continue;
    const data = new Date(Date.UTC(agora.ano, agora.mes - 1, agora.dia - voltas));
    return `${data.toISOString().slice(0, 10)}T${dia.fim}`;
  }
  return null;
}
