/**
 * Leitura de planilha neutra (CSV e XLSX), usada pelo import B2B e pela prospecção.
 *
 * Mora em `lib/planilha/` e não em `lib/crm-b2b/` porque o módulo B2B pode estar
 * desligado, e a prospecção (núcleo) não importa de dentro de um módulo.
 *
 * CSV reusa o parser do importador de contatos (`lib/contacts/csv.ts`): RFC 4180,
 * detecta `;` do Excel em português, decodifica Latin-1.
 *
 * XLSX é lido com `fflate`, que JÁ está instalado (o pacote de skills descompacta
 * com ele). O PR original trazia `exceljs` só para isto: MIT, mas 21,8 MB
 * desempacotado, nove dependências diretas (archiver, unzipper, jszip, tmp…) e
 * ~100 pacotes novos no lockfile, para ler a PRIMEIRA aba de uma planilha. Um
 * `.xlsx` é um zip de XML; o que se lê aqui é o mínimo desse formato: a primeira
 * aba do `workbook.xml`, a tabela de textos compartilhados e as células. O que
 * fica de fora de propósito: fórmula (vale o último valor calculado, que o Excel
 * grava), estilo, data (sai o número de série; nenhum campo importado é data) e
 * `.xls` binário antigo — este é recusado com mensagem, em vez de virar lixo.
 */
import { strFromU8, unzipSync } from "fflate";

import { decodificarCsv, parseCsv } from "@/lib/contacts/csv";

export type SheetMatrix = { headers: string[]; rows: string[][] };

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_DATA_ROWS = 2_000;
/**
 * Teto do XML DESCOMPACTADO por arquivo do zip. Os 2 MB do upload são do zip; XML
 * repetitivo comprime 100x, e sem este teto um arquivo pequeno vira centenas de
 * megabytes de memória no servidor.
 */
const XLSX_MAX_XML_BYTES = 40 * 1024 * 1024;
/**
 * Teto da SOMA do XML descompactado que a leitura guarda. O teto por arquivo
 * sozinho deixava um zip com muitas abas de 40 MB cada virar gigabytes; agora só
 * entram as partes que a leitura usa (o workbook, a primeira aba e os textos
 * compartilhados), e a soma delas tem este teto.
 */
const XLSX_MAX_XML_TOTAL_BYTES = 60 * 1024 * 1024;
/** A última coluna que o Excel admite (XFD). Referência além dela não é planilha. */
const XLSX_MAX_COLUNAS = 16_384;
/**
 * Teto de células que a leitura MONTA, contando as vazias que completam a linha.
 * Uma referência de coluna pula células que o arquivo não traz, e sem teto uma
 * célula na coluna XFD em cada linha virava milhões de células na memória.
 */
const XLSX_MAX_CELULAS = 4_000_000;

const GRANDE_DEMAIS = "Planilha grande demais para importar de uma vez.";
const ILEGIVEL = "Não consegui ler o arquivo XLSX.";

export type Leitura = { ok: true; sheet: SheetMatrix } | { ok: false; error: string };

export function isXlsxFilename(name: string): boolean {
  return name.toLowerCase().endsWith(".xlsx");
}

export function isCsvFilename(name: string): boolean {
  return name.toLowerCase().endsWith(".csv");
}

export type OpcoesDeLeitura = { maxLinhas?: number };

export async function parseImportFile(
  bytes: ArrayBuffer,
  filename: string,
  opcoes: OpcoesDeLeitura = {},
): Promise<Leitura> {
  const maxLinhas = opcoes.maxLinhas ?? IMPORT_MAX_DATA_ROWS;
  if (bytes.byteLength > IMPORT_MAX_BYTES) {
    return { ok: false, error: `Arquivo maior que ${IMPORT_MAX_BYTES} bytes.` };
  }
  if (isXlsxFilename(filename)) return parseXlsx(bytes, maxLinhas);
  if (isCsvFilename(filename)) return parseCsvBytes(bytes, maxLinhas);
  return { ok: false, error: "Formato não suportado — envie .csv ou .xlsx." };
}

/** Cabeçalho + linhas, cada linha aparada ou completada até a largura do cabeçalho. */
function matrizParaPlanilha(matrix: string[][], maxLinhas: number): Leitura {
  if (matrix.length < 2) {
    return { ok: false, error: "Preciso de cabeçalho e ao menos uma linha de dados." };
  }
  const headers = matrix[0]!.map((h) => h.trim());
  const rows = matrix.slice(1);
  if (rows.length > maxLinhas) {
    return { ok: false, error: `Máximo de ${maxLinhas} linhas de dados.` };
  }
  const width = headers.length;
  const normalized = rows.map((r) => {
    const out = r.slice(0, width);
    while (out.length < width) out.push("");
    return out;
  });
  return { ok: true, sheet: { headers, rows: normalized } };
}

