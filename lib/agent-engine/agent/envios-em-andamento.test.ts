import { describe, expect, it } from "vitest";

import { criarEnviosEmAndamento } from "./envios-em-andamento";

/** Reproduz o par do turno: `seq` só avança quando o envio sai, e a passagem decide o piso por ele. */
function turnoDeMentira(pausaDoEnvioMs: number, resultado: "sai" | "vetado" | "explode" = "sai") {
  const envios = criarEnviosEmAndamento();
  const estado = { seq: 0, avisoDoSistema: false };
  const enviar = () =>
    envios.acompanhar(
      (async () => {
        await new Promise((r) => setTimeout(r, pausaDoEnvioMs));
        if (resultado === "explode") throw new Error("canal fora");
        if (resultado === "sai") estado.seq += 1;
      })(),
    );
  const passar = async () => {
    await envios.esperar();
    if (estado.seq === 0) estado.avisoDoSistema = true;
  };
  return { estado, enviar, passar, envios };
}

describe("a passagem espera o envio em andamento", () => {
  it("envio e passagem na mesma rodada: o texto do modelo vale e o piso não sai", async () => {
    const t = turnoDeMentira(20);
    await Promise.all([t.enviar(), t.passar()]);
    expect(t.estado).toEqual({ seq: 1, avisoDoSistema: false });
  });

  it("vale também quando a passagem é chamada antes do envio", async () => {
    const t = turnoDeMentira(20);
    await Promise.all([t.passar(), t.enviar()]);
    expect(t.estado).toEqual({ seq: 1, avisoDoSistema: false });
  });

  it("modelo que não falou nada: o piso continua saindo", async () => {
    const t = turnoDeMentira(0);
    await t.passar();
    expect(t.estado).toEqual({ seq: 0, avisoDoSistema: true });
  });

  it("envio vetado não conta como aviso: o piso sai", async () => {
    const t = turnoDeMentira(5, "vetado");
    await Promise.all([t.enviar(), t.passar()]);
    expect(t.estado).toEqual({ seq: 0, avisoDoSistema: true });
  });

  it("envio que explode não derruba a passagem e o piso sai", async () => {
    const t = turnoDeMentira(5, "explode");
    await Promise.all([Promise.resolve(t.enviar()).catch(() => undefined), t.passar()]);
    expect(t.estado).toEqual({ seq: 0, avisoDoSistema: true });
  });

  it("envio preso não prende a passagem além do teto", async () => {
    const envios = criarEnviosEmAndamento();
    void envios.acompanhar(new Promise(() => undefined));
    const inicio = Date.now();
    await envios.esperar(30);
    expect(Date.now() - inicio).toBeLessThan(500);
  });

  it("envio já terminado não atrasa a passagem seguinte", async () => {
    const t = turnoDeMentira(1);
    await t.enviar();
    const inicio = Date.now();
    await t.envios.esperar(5_000);
    expect(Date.now() - inicio).toBeLessThan(200);
  });
});
