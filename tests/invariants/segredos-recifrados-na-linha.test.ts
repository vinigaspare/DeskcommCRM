/**
 * A RECIFRAGEM DO WORKER AMARRA À LINHA O QUE ESTAVA NO FORMATO ANTIGO.
 *
 * `lib/crypto/recifrar-legados.ts` roda numa partida do worker. Aqui ela roda contra
 * o banco do baseline, nas cinco tabelas que guardam segredo cifrado:
 * - o segredo antigo de cada uma passa ao formato novo e abre só na própria linha;
 * - a segunda passada não acha mais nada;
 * - linha que não abre (cifrada com outra chave) fica como estava e é contada;
 * - linha já no formato novo não é tocada.
 */
import { createCipheriv, randomBytes } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AI_CRED_AES_KEY = "iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=";
});

import { decryptKey, encryptKey } from "@/lib/crypto/aes_gcm";
import { contextoDaCredencialDeIa, type ContextoDoSegredo } from "@/lib/crypto/contexto-do-segredo";
import { recifrarSegredosLegados } from "@/lib/crypto/recifrar-legados";

const CHAVE = Buffer.from("iBc1Z2gYaAH4rEHs1dHQ2dvNQ6t4OfrdE1/Y6OSvtZY=", "base64");
const OUTRA_CHAVE = randomBytes(32);

const ORG = "e6000000-0000-4000-8000-000000000001";
const CRED_ANTIGA = "e6000000-1111-4000-8000-000000000001";
const CRED_NOVA = "e6000000-1111-4000-8000-000000000002";
const CRED_OUTRA_CHAVE = "e6000000-1111-4000-8000-000000000003";
const CONEXAO = "e6000000-2222-4000-8000-000000000001";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 2,
});

function legado(texto: string, chave = CHAVE) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave, iv);
  const ciphertext = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return { ciphertext, iv, tag: c.getAuthTag() };
}

async function ler(sql: string, params: unknown[]): Promise<{ ciphertext: Buffer; iv: Buffer; tag: Buffer }> {
  const { rows } = await pool.query(sql, params);
  const r = rows[0] as { ct: Buffer; iv: Buffer; tag: Buffer };
  return { ciphertext: r.ct, iv: r.iv, tag: r.tag };
}

function abre(c: { ciphertext: Buffer; iv: Buffer; tag: Buffer }, ctx: ContextoDoSegredo): string {
  try {
    return decryptKey(c, ctx);
  } catch {
    return "<não abriu>";
  }
}

const credencial = (id: string) =>
  ler(
    "select api_key_encrypted ct, api_key_iv iv, api_key_tag tag from public.ai_provider_credentials where id = $1",
    [id],
  );

let ivDaNovaAntes: Buffer;

beforeAll(async () => {
  await pool.query(
    `insert into public.organizations(id, slug, legal_name, display_name) values ($1, 'l6-org', 'Org L6', 'Org L6')`,
    [ORG],
  );
  const nova = encryptKey("sk-ja-nova", contextoDaCredencialDeIa(ORG, CRED_NOVA));
  ivDaNovaAntes = nova.iv;
  const linhas: Array<[string, { ciphertext: Buffer; iv: Buffer; tag: Buffer }, string]> = [
    [CRED_ANTIGA, legado("sk-antiga"), "antiga"],
    [CRED_NOVA, nova, "nova"],
    [CRED_OUTRA_CHAVE, legado("sk-de-outra-instalacao", OUTRA_CHAVE), "outra chave"],
  ];
  for (const [id, c, rotulo] of linhas) {
    await pool.query(
      `insert into public.ai_provider_credentials
         (id, organization_id, provider, label, api_key_encrypted, api_key_iv, api_key_tag, api_key_last4, is_active)
       values ($1, $2, 'openai', $3, $4, $5, $6, '0000', true)`,
      [id, ORG, rotulo, c.ciphertext, c.iv, c.tag],
    );
  }
  const senha = legado("senha-do-erp");
  await pool.query(
    `insert into public.external_db_connections
       (id, organization_id, label, host, database_name, username, password_encrypted, password_iv, password_tag)
     values ($1, $2, 'banco fictício', 'db.invalid', 'loja', 'leitor', $3, $4, $5)`,
    [CONEXAO, ORG, senha.ciphertext, senha.iv, senha.tag],
  );
  const trunk = legado("senha-do-ramal");
  await pool.query(
    `insert into public.voip_trunk_settings
       (organization_id, host, username, password_encrypted, password_iv, password_tag, password_last4, endpoint_name)
     values ($1, 'sip.invalid', 'ramal', $2, $3, $4, '0000', 'l6-trunk')`,
    [ORG, trunk.ciphertext, trunk.iv, trunk.tag],
  );
  const mcp = legado("chave-do-mcp");
  await pool.query(
    `update public.organizations
        set mcp_externo_chave_encrypted = $2, mcp_externo_chave_iv = $3, mcp_externo_chave_tag = $4
      where id = $1`,
    [ORG, mcp.ciphertext, mcp.iv, mcp.tag],
  );
  const resend = legado("re_chave_da_resend");
  await pool.query(
    `insert into public.platform_config (chave, eh_segredo, ciphertext, iv, tag, last4)
     values ('L6_SEGREDO_DE_TESTE', true, $1, $2, $3, '0000')
     on conflict (chave) do update set ciphertext = excluded.ciphertext, iv = excluded.iv, tag = excluded.tag`,
    [resend.ciphertext, resend.iv, resend.tag],
  );
}, 60_000);

