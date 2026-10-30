// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { filtersFromParams, filtersToParams } from "@/lib/kanban/filters";
import {
  FILTROS_PADRAO_DOS_CONTATOS,
  TELAS_COM_VISAO,
  filtrosDaInboxParaSalvar,
  filtrosDaInboxSalvos,
  filtrosDosContatosParaSalvar,
  filtrosDosContatosSalvos,
  visaoEntradaSchema,
} from "@/lib/visoes-salvas/regras";

/**
 * Nautilus: as visões salvas. A tela nunca confia no que volta do banco: lê
 * campo a campo, e o que perdeu o sentido cai no padrão em vez de quebrar.
 */

const CANAL = "5d2ddc90-3d12-4b12-941e-e437f796f896";
const PESSOA = "4fdb1ed3-98ca-47eb-97ad-ca68784cd957";

describe("Inbox: salvar e aplicar", () => {
  it("ida e volta guarda tudo o que estava ligado", () => {
    const filtros = {
      tab: "all" as const,
      search: " maria ",
      onlyUnread: true,
      onlyGroups: false,
      channel_session_id: CANAL,
      tag: ["vip", "retorno"],
      tagMode: "ou" as const,
      assigned_to: PESSOA,
    };
    const salvo = filtrosDaInboxParaSalvar(filtros);
    expect(salvo).toEqual({
      tab: "all",
      search: "maria",
      onlyUnread: true,
      channel_session_id: CANAL,
      tag: ["vip", "retorno"],
      tagMode: "ou",
      assigned_to: PESSOA,
    });
    expect(filtrosDaInboxSalvos(JSON.parse(JSON.stringify(salvo)))).toEqual({
      ...filtros,
      search: "maria",
    });
  });

  it("⛔ campo fora do formato cai no padrão e não chega à tela", () => {
    expect(
      filtrosDaInboxSalvos({
        tab: "inexistente",
        search: 42,
        onlyUnread: "sim",
        channel_session_id: "não é uuid",
        tag: [1, "", "ok"],
        tagMode: "talvez",
        assigned_to: "x",
        lixo: true,
      }),
    ).toEqual({ tab: "all", search: "", onlyUnread: false, onlyGroups: false, tag: ["ok"] });
  });

  it("na aba Minhas o atendente escolhido não vale (como no clique da aba)", () => {
    expect(filtrosDaInboxSalvos({ tab: "mine", assigned_to: PESSOA }).assigned_to).toBeUndefined();
  });
});

describe("Funil: a visão guarda a string do link", () => {
  it("volta pelo mesmo leitor dos links do funil", () => {
    const filtros = filtersFromParams(new URLSearchParams("owner=unassigned&status=open&tag=vip&tag=novo&modo=ou&q=ana"));
    const salvo = { qs: filtersToParams(filtros) };
    expect(filtersFromParams(new URLSearchParams(salvo.qs))).toEqual(filtros);
  });
});

describe("o cadastro", () => {
  it("⛔ recusa tela desconhecida, nome vazio e filtros que não são objeto", () => {
    const ok = { tela: "inbox", nome: "Minhas não lidas", filtros: { tab: "mine" } };
    expect(visaoEntradaSchema.safeParse(ok).success).toBe(true);
    expect(visaoEntradaSchema.safeParse({ ...ok, tela: "agenda" }).success).toBe(false);
    expect(visaoEntradaSchema.safeParse({ ...ok, nome: "  " }).success).toBe(false);
    expect(visaoEntradaSchema.safeParse({ ...ok, filtros: "tab=mine" }).success).toBe(false);
    expect(visaoEntradaSchema.safeParse({ ...ok, filtros: { q: "x".repeat(5000) } }).success).toBe(false);
  });
});

describe("o banco: migration 9902 × baseline", () => {
  it("o corpo da migration está no baseline, sem diferença", () => {
    const raiz = join(__dirname, "..", "..");
    const migration = readFileSync(join(raiz, "supabase/migrations/20261030000000_9902_visoes_salvas.sql"), "utf8");
    const baseline = readFileSync(join(raiz, "supabase/baseline.sql"), "utf8");
    expect(baseline.includes(migration.split("\n").slice(2).join("\n"))).toBe(true);
  });
});

describe("visões em Contatos", () => {
  const ORIGENS = ["manual", "whatsapp", "meta_ads"];

  it("ida e volta: o que se salva é o que volta", () => {
    const filtros = {
      search: "maria",
      tags: ["vip", "clinica"],
      tagMode: "ou" as const,
      source: "meta_ads",
      soPessoais: false,
      orderBy: "display_name" as const,
      orderDir: "asc" as const,
      limit: 50 as const,
      colunasOcultas: ["email" as const, "status" as const],
    };
    expect(filtrosDosContatosSalvos(filtrosDosContatosParaSalvar(filtros), ORIGENS)).toEqual(filtros);
  });

  it("visão vazia volta ao padrão da tela", () => {
    expect(filtrosDosContatosSalvos({}, ORIGENS)).toEqual(FILTROS_PADRAO_DOS_CONTATOS);
  });

  it("⛔ campo estragado ou que deixou de existir cai no padrão, sem quebrar", () => {
    const v = filtrosDosContatosSalvos(
      {
        orderBy: "senha",
        orderDir: "lado",
        limit: 1000,
        source: "origem-que-saiu",
        colunasOcultas: ["nome", "email", 42],
        tags: "vip",
        soPessoais: "sim",
      },
      ORIGENS,
    );
    expect(v.orderBy).toBe("last_activity_at");
    expect(v.orderDir).toBe("desc");
    expect(v.limit).toBe(25);
    expect(v.source).toBeUndefined();
    expect(v.colunasOcultas).toEqual(["email"]);
    expect(v.tags).toEqual([]);
    expect(v.soPessoais).toBe(false);
  });

  it("o banco aceita a tela contatos (9911)", () => {
    expect(TELAS_COM_VISAO).toContain("contatos");
  });
});
