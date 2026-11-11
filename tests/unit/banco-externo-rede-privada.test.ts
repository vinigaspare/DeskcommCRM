/**
 * BANCO EXTERNO NA REDE PRIVADA: BLOQUEADO ATÉ A INSTALAÇÃO LIBERAR.
 *
 * Quem cadastra a conexão é o admin de uma EMPRESA; a rede privada é de quem
 * administra a instalação. Com a chave desligada (o padrão), uma conexão já
 * gravada que aponta para a rede privada continua lá, mas não abre: o driver
 * nem é chamado, e a resposta diz quem resolve. Com a chave ligada, abre como
 * antes. Nada aqui abre socket: o driver é dublado e o endereço é literal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ liberada: false, abertos: 0 }));

vi.mock("@/lib/external-db/rede-privada", () => ({
  redePrivadaLiberadaParaBancoExterno: async () => estado.liberada,
}));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async () => true }));
vi.mock("@/lib/external-db/credenciais", () => ({
  carregarConexao: async () => ({
    ok: true,
    conexao: { id: "fc000000-0000-4000-8000-0000000000c1", host: "10.0.0.7", port: 5432 },
  }),
}));
vi.mock("@/lib/external-db/drivers", () => ({
  abrirDialeto: () => {
    estado.abertos++;
    return {};
  },
}));

import { respostaDeAcesso } from "@/app/api/v1/external-db/_falha";
import { abrirAcesso } from "@/lib/external-db/acesso";

const ORG = "fc000000-0000-4000-8000-000000000001";
const CONEXAO = "fc000000-0000-4000-8000-0000000000c1";

beforeEach(() => {
  estado.liberada = false;
  estado.abertos = 0;
});

describe("conexão gravada que aponta para a rede privada", () => {
  it("com a chave desligada, não abre e diz por quê", async () => {
    const r = await abrirAcesso({} as never, ORG, CONEXAO);
    expect(r).toEqual({ ok: false, motivo: "rede_privada_desligada" });
    expect(estado.abertos).toBe(0);

    const resposta = respostaDeAcesso("rede_privada_desligada", { requestId: "req-1" });
    expect(resposta.status).toBe(422);
    const corpo = (await resposta.json()) as { error: { code: string; message: string } };
    expect(corpo.error.code).toBe("external_db_rede_privada_bloqueada");
    expect(corpo.error.message).toMatch(/quem administra a instalação/);
  });

  it("com a chave ligada pela instalação, abre como antes", async () => {
    estado.liberada = true;
    const r = await abrirAcesso({} as never, ORG, CONEXAO);
    expect(r.ok).toBe(true);
    expect(estado.abertos).toBe(1);
  });
});
