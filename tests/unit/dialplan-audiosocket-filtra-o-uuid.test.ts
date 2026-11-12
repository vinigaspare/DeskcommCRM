import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * O DIALPLAN SÓ ENTREGA AO AUDIOSOCKET O QUE É CARACTERE DE UUID.
 *
 * `AudioSocket(<uuid>,<destino>)` separa os argumentos por vírgula: um valor de
 * `AUDIOSOCKET_UUID` com vírgula trocaria o destino do áudio. App e banco já só
 * aceitam UUID (migration 9961); no Asterisk, toda chamada a `AudioSocket()`
 * passa a variável por `FILTER(0-9a-f-, …)`.
 */
const DIALPLAN = readFileSync(join(process.cwd(), "asterisk", "extensions.conf"), "utf8");

describe("asterisk/extensions.conf", () => {
  const chamadas = DIALPLAN.split("\n").filter((l) => !l.trim().startsWith(";") && l.includes("AudioSocket("));

  it("o instrumento enxerga as chamadas de entrada e de saída", () => {
    expect(chamadas.length).toBeGreaterThanOrEqual(2);
  });

  it("toda chamada ao AudioSocket filtra o UUID", () => {
    for (const linha of chamadas) {
      expect(linha).toContain("AudioSocket(${FILTER(0-9a-f-,${AUDIOSOCKET_UUID})},");
    }
  });
});
