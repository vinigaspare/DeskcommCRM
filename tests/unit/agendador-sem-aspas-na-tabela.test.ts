/**
 * A tabela de rotinas do agendador é UMA string entre aspas duplas
 * (`CRONS="..."` em `docker/scheduler/entrypoint.sh`). Uma aspa dupla dentro
 * dela, num comentário que seja, fecha a string, e o resto vira comando: medido
 * em 12/11/2026 no crm-teste, um comentário com `"Gravar e transcrever"` deixou
 * o agendador reiniciando em loop (`e: not found`, código 127) e a instalação
 * sem nenhuma rotina. `sh -n` passa, porque as aspas continuam pareadas.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(path.join(process.cwd(), "docker/scheduler/entrypoint.sh"), "utf8");

describe("a tabela de rotinas do agendador", () => {
  it("não tem aspa dupla dentro, nem em comentário", () => {
    const inicio = SCRIPT.indexOf('CRONS="');
    expect(inicio).toBeGreaterThan(-1);
    const corpo = SCRIPT.slice(inicio + 'CRONS="'.length);
    const fim = corpo.indexOf('"');
    const tabela = corpo.slice(0, fim);
    // O fim da string tem de ser a linha que só fecha a aspa: se uma aspa no
    // meio a fechou antes, o que vem depois dela não é o fim esperado.
    expect(corpo.slice(fim).startsWith('"\n')).toBe(true);
    expect(tabela.split("\n").filter((l) => /^(\*|[0-9])/.test(l)).length).toBeGreaterThan(20);
    expect(tabela.includes("api/v1/cron/recuperacao-de-lead")).toBe(true);
  });
});
