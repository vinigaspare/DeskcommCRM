import { createHash, createHmac, hkdfSync } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

const CHAVE_DA_INSTALACAO = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";

// `lib/env.ts` lê o processo no carregamento do módulo.
vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

import {
  hashDoEmail,
  hashDoEmailParaConsultar,
  hashesPossiveisDoEmail,
  hashLegadoDoEmail,
} from "./descadastro";
import { descadastradosEntre, registrarDescadastro } from "./eventos";
import { regravarHashesLegadosDosDescadastros } from "./regravar-hashes-legados";

const ORG_A = "a0000000-0000-4000-8000-000000000001";
const ORG_B = "b0000000-0000-4000-8000-000000000002";
const EMAIL = "maria@gmail.com";

function sha(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

describe("hash da lista de descadastro de e-mail", () => {
  it("é HMAC com a chave derivada da instalação, sobre organização e e-mail, e não o SHA-256 puro", () => {
    const chave = Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(CHAVE_DA_INSTALACAO, "base64"),
        Buffer.from("segredo/chave-derivada/v1", "utf8"),
        Buffer.from("email_descadastros.email_hash", "utf8"),
        32,
      ),
    );
    const esperado = "h1:" + createHmac("sha256", chave).update(`${ORG_A}|${EMAIL}`, "utf8").digest("hex");
    expect(hashDoEmail(ORG_A, "Maria@Gmail.com ")).toBe(esperado);
    expect(hashDoEmail(ORG_A, EMAIL)).not.toContain(sha(EMAIL));
    expect(hashDoEmail(ORG_A, EMAIL)).toMatch(/^h1:[0-9a-f]{64}$/);
  });

  it("o mesmo e-mail dá hashes diferentes em duas empresas", () => {
    expect(hashDoEmail(ORG_A, EMAIL)).not.toBe(hashDoEmail(ORG_B, EMAIL));
  });

  it("o hash antigo segue sendo encontrado: a consulta lê os dois formatos", () => {
    const legado = hashLegadoDoEmail(" Maria@gmail.com");
    expect(legado).toBe(sha(EMAIL));
    expect(hashesPossiveisDoEmail(ORG_A, EMAIL)).toEqual([hashDoEmail(ORG_A, EMAIL), legado]);
    expect(hashDoEmailParaConsultar(ORG_A, new Set([legado]))(EMAIL)).toBe(legado);
    expect(hashDoEmailParaConsultar(ORG_A, new Set<string>())(EMAIL)).toBe(hashDoEmail(ORG_A, EMAIL));
  });
});

describe("gravar e consultar a lista", () => {
  it("grava o hash com chave, e o descadastro antigo continua bloqueando", async () => {
    const gravados: unknown[] = [];
    const consultados: unknown[][] = [];
    const admin = {
      from: () => ({
        upsert: async (linha: unknown) => (gravados.push(linha), { error: null }),
        select: () => ({
          eq: () => ({
            in: async (_coluna: string, hashes: string[]) => {
              consultados.push(hashes);
              return { data: hashes.includes(sha("joao@gmail.com")) ? [{ email_hash: sha("joao@gmail.com") }] : [], error: null };
            },
          }),
        }),
      }),
    };
    await registrarDescadastro(admin as never, { organizationId: ORG_A, email: EMAIL, motivo: "descadastro", campaignId: null });
    expect(gravados[0]).toMatchObject({ email_hash: hashDoEmail(ORG_A, EMAIL) });

    const saida = await descadastradosEntre(admin as never, ORG_A, ["joao@gmail.com", EMAIL]);
    expect([...saida]).toEqual(["joao@gmail.com"]);
    expect(consultados[0]).toEqual(expect.arrayContaining([sha("joao@gmail.com"), hashDoEmail(ORG_A, EMAIL)]));
  });
});

describe("regravação dos hashes antigos", () => {
  it("regrava só quando o e-mail do contato dá o hash gravado, e audita por empresa", async () => {
    const consultas: Array<{ texto: string; valores: unknown[] }> = [];
    const linhas = [
      { id: "00000000-0000-4000-8000-000000000001", organization_id: ORG_A, hash: sha(EMAIL), email: EMAIL },
      { id: "00000000-0000-4000-8000-000000000002", organization_id: ORG_A, hash: sha("x@y.com"), email: null },
      { id: "00000000-0000-4000-8000-000000000003", organization_id: ORG_A, hash: sha("z@y.com"), email: EMAIL },
      { id: "00000000-0000-4000-8000-000000000004", organization_id: ORG_B, hash: sha(EMAIL), email: EMAIL },
    ];
    const pool = {
      query: vi.fn(async (texto: string, valores: unknown[] = []) => {
        consultas.push({ texto, valores });
        if (texto.includes("from public.email_descadastros d")) return { rows: linhas, rowCount: linhas.length };
        if (texto.includes("update public.email_descadastros")) {
          if (valores[1] === "00000000-0000-4000-8000-000000000004") {
            throw Object.assign(new Error("duplicate key"), { code: "23505" });
          }
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    };

    const r = await regravarHashesLegadosDosDescadastros(pool as never);
    expect(r).toEqual({ regravados: 1, semEmail: 2, naoGravados: 1 });

    const update = consultas.find((c) => c.texto.includes("update public.email_descadastros"));
    expect(update?.valores).toEqual([hashDoEmail(ORG_A, EMAIL), linhas[0]!.id, linhas[0]!.hash]);
    const auditoria = consultas.filter((c) => c.texto.includes("email.unsubscribe_hashes_rekeyed"));
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]!.valores).toEqual([ORG_A, JSON.stringify({ linhas: 1 })]);
  });
});
