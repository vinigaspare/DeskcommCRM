/**
 * A transcrição da ligação gravada em estéreo: cada lado transcrito sozinho, e as
 * falas intercaladas pelo tempo, juntando trechos seguidos do mesmo lado.
 */
import { describe, expect, it } from "vitest";

import { intercalarTurnos } from "./turnos";

const COMECO = new Date("2026-11-12T15:00:00Z");

describe("intercalar os lados da ligação", () => {
  it("ordena pelo começo de cada trecho e junta o mesmo lado seguido", () => {
    const turnos = intercalarTurnos(
      {
        equipe: [
          { inicioS: 0.5, texto: "Oi, aqui é a Ana da Clínica." },
          { inicioS: 9, texto: "Posso marcar para quinta?" },
          { inicioS: 11, texto: "Às 15h fica bom?" },
        ],
        cliente: [
          { inicioS: 3.2, texto: "Oi Ana, tudo bem." },
          { inicioS: 13, texto: "Fica sim." },
        ],
      },
      COMECO,
    );
    expect(turnos).toEqual([
      { speaker: "equipe", text: "Oi, aqui é a Ana da Clínica.", ts: "2026-11-12T15:00:00.500Z" },
      { speaker: "cliente", text: "Oi Ana, tudo bem.", ts: "2026-11-12T15:00:03.200Z" },
      { speaker: "equipe", text: "Posso marcar para quinta? Às 15h fica bom?", ts: "2026-11-12T15:00:09.000Z" },
      { speaker: "cliente", text: "Fica sim.", ts: "2026-11-12T15:00:13.000Z" },
    ]);
  });

  it("trecho vazio sai, e um lado mudo deixa só o outro", () => {
    expect(intercalarTurnos({ equipe: [{ inicioS: 1, texto: "  " }], cliente: [{ inicioS: 2, texto: "Alô?" }] }, COMECO)).toEqual([
      { speaker: "cliente", text: "Alô?", ts: "2026-11-12T15:00:02.000Z" },
    ]);
  });
});
