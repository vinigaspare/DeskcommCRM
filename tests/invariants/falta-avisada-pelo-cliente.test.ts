/**
 * 6.4 do pós-virada (migration 9920): a falta de quem AVISOU que não vem.
 *
 * O roteiro em `falta-avisada-pelo-cliente.sql` cobre os sete casos: aviso sem
 * mensagem do cliente é recusado; com a mensagem, é gravado na revisão atual;
 * dentro da tolerância não vira falta; fora dela vira, com origem
 * `contact_notice` e um `appointment.outcome_confirmed` (o evento que liga a
 * recuperação de no-show); rodar de novo não faz nada; remarcar depois do aviso
 * apaga o efeito; e falta sem a marca da função continua exigindo pessoa. Cada
 * caso que falha levanta exceção com o número dele.
 *
 * Validado em 02/11/2026 num pgvector:pg15 descartável, depois do baseline em
 * install e update com ON_ERROR_STOP=1 (o fork não roda `test:db` no CI).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { sql } from "./psql-transporte";

describe("falta de quem avisou que não vem (9920)", () => {
  it("os sete casos do roteiro passam, e só o servidor chama as duas funções", () => {
    const saida = sql(readFileSync(join(__dirname, "falta-avisada-pelo-cliente.sql"), "utf8"));
    // anon e authenticated sem EXECUTE nas duas; service_role com EXECUTE.
    expect(saida.split("\n").pop()).toBe("f|f|f|f|t");
  });
});
