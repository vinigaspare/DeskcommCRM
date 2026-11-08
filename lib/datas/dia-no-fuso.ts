/**
 * O dia de um instante no fuso da empresa, para mostrar na tela.
 *
 * `toLocaleDateString` sem `timeZone` usa o fuso de quem executa: o servidor roda
 * em UTC e o navegador no fuso da pessoa. Entre 21h e meia-noite de Brasília os
 * dois escrevem dias diferentes, e o React recusa a hidratação (erro #418). Com o
 * fuso da empresa os dois escrevem o mesmo texto, e é o dia que a empresa vive.
 *
 * Fuso inválido cai em UTC, que também é igual nos dois lados.
 */
export function diaNoFuso(instante: string | Date, tag: string, fuso: string | null | undefined): string {
  const data = instante instanceof Date ? instante : new Date(instante);
  try {
    return data.toLocaleDateString(tag, { timeZone: fuso || "UTC" });
  } catch {
    return data.toLocaleDateString(tag, { timeZone: "UTC" });
  }
}
