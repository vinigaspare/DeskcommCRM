import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O dreno da fila de remoção só remove objeto do bucket e da pasta da empresa
 * dona da linha. A remoção é com a chave de serviço, que alcança qualquer objeto
 * de qualquer bucket: sem esta régua, uma linha com o caminho de outra empresa
 * apagava o arquivo dela. O que não casa fica na fila, marcado e contado.
 */

const removes: { bucket: string; caminhos: string[] }[] = [];
const updates: { id: unknown; patch: Record<string, unknown> }[] = [];
let fila: Record<string, unknown>[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let patch: Record<string, unknown> | null = null;
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          if (patch && col === "id") updates.push({ id: val, patch });
          return q;
        },
        order: () => q,
        limit: () => Promise.resolve({ data: fila, error: null }),
        update: (p: Record<string, unknown>) => {
          patch = p;
          return q;
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok),
      };
      return q;
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (caminhos: string[]) => {
          removes.push({ bucket, caminhos });
          return { error: null };
        },
      }),
    },
  }),
}));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import {
  drainStorageRedactionQueue,
  MOTIVO_FORA_DA_EMPRESA,
  objetoDaEmpresa,
} from "./storage-redaction-queue";

const ORG = "f4000000-0000-4000-8000-000000000001";
const OUTRA = "f4000000-0000-4000-8000-000000000002";

function linha(id: string, bucket: string, object_path: string, organization_id = ORG) {
  return { id, organization_id, bucket, object_path, attempts: 0 };
}

beforeEach(() => {
  removes.length = 0;
  updates.length = 0;
  fila = [];
});

describe("objetoDaEmpresa", () => {
  it("aceita os três buckets da fila com a pasta da própria empresa", () => {
    expect(objetoDaEmpresa(linha("a", "whatsapp-media", `${ORG}/conv/msg.jpg`))).toBe(true);
    expect(objetoDaEmpresa(linha("b", "internal-media", `${ORG}/conv/note-1.png`))).toBe(true);
    expect(objetoDaEmpresa(linha("c", "propostas", `${ORG}/proposta.pdf`))).toBe(true);
    expect(objetoDaEmpresa(linha("d", "whatsapp-media", `${ORG.toUpperCase()}/avatars/x.jpg`))).toBe(true);
  });

  it("recusa outra empresa, outro bucket e caminho que sai da pasta", () => {
    expect(objetoDaEmpresa(linha("a", "whatsapp-media", `${OUTRA}/conv/msg.jpg`))).toBe(false);
    expect(objetoDaEmpresa(linha("b", "lgpd-exports", `${ORG}/export.json`))).toBe(false);
    expect(objetoDaEmpresa(linha("c", "whatsapp-media", `${ORG}/../${OUTRA}/msg.jpg`))).toBe(false);
    expect(objetoDaEmpresa(linha("d", "whatsapp-media", `${ORG}//msg.jpg`))).toBe(false);
    expect(objetoDaEmpresa(linha("e", "whatsapp-media", `/${ORG}/msg.jpg`))).toBe(false);
    expect(objetoDaEmpresa(linha("f", "whatsapp-media", `${ORG}`))).toBe(false);
    expect(objetoDaEmpresa(linha("g", "whatsapp-media", `${ORG}/a\\..\\b.jpg`))).toBe(false);
    expect(objetoDaEmpresa(linha("h", "whatsapp-media", "msg-sem-pasta.jpg"))).toBe(false);
  });
});

describe("objetoDaEmpresa: o pacote do titular", () => {
  const PEDIDO = "fb620000-0000-4000-8000-000000000181";
  it("aceita só o relatório e o arquivo de dados do pedido, na pasta da empresa", () => {
    expect(objetoDaEmpresa(linha("a", "lgpd-exports", `${ORG}/${PEDIDO}/report.pdf`))).toBe(true);
    expect(objetoDaEmpresa(linha("b", "lgpd-exports", `${ORG}/${PEDIDO}/data.json`))).toBe(true);
  });
  it("o atestado de anonimização nunca entra; outro nome, outra profundidade e outra empresa também não", () => {
    expect(objetoDaEmpresa(linha("a", "lgpd-exports", `${ORG}/${PEDIDO}/atestado.pdf`))).toBe(false);
    expect(objetoDaEmpresa(linha("b", "lgpd-exports", `${ORG}/${PEDIDO}/outro.pdf`))).toBe(false);
    expect(objetoDaEmpresa(linha("c", "lgpd-exports", `${ORG}/report.pdf`))).toBe(false);
    expect(objetoDaEmpresa(linha("d", "lgpd-exports", `${ORG}/${PEDIDO}/x/report.pdf`))).toBe(false);
    expect(objetoDaEmpresa(linha("e", "lgpd-exports", `${OUTRA}/${PEDIDO}/report.pdf`))).toBe(false);
    expect(objetoDaEmpresa(linha("f", "lgpd-exports", `${ORG}/../${PEDIDO}/report.pdf`))).toBe(false);
  });
});

describe("drainStorageRedactionQueue: só a pasta da empresa sai do bucket", () => {
  it("remove o da empresa e deixa marcado, sem remover, o que aponta para fora", async () => {
    fila = [
      linha("q-1", "whatsapp-media", `${ORG}/conv/msg.jpg`),
      linha("q-2", "whatsapp-media", `${OUTRA}/conv/msg.jpg`),
      linha("q-3", "lgpd-exports", `${ORG}/export.json`),
      linha("q-4", "internal-media", `${ORG}/../${OUTRA}/note.png`),
    ];

    const stats = await drainStorageRedactionQueue({ limit: 10 });

    expect(removes).toEqual([{ bucket: "whatsapp-media", caminhos: [`${ORG}/conv/msg.jpg`] }]);
    expect(stats).toMatchObject({ attempted: 4, deleted: 1, foraDaEmpresa: 3, failed: 0 });

    for (const id of ["q-2", "q-3", "q-4"]) {
      const u = updates.find((x) => x.id === id);
      expect(u?.patch).toMatchObject({ status: "skipped", error_message: MOTIVO_FORA_DA_EMPRESA });
    }
    expect(updates.find((x) => x.id === "q-1")?.patch).toMatchObject({ status: "deleted" });
  });
});