function parseCsvBytes(bytes: ArrayBuffer, maxLinhas: number): Leitura {
  const decoded = decodificarCsv(bytes);
  if ("erro" in decoded) return { ok: false, error: decoded.erro };
  return matrizParaPlanilha(parseCsv(decoded.texto), maxLinhas);
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificarXml(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (inteira, e: string) => {
    if (e[0] === "#") {
      const codigo = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(codigo) && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : inteira;
    }
    return ENTIDADES[e.toLowerCase()] ?? inteira;
  });
}

/** Elemento aberto e nunca fechado: o arquivo não é uma planilha legível. */
class XmlMalformado extends Error {}

interface Elemento {
  /** O que vem depois do nome na tag de abertura, sem o `/` de quem se fecha sozinho. */
  attrs: string;
  /** O conteúdo entre a abertura e o fechamento; `""` para quem se fecha sozinho. */
  corpo: string;
}

/**
 * Cada `<nome …>…</nome>` (ou `<nome …/>`) do XML, em ordem, numa varredura só.
 *
 * As expressões preguiçosas que moravam aqui (`<si>([\s\S]*?)<\/si>` e as
 * irmãs) recomeçavam do zero a cada abertura sem fechamento, e o tempo crescia
 * com o quadrado do tamanho do XML. Aqui cada abertura procura o seu fechamento
 * UMA vez com `indexOf`, e a busca seguinte começa depois dele: abertura sem
 * fechamento encerra a leitura com erro, em vez de ser reprocurada.
 */
function* elementos(xml: string, nome: string): Generator<Elemento> {
  const abre = `<${nome}`;
  const fecha = `</${nome}>`;
  let pos = 0;
  for (;;) {
    const inicio = xml.indexOf(abre, pos);
    if (inicio < 0) return;
    const depois = xml[inicio + abre.length];
    // `<c` não é `<col`, `<sheet` não é `<sheets`: o nome termina no espaço, no `>` ou no `/`.
    if (depois !== undefined && depois !== ">" && depois !== "/" && !/\s/.test(depois)) {
      pos = inicio + abre.length;
      continue;
    }
    const fimDaTag = xml.indexOf(">", inicio);
    if (fimDaTag < 0) throw new XmlMalformado();
    const dentro = xml.slice(inicio + abre.length, fimDaTag);
    if (dentro.endsWith("/")) {
      yield { attrs: dentro.slice(0, -1), corpo: "" };
      pos = fimDaTag + 1;
      continue;
    }
    const fechamento = xml.indexOf(fecha, fimDaTag + 1);
    if (fechamento < 0) throw new XmlMalformado();
    yield { attrs: dentro, corpo: xml.slice(fimDaTag + 1, fechamento) };
    pos = fechamento + fecha.length;
  }
}

/** O primeiro `<nome>` do XML, ou `null`. */
function primeiro(xml: string, nome: string): Elemento | null {
  for (const e of elementos(xml, nome)) return e;
  return null;
}

/** O texto de um `<si>` ou `<is>`: todos os `<t>`, inclusive os de texto rico (`<r><t>`). */
function textoDosRuns(xml: string): string {
  let out = "";
  for (const t of elementos(xml, "t")) out += decodificarXml(t.corpo);
  return out;
}

/**
 * "A" → 0, "Z" → 25, "AA" → 26. Além da coluna XFD (16.384) a referência não é de
 * planilha, e a leitura recusa o arquivo.
 */
function indiceDaColuna(ref: string): number {
  const letras = ref.replace(/\d+$/, "").toUpperCase();
  if (letras.length === 0 || letras.length > 3) throw new XmlMalformado();
  let n = 0;
  for (const ch of letras) n = n * 26 + (ch.charCodeAt(0) - 64);
  if (n > XLSX_MAX_COLUNAS) throw new XmlMalformado();
  return n - 1;
}

function valorDaCelula(attrs: string, corpo: string, compartilhados: string[]): string {
  const tipo = /\bt="([^"]+)"/.exec(attrs)?.[1];
  if (tipo === "inlineStr") return textoDosRuns(corpo);
  const v = primeiro(corpo, "v")?.corpo;
  if (v === undefined) return "";
  if (tipo === "s") return compartilhados[Number(v)] ?? "";
  if (tipo === "b") return v === "1" ? "TRUE" : "FALSE";
  if (tipo === "str" || tipo === "e" || tipo === "d") return decodificarXml(v);
  // Número: `String(Number(v))` desfaz o "1.1222333000181E+13" que alguns
  // geradores gravam para um CNPJ ou telefone digitado como número.
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : v;
}

