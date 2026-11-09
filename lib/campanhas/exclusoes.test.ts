/**
 * O HASH DA LISTA DE EXCLUSÃO TEM CHAVE (migration 9943).
 *
 * O SHA-256 puro de um telefone se desfaz numa busca local. O hash gravado passa a
 * ser HMAC com chave derivada da chave da instalação, sobre organização e telefone.
 * O antigo continua vetando, e o worker o regrava quando o telefone do contato
 * confere.
 */
import { createHash, createHmac, hkdfSync } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

const CHAVE_DA_INSTALACAO = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";

// `lib/env.ts` lê o processo no carregamento do módulo.
vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

import {
  ehHashLegado,
  hashDoEndereco,
  hashesPossiveisDoEndereco,
  hashLegadoDoEndereco,
  hashParaConsultar,
} from "./exclusoes";
import { regravarHashesLegadosDaListaDeExclusao } from "./regravar-hashes-legados";

const ORG_A = "a0000000-0000-4000-8000-000000000001";
const ORG_B = "b0000000-0000-4000-8000-000000000002";
const TELEFONE = "+5548999990000";

function sha(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex");
}

describe("hash da lista de exclusão", () => {
  it("é HMAC com a chave derivada da instalação, sobre organização e telefone, e não o SHA-256 puro", () => {
    const chave = Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(CHAVE_DA_INSTALACAO, "base64"),
        Buffer.from("deskcomm/chave-derivada/v1", "utf8"),
        Buffer.from("campaign_suppressions.recipient_address_hash", "utf8"),
        32,
      ),
    );
    const esperado =
      "h1:" + createHmac("sha256", chave).update(`${ORG_A}|${TELEFONE}`, "utf8").digest("hex");
    expect(hashDoEndereco(ORG_A, TELEFONE)).toBe(esperado);
    expect(hashDoEndereco(ORG_A, TELEFONE)).not.toContain(sha(TELEFONE));
    expect(ehHashLegado(hashDoEndereco(ORG_A, TELEFONE))).toBe(false);
  });

  it("normaliza antes, e o mesmo número dá hashes diferentes em duas empresas", () => {
    expect(hashDoEndereco(ORG_A, "+55 (48) 99999-0000")).toBe(hashDoEndereco(ORG_A, TELEFONE));
    expect(hashDoEndereco(ORG_A, TELEFONE)).not.toBe(hashDoEndereco(ORG_B, TELEFONE));
  });

  it("o hash antigo segue sendo encontrado: a consulta lê os dois formatos", () => {
    const legado = hashLegadoDoEndereco("+55 48 99999-0000");
    expect(legado).toBe(sha(TELEFONE));
    expect(ehHashLegado(legado)).toBe(true);
    expect(hashesPossiveisDoEndereco(ORG_A, TELEFONE)).toEqual([
      hashDoEndereco(ORG_A, TELEFONE),
      legado,
    ]);

    const soAntigo = hashParaConsultar(ORG_A, new Set([legado]));
    expect(soAntigo(TELEFONE)).toBe(legado);
    const soNovo = hashParaConsultar(ORG_A, new Set([hashDoEndereco(ORG_A, TELEFONE)]));
    expect(soNovo(TELEFONE)).toBe(hashDoEndereco(ORG_A, TELEFONE));
    expect(hashParaConsultar(ORG_A, new Set<string>())(TELEFONE)).toBe(
      hashDoEndereco(ORG_A, TELEFONE),
    );
  });
});

describe("regravação dos hashes antigos", () => {
  it("regrava só quando o telefone do contato dá o hash gravado, e audita por empresa", async () => {
    const consultas: Array<{ texto: string; valores: unknown[] }> = [];
    const linhas = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        organization_id: ORG_A,
        hash: sha(TELEFONE),
        telefones: ["+5511999990000", TELEFONE],
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        organization_id: ORG_A,
        hash: sha("+5548888880000"),
        telefones: null,
      },
      {
        id: "00000000-0000-4000-8000-000000000003",
        organization_id: ORG_A,
        hash: sha("+5548777770000"),
        telefones: [TELEFONE],
      },
      {
        id: "00000000-0000-4000-8000-000000000004",
        organization_id: ORG_B,
        hash: sha(TELEFONE),
        telefones: [TELEFONE],
      },
    ];
    const pool = {
      query: vi.fn(async (texto: string, valores: unknown[] = []) => {
        consultas.push({ texto, valores });
        if (texto.includes("from public.campaign_suppressions s"))
          return { rows: linhas, rowCount: linhas.length };
        if (texto.includes("update public.campaign_suppressions")) {
          if (valores[1] === "00000000-0000-4000-8000-000000000004") {
            throw Object.assign(new Error("duplicate key"), { code: "23505" });
          }
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      }),
    };

    const r = await regravarHashesLegadosDaListaDeExclusao(pool as never);
    expect(r).toEqual({ regravados: 1, semNumero: 1, naoConferem: 1, naoGravados: 1 });

    const update = consultas.find((c) => c.texto.includes("update public.campaign_suppressions"));
    expect(update?.valores).toEqual([
      hashDoEndereco(ORG_A, TELEFONE),
      linhas[0]!.id,
      linhas[0]!.hash,
    ]);
    const auditoria = consultas.filter((c) =>
      c.texto.includes("campaign.suppression_hashes_rekeyed"),
    );
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]!.valores).toEqual([ORG_A, JSON.stringify({ linhas: 1 })]);
  });
});
