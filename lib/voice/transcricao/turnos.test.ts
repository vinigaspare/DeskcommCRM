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

describe("as falas de um lado, pelos silêncios", () => {
  it("junta pausa curta, descarta ruído curto e parte fala longa", async () => {
    const { falasDoSilencio } = await import("./canais");
    const stderr = [
      "[silencedetect @ 0x1] silence_start: 0",
      "[silencedetect @ 0x1] silence_end: 2.0 | silence_duration: 2",
      "[silencedetect @ 0x1] silence_start: 4.0",
      "[silencedetect @ 0x1] silence_end: 4.8 | silence_duration: 0.8",
      "[silencedetect @ 0x1] silence_start: 6.0",
      "[silencedetect @ 0x1] silence_end: 10.0 | silence_duration: 4",
      "[silencedetect @ 0x1] silence_start: 10.5",
      "[silencedetect @ 0x1] silence_end: 20.0 | silence_duration: 9.5",
    ].join("\n");
    // 2–4 e 4,8–6 viram uma fala (pausa de 0,8 s); 10–10,5 é ruído; 20–85 parte em 30 s.
    expect(falasDoSilencio(stderr, 85)).toEqual([
      { inicioS: 2, fimS: 6 },
      { inicioS: 20, fimS: 50 },
      { inicioS: 50, fimS: 80 },
      { inicioS: 80, fimS: 85 },
    ]);
  });
});

describe("o que o Whisper inventa no silêncio", () => {
  it("sai do texto, e trecho que fica sem palavra nenhuma some", async () => {
    const { semAlucinacao } = await import("./turnos");
    expect(semAlucinacao("Tchau, tchau. Legendas pela comunidade Amara.org Isso!")).toBe("Tchau, tchau. Isso!");
    expect(semAlucinacao("Thank you. Hello?")).toBe("Hello?");
    expect(semAlucinacao("Obrigado por assistir!")).toBe("");
    // "obrigado" numa conversa de verdade fica.
    expect(semAlucinacao("Muito obrigado, até quinta.")).toBe("Muito obrigado, até quinta.");
    expect(intercalarTurnos({ equipe: [], cliente: [{ inicioS: 1, texto: "Legendas pela comunidade Amara.org" }] }, COMECO)).toEqual([]);
  });
});