/**
 * Descompacta só as partes pedidas, somando o tamanho DESCOMPACTADO de cada uma.
 * O `originalSize` do cabeçalho do zip é também o tamanho do buffer de saída que
 * o fflate reserva, então o que passa daqui não cresce depois.
 */
function descompactar(
  bytes: Uint8Array,
  quer: (nome: string) => boolean,
  jaUsados: number,
): { arquivos: Record<string, Uint8Array>; usados: number } | "grande_demais" {
  let usados = jaUsados;
  let grandeDemais = false;
  const arquivos = unzipSync(bytes, {
    filter: (f) => {
      if (grandeDemais || !quer(f.name)) return false;
      if (f.originalSize > XLSX_MAX_XML_BYTES || usados + f.originalSize > XLSX_MAX_XML_TOTAL_BYTES) {
        grandeDemais = true;
        return false;
      }
      usados += f.originalSize;
      return true;
    },
  });
  return grandeDemais ? "grande_demais" : { arquivos, usados };
}

function parseXlsx(bytes: ArrayBuffer, maxLinhas: number): Leitura {
  try {
    return lerXlsx(new Uint8Array(bytes), maxLinhas);
  } catch {
    return { ok: false, error: ILEGIVEL };
  }
}

function lerXlsx(zip: Uint8Array, maxLinhas: number): Leitura {
  // Primeira passada: só o índice das abas. A primeira aba na ordem das abas, que
  // não é necessariamente `sheet1.xml`, é a única que a leitura usa.
  const indice = descompactar(
    zip,
    (n) => n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels",
    0,
  );
  if (indice === "grande_demais") return { ok: false, error: GRANDE_DEMAIS };
  const texto = (arquivos: Record<string, Uint8Array>, nome: string) => {
    const a = arquivos[nome];
    return a ? strFromU8(a) : null;
  };
  const workbook = texto(indice.arquivos, "xl/workbook.xml");
  if (workbook === null) return { ok: false, error: ILEGIVEL };

  const rid = /\br:id="([^"]+)"/.exec(primeiro(workbook, "sheet")?.attrs ?? "")?.[1];
  const rels = texto(indice.arquivos, "xl/_rels/workbook.xml.rels") ?? "";
  let alvo: string | undefined;
  for (const r of elementos(rels, "Relationship")) {
    if (r.attrs.includes(`Id="${rid}"`)) alvo = /Target="([^"]+)"/.exec(r.attrs)?.[1];
  }
  const caminho = alvo ? `xl/${alvo.replace(/^\/?xl\//, "").replace(/^\//, "")}` : "xl/worksheets/sheet1.xml";

  // Segunda passada: a aba escolhida e os textos compartilhados, e nada mais.
  const partes = descompactar(zip, (n) => n === caminho || n === "xl/sharedStrings.xml", indice.usados);
  if (partes === "grande_demais") return { ok: false, error: GRANDE_DEMAIS };
  const aba = texto(partes.arquivos, caminho);
  if (aba === null) return { ok: false, error: "Planilha vazia." };

  const compartilhados: string[] = [];
  for (const si of elementos(texto(partes.arquivos, "xl/sharedStrings.xml") ?? "", "si")) {
    compartilhados.push(textoDosRuns(si.corpo));
  }

  const matriz: string[][] = [];
  let celulasMontadas = 0;
  for (const linha of elementos(aba, "row")) {
    const celulas: string[] = [];
    for (const c of elementos(linha.corpo, "c")) {
      const ref = /\br="([A-Z]+\d*)"/i.exec(c.attrs)?.[1];
      const i = ref ? indiceDaColuna(ref) : celulas.length;
      if (i >= celulas.length) {
        celulasMontadas += i + 1 - celulas.length;
        if (celulasMontadas > XLSX_MAX_CELULAS) return { ok: false, error: GRANDE_DEMAIS };
      }
      while (celulas.length < i) celulas.push("");
      celulas[i] = valorDaCelula(c.attrs, c.corpo, compartilhados);
    }
    if (celulas.some((v) => v.trim() !== "")) matriz.push(celulas);
    // O cabeçalho mais `maxLinhas`: passou disso, a resposta já é a recusa de
    // `matrizParaPlanilha`, e o resto da aba não precisa ser montado.
    if (matriz.length > maxLinhas + 1) break;
  }
  return matrizParaPlanilha(matriz, maxLinhas);
}
