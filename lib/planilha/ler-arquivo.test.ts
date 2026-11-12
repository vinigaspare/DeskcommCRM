import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { IMPORT_MAX_DATA_ROWS, parseImportFile } from "@/lib/planilha/ler-arquivo";

function csv(texto: string): ArrayBuffer {
  const b = new TextEncoder().encode(texto);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

describe("parseImportFile — teto de linhas", () => {
  it("respeita maxLinhas e diz o teto efetivo na mensagem", async () => {
    const r = await parseImportFile(csv("empresa;telefone\nA;1\nB;2\nC;3\n"), "lista.csv", {
      maxLinhas: 2,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("2");
  });

  it("aceita exatamente maxLinhas linhas de dados", async () => {
    const r = await parseImportFile(csv("empresa;telefone\nA;1\nB;2\n"), "lista.csv", {
      maxLinhas: 2,
    });
    expect(r.ok).toBe(true);
  });

  it("sem opções o teto continua sendo o de 2.000 linhas", async () => {
    const corpo = (n: number) =>
      "empresa;telefone\n" + Array.from({ length: n }, (_, i) => `E${i};${i}`).join("\n") + "\n";
    expect(IMPORT_MAX_DATA_ROWS).toBe(2_000);
    expect((await parseImportFile(csv(corpo(2_000)), "lista.csv")).ok).toBe(true);
    const r = await parseImportFile(csv(corpo(2_001)), "lista.csv");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("2000");
  });
});

describe("parseImportFile — formato", () => {
  it("recusa .txt", async () => {
    const r = await parseImportFile(csv("empresa;telefone\nA;1\n"), "lista.txt");
    expect(r).toEqual({ ok: false, error: "Formato não suportado — envie .csv ou .xlsx." });
  });
});

/* ───────────── XLSX: o que o arquivo não decide sobre o servidor ───────────── */

function xlsx(partes: Record<string, string>): ArrayBuffer {
  const zip = zipSync(Object.fromEntries(Object.entries(partes).map(([k, v]) => [k, strToU8(v)])));
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
}

const WORKBOOK = `<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const RELS = `<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
const ABA = (linhas: string, sobra = "") =>
  `<?xml version="1.0"?><worksheet><sheetData>${linhas}</sheetData>${sobra}</worksheet>`;
const LINHAS_OK =
  `<row r="1"><c r="A1" t="inlineStr"><is><t>empresa</t></is></c></row>` +
  `<row r="2"><c r="A2" t="inlineStr"><is><t>Alfa</t></is></c></row>`;

describe("parseImportFile — XLSX com teto", () => {
  it("a soma do XML descompactado tem teto, mesmo com cada parte abaixo do teto de uma", async () => {
    const r = await parseImportFile(
      xlsx({
        "xl/workbook.xml": WORKBOOK,
        "xl/_rels/workbook.xml.rels": RELS,
        "xl/sharedStrings.xml": `<sst>${" ".repeat(35 * 1024 * 1024)}</sst>`,
        "xl/worksheets/sheet1.xml": ABA(LINHAS_OK, " ".repeat(30 * 1024 * 1024)),
      }),
      "lista.xlsx",
    );
    expect(r).toEqual({ ok: false, error: "Planilha grande demais para importar de uma vez." });
  });

  it("aba que não é a primeira não entra na conta nem na memória", async () => {
    const r = await parseImportFile(
      xlsx({
        "xl/workbook.xml": WORKBOOK,
        "xl/_rels/workbook.xml.rels": RELS,
        "xl/worksheets/sheet1.xml": ABA(LINHAS_OK),
        "xl/worksheets/sheet2.xml": ABA("", " ".repeat(35 * 1024 * 1024)),
        "xl/worksheets/sheet3.xml": ABA("", " ".repeat(35 * 1024 * 1024)),
      }),
      "lista.xlsx",
    );
    expect(r).toEqual({ ok: true, sheet: { headers: ["empresa"], rows: [["Alfa"]] } });
  });

  it("texto compartilhado aberto e nunca fechado: recusa logo, sem varrer o arquivo de novo a cada abertura", async () => {
    const inicio = performance.now();
    const r = await parseImportFile(
      xlsx({
        "xl/workbook.xml": WORKBOOK,
        "xl/_rels/workbook.xml.rels": RELS,
        "xl/sharedStrings.xml": `<sst>${"<si>".repeat(20_000)}</sst>`,
        "xl/worksheets/sheet1.xml": ABA(LINHAS_OK),
      }),
      "lista.xlsx",
    );
    expect(r).toEqual({ ok: false, error: "Não consegui ler o arquivo XLSX." });
    expect(performance.now() - inicio).toBeLessThan(500);
  });

  it("linha aberta e nunca fechada também é recusada", async () => {
    const r = await parseImportFile(
      xlsx({
        "xl/workbook.xml": WORKBOOK,
        "xl/_rels/workbook.xml.rels": RELS,
        "xl/worksheets/sheet1.xml": ABA(LINHAS_OK + "<row r=\"3\"><c r=\"A3\"><v>1</v></c>"),
      }),
      "lista.xlsx",
    );
    expect(r).toEqual({ ok: false, error: "Não consegui ler o arquivo XLSX." });
  });

  it("coluna além da XFD (a última do Excel) é recusada", async () => {
    const r = await parseImportFile(
      xlsx({
        "xl/workbook.xml": WORKBOOK,
        "xl/_rels/workbook.xml.rels": RELS,
        "xl/worksheets/sheet1.xml": ABA(LINHAS_OK + `<row r="3"><c r="XFE3"><v>1</v></c></row>`),
      }),
      "lista.xlsx",
    );
    expect(r).toEqual({ ok: false, error: "Não consegui ler o arquivo XLSX." });
  });

  it("células vazias que a referência de coluna faz montar têm teto", async () => {
    const linhas = Array.from(
      { length: 300 },
      (_, i) => `<row r="${i + 1}"><c r="XFD${i + 1}"><v>${i}</v></c></row>`,
    ).join("");
    const r = await parseImportFile(
      xlsx({ "xl/workbook.xml": WORKBOOK, "xl/_rels/workbook.xml.rels": RELS, "xl/worksheets/sheet1.xml": ABA(linhas) }),
      "lista.xlsx",
    );
    expect(r).toEqual({ ok: false, error: "Planilha grande demais para importar de uma vez." });
  });
});
