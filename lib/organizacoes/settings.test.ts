import { describe, expect, it, vi } from "vitest";

import {
  diferencaDeTopo,
  gravarSettingsDaOrganizacao,
  mesclarSettingsDaOrganizacao,
} from "./settings";

const ORG = "fb610000-0000-4000-8000-0000000000b1";

function adminComRpc(resposta: { data: unknown; error: unknown }) {
  const rpc = vi.fn(async () => resposta);
  return { admin: { rpc } as never, rpc };
}

describe("diferencaDeTopo", () => {
  it("manda só as chaves de topo que mudaram", () => {
    const atual = { security: { mfa_required: true }, routing: { mode: "manual" }, macros: [1] };
    const novo = { ...atual, routing: { mode: "round_robin" } };
    expect(diferencaDeTopo(atual, novo)).toEqual({
      patch: { routing: { mode: "round_robin" } },
      remover: [],
    });
  });

  it("chave que sumiu ou ficou undefined vai para remover", () => {
    const atual = { a: 1, b: 2, c: 3 };
    expect(diferencaDeTopo(atual, { a: 1, c: undefined })).toEqual({
      patch: {},
      remover: ["c", "b"],
    });
  });

  it("compara por valor, não por referência", () => {
    const atual = { proposals: { enabled: true, itens: [1, 2] } };
    const novo = { proposals: { enabled: true, itens: [1, 2] } };
    expect(diferencaDeTopo(atual, novo)).toEqual({ patch: {}, remover: [] });
  });

  it("sem documento anterior, tudo é novo", () => {
    expect(diferencaDeTopo(null, { x: 1 })).toEqual({ patch: { x: 1 }, remover: [] });
  });
});

describe("mesclarSettingsDaOrganizacao", () => {
  it("chama a função do banco com a organização, o patch e as remoções", async () => {
    const { admin, rpc } = adminComRpc({ data: { a: 1 }, error: null });
    const r = await mesclarSettingsDaOrganizacao(admin, ORG, { a: 1, b: undefined }, ["c"]);
    expect(rpc).toHaveBeenCalledWith("fn_mesclar_settings_da_organizacao", {
      p_org: ORG,
      p_patch: { a: 1 },
      p_remover: ["c", "b"],
    });
    expect(r).toEqual({ settings: { a: 1 }, error: null });
  });

  it("erro do banco volta como erro, sem documento", async () => {
    const { admin } = adminComRpc({ data: null, error: { message: "falhou", code: "22023" } });
    expect(await mesclarSettingsDaOrganizacao(admin, ORG, { a: 1 })).toEqual({
      settings: null,
      error: { message: "falhou", code: "22023" },
    });
  });

  it("organização inexistente volta sem documento e sem erro", async () => {
    const { admin } = adminComRpc({ data: null, error: null });
    expect(await mesclarSettingsDaOrganizacao(admin, ORG, { a: 1 })).toEqual({
      settings: null,
      error: null,
    });
  });
});

describe("gravarSettingsDaOrganizacao", () => {
  it("grava a diferença de topo entre o lido e o novo", async () => {
    const { admin, rpc } = adminComRpc({ data: {}, error: null });
    await gravarSettingsDaOrganizacao(admin, ORG, { a: 1, b: { x: 1 } }, { a: 1, b: { x: 2 } });
    expect(rpc).toHaveBeenCalledWith("fn_mesclar_settings_da_organizacao", {
      p_org: ORG,
      p_patch: { b: { x: 2 } },
      p_remover: [],
    });
  });
});
