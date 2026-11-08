/**
 * O SEGREDO CIFRADO SÓ ABRE NA LINHA ONDE MORA (auditoria de 04/11/2026).
 *
 * A chave da instalação é uma só para todo segredo. Sem dado associado, um texto
 * cifrado movido de uma linha para outra abria na linha nova: a senha do banco
 * externo virava a chave da credencial de IA de quem a moveu. Com o contexto
 * (propósito, organização e linha) no GCM, o texto movido não abre.
 *
 * O formato antigo, sem contexto, ainda abre: quem atualiza não perde o que
 * guardou, e a recifragem do worker o converte.
 */
import { execFileSync } from "node:child_process";
import { createCipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

const CHAVE_DA_INSTALACAO = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";

// `lib/env.ts` lê o processo no carregamento do módulo.
vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

import { decryptKey, ehCifraLegada, encryptKey } from "@/lib/crypto/aes_gcm";
import { contextoDaCredencialDeIa, type ContextoDoSegredo } from "@/lib/crypto/contexto-do-segredo";

const ORG_A = "a0000000-0000-4000-8000-000000000001";
const ORG_B = "b0000000-0000-4000-8000-000000000002";
const CRED_A = "a0000000-1111-4000-8000-000000000001";
const CRED_A2 = "a0000000-1111-4000-8000-000000000002";
const CONEXAO_A = "a0000000-2222-4000-8000-000000000001";

const senhaDoBanco: ContextoDoSegredo = {
  proposito: "external_db_connections.password",
  organizacao: ORG_A,
  linha: CONEXAO_A,
};

function abre(cifrado: ReturnType<typeof encryptKey>, contexto: ContextoDoSegredo): string {
  try {
    return decryptKey(cifrado, contexto);
  } catch {
    return "<não abriu>";
  }
}

/** O formato de antes desta mudança: IV de 12 bytes e nenhum dado associado. */
function cifraLegada(texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", Buffer.from(CHAVE_DA_INSTALACAO, "base64"), iv);
  const ciphertext = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return { ciphertext, iv, tag: c.getAuthTag() };
}

describe("o texto cifrado abre só na linha onde mora", () => {
  it("abre na própria linha", () => {
    const c = encryptKey("senha-do-erp", senhaDoBanco);
    expect(abre(c, senhaDoBanco)).toBe("senha-do-erp");
    expect(c.iv).toHaveLength(16);
    expect(ehCifraLegada(c.iv)).toBe(false);
  });

  it("não abre como chave de IA da mesma organização (o transplante da auditoria)", () => {
    const c = encryptKey("senha-do-erp", senhaDoBanco);
    expect(abre(c, contextoDaCredencialDeIa(ORG_A, CRED_A))).toBe("<não abriu>");
  });

  it("não abre noutra linha do mesmo propósito", () => {
    const c = encryptKey("sk-da-linha-1", contextoDaCredencialDeIa(ORG_A, CRED_A));
    expect(abre(c, contextoDaCredencialDeIa(ORG_A, CRED_A2))).toBe("<não abriu>");
  });

  it("não abre na mesma linha atribuída a outra organização", () => {
    const c = encryptKey("sk-da-linha-1", contextoDaCredencialDeIa(ORG_A, CRED_A));
    expect(abre(c, contextoDaCredencialDeIa(ORG_B, CRED_A))).toBe("<não abriu>");
  });

  it("recusa contexto sem linha, em vez de amarrar a nada", () => {
    expect(() => encryptKey("x", { ...senhaDoBanco, linha: "" })).toThrow();
  });
});

describe("o formato antigo ainda abre, para quem atualiza", () => {
  it("abre com qualquer contexto e é reconhecido como antigo", () => {
    const antigo = cifraLegada("sk-antiga");
    expect(ehCifraLegada(antigo.iv)).toBe(true);
    expect(decryptKey(antigo, contextoDaCredencialDeIa(ORG_A, CRED_A))).toBe("sk-antiga");
  });
});

describe("o decifrador do kit de instalação acompanha o formato", () => {
  // `resend_da_instalacao`, em hostgator-setup-kit/_common.sh, abre o segredo da
  // tela com um node embutido. Se ele divergir daqui, a instalação perde o e-mail.
  const COMMON = readFileSync(join(process.cwd(), "hostgator-setup-kit", "_common.sh"), "utf8");
  const script = /node -e \\\n\s+"([^"]+)"/.exec(COMMON)?.[1];

  function peloKit(c: { ciphertext: Buffer; iv: Buffer; tag: Buffer }, chave: string): string {
    if (!script) throw new Error("script do kit não encontrado em _common.sh");
    const entrada = [c.ciphertext, c.iv, c.tag].map((b) => b.toString("hex")).join(" ") + ` ${chave}`;
    try {
      return execFileSync(process.execPath, ["-e", script], {
        input: entrada,
        env: { AI_CRED_AES_KEY: CHAVE_DA_INSTALACAO, PATH: process.env.PATH ?? "" },
        encoding: "utf8",
        stdio: ["pipe", "pipe", "ignore"],
      });
    } catch {
      return "<não abriu>";
    }
  }

  it("abre o envelope novo da própria chave de configuração", () => {
    const c = encryptKey("re_chave_da_resend", {
      proposito: "platform_config.valor",
      organizacao: null,
      linha: "RESEND_API_KEY",
    });
    expect(peloKit(c, "RESEND_API_KEY")).toBe("re_chave_da_resend");
  });

  it("não abre o envelope novo de outra chave de configuração", () => {
    const c = encryptKey("re_chave_da_resend", {
      proposito: "platform_config.valor",
      organizacao: null,
      linha: "GOOGLE_CLIENT_SECRET",
    });
    expect(peloKit(c, "RESEND_API_KEY")).toBe("<não abriu>");
  });

  it("abre o envelope antigo", () => {
    expect(peloKit(cifraLegada("re_antiga"), "RESEND_API_KEY")).toBe("re_antiga");
  });
});
