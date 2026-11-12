// lib/propostas/pdf-da-proposta-imagem.test.ts
//
// A imagem do item de catálogo chega ao PDF como BYTES já baixados pelo servidor,
// pela busca que julga cada salto, e nunca como endereço para o renderizador
// buscar sozinho. Só PNG e JPEG passam, e falha vira "sem imagem".
import { beforeEach, describe, expect, it, vi } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mocks: Record<string, any> = vi.hoisted(() => ({
  montarDocumentoDaProposta: vi.fn(),
  renderDocumentoPdf: vi.fn(),
  marcaDaOrganizacaoParaPdf: vi.fn(),
  buscarMidiaExterna: vi.fn(),
}));

vi.mock("./documento/documento-da-proposta", async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>;
  return { ...original, montarDocumentoDaProposta: mocks.montarDocumentoDaProposta };
});
vi.mock("./documento/pdf-do-documento", () => ({ renderDocumentoPdf: mocks.renderDocumentoPdf }));
vi.mock("./marca-da-organizacao-para-pdf", () => ({ marcaDaOrganizacaoParaPdf: mocks.marcaDaOrganizacaoParaPdf }));
vi.mock("@/lib/messaging/media/url-de-midia-externa", () => ({ buscarMidiaExterna: mocks.buscarMidiaExterna }));

import {
  montarPdfDaProposta,
  PRAZO_DA_IMAGEM_DO_PDF_MS,
  TETO_DA_IMAGEM_DO_PDF_BYTES,
  type PropostaParaPdf,
} from "./pdf-da-proposta";

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');

const PRODUTOS = [
  { id: "p-png", imagem_url: "https://cdn.exemplo/a.png" },
  { id: "p-jpg", imagem_url: "https://cdn.exemplo/b.jpg" },
  { id: "p-svg", imagem_url: "https://cdn.exemplo/c.svg" },
  { id: "p-recusado", imagem_url: "https://cdn.exemplo/redireciona" },
  { id: "p-sem", imagem_url: null },
];

function proposta(): PropostaParaPdf {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    contact_id: "contato-1",
    titulo: "Pedido",
    versao: 1,
    condicoes: null,
    template_slug: "site",
    secoes_editadas: null,
    briefing_json: {},
    total_cents: 1000,
    moeda: "BRL",
    prazo_dias_uteis: 10,
    valid_until: "2026-12-31",
    created_at: "2026-11-01T00:00:00.000Z",
  };
}

function admin() {
  const cadeia = (data: unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = {
      select: () => q,
      eq: () => q,
      in: () => q,
      order: async () => ({ data, error: null }),
      maybeSingle: async () => ({ data, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok),
    };
    return q;
  };
  return {
    from: (tabela: string) => {
      if (tabela === "crm_proposal_items") {
        return cadeia(
          PRODUTOS.map((p) => ({
            descricao: p.id,
            quantidade: 1,
            preco_unitario_cents: 100,
            desconto_cents: 0,
            product_id: p.id,
          })),
        );
      }
      if (tabela === "catalog_products") return cadeia(PRODUTOS);
      if (tabela === "contacts") return cadeia({ name: "Maria", display_name: "Maria", email: null, phone_number: null });
      throw new Error(`tabela inesperada: ${tabela}`);
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.montarDocumentoDaProposta.mockResolvedValue({
    modelo: { slug: "site" },
    secoes: [],
    pendencias: [],
    camposFaltando: [],
  });
  mocks.marcaDaOrganizacaoParaPdf.mockResolvedValue({ appName: null, accentHex: null, logoUrl: null });
  mocks.renderDocumentoPdf.mockResolvedValue(Buffer.from("%PDF"));
  mocks.buscarMidiaExterna.mockImplementation(async (url: string) => {
    if (url.endsWith(".png")) return { buffer: PNG, mime: "image/png", url };
    if (url.endsWith(".jpg")) return { buffer: JPEG, mime: "image/jpeg", url };
    if (url.endsWith(".svg")) return { buffer: SVG, mime: "image/png", url };
    throw new Error("unsafe_url:private_ip");
  });
});

describe("a imagem do item no PDF da proposta", () => {
  it("vai como bytes baixados pela busca que julga cada salto, nunca como endereço", async () => {
    const r = await montarPdfDaProposta(admin() as never, ORG_ID, proposta(), {
      numero: 1,
      ano: 2026,
      t: (s: string) => s,
    });
    expect(r.ok).toBe(true);

    for (const p of PRODUTOS.filter((x) => x.imagem_url)) {
      expect(mocks.buscarMidiaExterna).toHaveBeenCalledWith(p.imagem_url, {
        maxBytes: TETO_DA_IMAGEM_DO_PDF_BYTES,
        prazoMs: PRAZO_DA_IMAGEM_DO_PDF_MS,
      });
    }
    expect(TETO_DA_IMAGEM_DO_PDF_BYTES).toBe(5 * 1024 * 1024);
    expect(PRAZO_DA_IMAGEM_DO_PDF_MS).toBe(5_000);

    const entrada = mocks.renderDocumentoPdf.mock.calls[0]![0] as {
      itens: Array<{ descricao: string; imagemUrl: string | null }>;
    };
    const imagem = new Map(entrada.itens.map((i) => [i.descricao, i.imagemUrl]));
    expect(imagem.get("p-png")).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(imagem.get("p-jpg")).toBe(`data:image/jpeg;base64,${JPEG.toString("base64")}`);
    // SVG com content-type mentindo: decide o conteúdo, e ele não é PNG nem JPEG.
    expect(imagem.get("p-svg")).toBeNull();
    // Busca recusada vira "sem imagem" e o PDF sai do mesmo jeito.
    expect(imagem.get("p-recusado")).toBeNull();
    expect(imagem.get("p-sem")).toBeNull();
    for (const url of imagem.values()) {
      if (url !== null) expect(url.startsWith("data:")).toBe(true);
    }
  });
});
