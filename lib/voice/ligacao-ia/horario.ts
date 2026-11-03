/**
 * NAUTILUS (6.6): o horário em que a IA pode ligar, no fuso da empresa.
 *
 * Puro: recebe o instante, o fuso e a janela. Quem pede uma ligação fora do
 * horário não recebe "não": a ligação espera na fila até o próximo horário
 * permitido (`proximoHorarioPermitido`), e quem disca confere de novo na hora.
 */
import { diaDaSemanaLocal, instanteDe, partesNoFuso } from "@/lib/agenda/fuso";

import { minutosDoDia, type JanelaDeLigacao } from "./config";

export function dentroDoHorario(agora: Date, fuso: string, janela: JanelaDeLigacao): boolean {
  if (!janela.dias.includes(diaDaSemanaLocal(agora, fuso))) return false;
  const p = partesNoFuso(agora, fuso);
  const minuto = p.hora * 60 + p.minuto;
  if (minuto < minutosDoDia(janela.inicio) || minuto >= minutosDoDia(janela.fim)) return false;
  return !janela.pausas.some((pausa) => minuto >= minutosDoDia(pausa.inicio) && minuto < minutosDoDia(pausa.fim));
}

/**
 * O primeiro instante, a partir de `agora`, em que a janela está aberta.
 * `agora` mesmo quando já está aberta. `null` quando a janela não tem dia
 * nenhum, e a ligação nunca sairia.
 *
 * Os candidatos de cada dia são o início do horário e o fim de cada pausa: é só
 * nesses pontos que uma janela fechada volta a abrir.
 */
export function proximoHorarioPermitido(agora: Date, fuso: string, janela: JanelaDeLigacao): Date | null {
  if (dentroDoHorario(agora, fuso, janela)) return agora;
  if (janela.dias.length === 0) return null;
  const hoje = partesNoFuso(agora, fuso);
  const aberturas = [janela.inicio, ...janela.pausas.map((p) => p.fim)]
    .map(minutosDoDia)
    .sort((a, b) => a - b);
  for (let d = 0; d <= 7; d += 1) {
    const dia = new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia + d));
    for (const minuto of aberturas) {
      const candidato = instanteDe(
        {
          ano: dia.getUTCFullYear(),
          mes: dia.getUTCMonth() + 1,
          dia: dia.getUTCDate(),
          hora: Math.floor(minuto / 60),
          minuto: minuto % 60,
        },
        fuso,
      );
      if (candidato.getTime() > agora.getTime() && dentroDoHorario(candidato, fuso, janela)) return candidato;
    }
  }
  return null;
}
