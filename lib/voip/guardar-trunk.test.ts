/**
 * Salvar o tronco SIP que já existe, deixando a senha em branco, mantém a senha
 * cifrada. O dublê do banco faz o que o Postgres faz: no upsert, a linha
 * proposta ao INSERT passa pelo NOT NULL antes de o conflito virar UPDATE, então
 * um upsert sem `password_encrypted` falha mesmo com a linha já gravada.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { guardarTrunk } from "@/lib/voip/guardar-trunk";

vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/crypto/aes_gcm", () => ({
  encryptKey: vi.fn(() => ({
    ciphertext: Buffer.from("cifra-nova"),
    iv: Buffer.from("iv"),
    tag: Buffer.from("tag"),
    last4: "9999",
  })),
  bufToBytea: (b: Buffer) => `\\x${b.toString("hex")}`,
}));

const ORG = "fd000000-0000-4000-8000-000000000001";
const NOT_NULL = ["password_encrypted", "password_iv", "password_tag", "host", "username"];

type Linha = Record<string, unknown>;

function banco(inicial: Linha | null) {
  let linha = inicial ? { ...inicial } : null;
  const admin = {
    from: () => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.maybeSingle = async () => ({ data: linha ? { organization_id: ORG } : null, error: null });
      b.upsert = async (proposta: Linha) => {
        const nulo = NOT_NULL.find((c) => proposta[c] === undefined || proposta[c] === null);
        if (nulo) {
          return { error: { message: `null value in column "${nulo}" violates not-null constraint` } };
        }
        linha = { ...(linha ?? {}), ...proposta };
        return { error: null };
      };
      b.update = (mudanca: Linha) => ({
        eq: async () => {
          linha = { ...(linha as Linha), ...mudanca };
          return { error: null };
        },
      });
      return b;
    },
  };
  return { admin: admin as never, atual: () => linha };
}

const GRAVADA: Linha = {
  organization_id: ORG,
  host: "sip.antigo.exemplo.test",
  port: 5060,
  username: "antigo",
  password_encrypted: "\\xcifra-antiga",
  password_iv: "\\xiv",
  password_tag: "\\xtag",
  password_last4: "1234",
};

const pedido = { orgId: ORG, userId: "u1", host: "sip.novo.exemplo.test", port: 5080, username: "novo", fromDomain: null, isActive: true };

describe("guardarTrunk", () => {
  beforeEach(() => vi.clearAllMocks());

  it("tronco já gravado, senha em branco: salva o resto e mantém a senha cifrada", async () => {
    const db = banco(GRAVADA);
    const r = await guardarTrunk({ admin: db.admin, ...pedido });
    expect(r).toEqual({ ok: true });
    expect(db.atual()).toMatchObject({
      host: "sip.novo.exemplo.test",
      port: 5080,
      username: "novo",
      password_encrypted: "\\xcifra-antiga",
      password_last4: "1234",
    });
  });

  it("tronco já gravado, senha nova: troca a senha cifrada", async () => {
    const db = banco(GRAVADA);
    const r = await guardarTrunk({ admin: db.admin, ...pedido, password: "senha-ficticia" });
    expect(r).toEqual({ ok: true });
    expect(db.atual()).toMatchObject({ password_last4: "9999", host: "sip.novo.exemplo.test" });
    expect(db.atual()?.password_encrypted).not.toBe("\\xcifra-antiga");
  });

  it("primeiro cadastro sem senha é recusado antes de gravar", async () => {
    const db = banco(null);
    const r = await guardarTrunk({ admin: db.admin, ...pedido });
    expect(r).toEqual({ ok: false, motivo: "senha_obrigatoria_na_criacao" });
    expect(db.atual()).toBeNull();
  });

  it("primeiro cadastro com senha cria a linha", async () => {
    const db = banco(null);
    const r = await guardarTrunk({ admin: db.admin, ...pedido, password: "senha-ficticia" });
    expect(r).toEqual({ ok: true });
    expect(db.atual()).toMatchObject({ organization_id: ORG, password_last4: "9999" });
  });
});