afterAll(async () => {
  await pool.end();
});

describe("a recifragem amarra à linha o segredo antigo", () => {
  let primeira: Awaited<ReturnType<typeof recifrarSegredosLegados>>;

  beforeAll(async () => {
    primeira = await recifrarSegredosLegados(pool);
  }, 60_000);

  it("converte a credencial de IA antiga, que passa a abrir só na própria linha", async () => {
    const c = await credencial(CRED_ANTIGA);
    expect(c.iv).toHaveLength(16);
    expect(abre(c, contextoDaCredencialDeIa(ORG, CRED_ANTIGA))).toBe("sk-antiga");
    expect(abre(c, contextoDaCredencialDeIa(ORG, CRED_NOVA))).toBe("<não abriu>");
  });

  it("converte a senha do banco externo, que não abre como chave de IA", async () => {
    const c = await ler(
      "select password_encrypted ct, password_iv iv, password_tag tag from public.external_db_connections where id = $1",
      [CONEXAO],
    );
    const ctx: ContextoDoSegredo = { proposito: "external_db_connections.password", organizacao: ORG, linha: CONEXAO };
    expect(abre(c, ctx)).toBe("senha-do-erp");
    expect(abre(c, contextoDaCredencialDeIa(ORG, CONEXAO))).toBe("<não abriu>");
  });

  it("converte a senha do trunk, a chave do MCP externo e o segredo da instalação", async () => {
    const trunk = await ler(
      "select password_encrypted ct, password_iv iv, password_tag tag from public.voip_trunk_settings where organization_id = $1",
      [ORG],
    );
    expect(abre(trunk, { proposito: "voip_trunk_settings.password", organizacao: ORG, linha: ORG })).toBe(
      "senha-do-ramal",
    );
    const mcp = await ler(
      "select mcp_externo_chave_encrypted ct, mcp_externo_chave_iv iv, mcp_externo_chave_tag tag from public.organizations where id = $1",
      [ORG],
    );
    expect(abre(mcp, { proposito: "organizations.mcp_externo_chave", organizacao: ORG, linha: ORG })).toBe(
      "chave-do-mcp",
    );
    const config = await ler(
      "select ciphertext ct, iv, tag from public.platform_config where chave = 'L6_SEGREDO_DE_TESTE'",
      [],
    );
    expect(
      abre(config, { proposito: "platform_config.valor", organizacao: null, linha: "L6_SEGREDO_DE_TESTE" }),
    ).toBe("re_chave_da_resend");
  });

  it("deixa como estava a linha que não abre, e a conta", async () => {
    const c = await credencial(CRED_OUTRA_CHAVE);
    expect(c.iv).toHaveLength(12);
    expect(primeira.naoAbriram).toBeGreaterThanOrEqual(1);
  });

  it("não toca na linha que já estava no formato novo", async () => {
    const c = await credencial(CRED_NOVA);
    expect(c.iv.equals(ivDaNovaAntes)).toBe(true);
    expect(abre(c, contextoDaCredencialDeIa(ORG, CRED_NOVA))).toBe("sk-ja-nova");
  });

  it("a segunda passada não recifra mais nada", async () => {
    expect(primeira.recifrados).toBeGreaterThanOrEqual(5);
    const segunda = await recifrarSegredosLegados(pool);
    expect(segunda.recifrados).toBe(0);
    expect(segunda.mudaramNoMeio).toBe(0);
  });
});
