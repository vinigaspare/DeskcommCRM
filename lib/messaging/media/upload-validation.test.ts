/**
 * As três réguas de posse de caminho do Storage recusam o mesmo conjunto de
 * escapes. O SDK põe o caminho na URL sem codificar, então `%2e%2e` passa pela
 * conferência de segmento e vira `..` quando a URL é montada.
 */
import { describe, expect, it } from "vitest";

import {
  isLeadAttachmentPathOwnedBy,
  isMediaPathInOrganization,
  isMediaPathOwnedBy,
} from "./upload-validation";

const ORG = "fb000000-0000-4000-8000-000000000011";
const OUTRA = "fb000000-0000-4000-8000-000000000012";
const CONVERSA = "fb000000-0000-4000-8000-000000000021";
const LEAD = "fb000000-0000-4000-8000-000000000031";

const ESCAPES = [
  `%2e%2e/%2e%2e/${OUTRA}/c/x.jpg`,
  `%2E%2E/%2E%2E/${OUTRA}/c/x.jpg`,
  `.%2e/.%2e/${OUTRA}/c/x.jpg`,
  `%2e%2e%2f%2e%2e%2f${OUTRA}%2fc%2fx.jpg`,
  "x.jpg?download=1",
  "x.jpg#frag",
  "x\u0000.jpg",
  "x\n.jpg",
  "x.jpg ",
];

describe("isMediaPathOwnedBy: a mesma régua de escape de isMediaPathInOrganization", () => {
  it.each(ESCAPES)("recusa %j depois da pasta da conversa", (resto) => {
    const caminho = `${ORG}/${CONVERSA}/${resto}`;
    expect(isMediaPathOwnedBy(caminho, ORG, CONVERSA)).toBe(false);
    expect(isMediaPathInOrganization(caminho, ORG)).toBe(false);
  });

  it("controle: nome comum, subpasta e ponto no meio do nome seguem aceitos", () => {
    expect(isMediaPathOwnedBy(`${ORG}/${CONVERSA}/out-1.jpg`, ORG, CONVERSA)).toBe(true);
    expect(isMediaPathOwnedBy(`${ORG}/${CONVERSA}/2026/foto..final.jpg`, ORG, CONVERSA)).toBe(true);
  });
});

describe("isLeadAttachmentPathOwnedBy herda a régua", () => {
  it.each(ESCAPES)("recusa %j depois da pasta do negócio", (resto) => {
    expect(isLeadAttachmentPathOwnedBy(`${ORG}/leads/${LEAD}/doc/${resto}`, ORG, LEAD)).toBe(false);
  });

  it("controle: o caminho que a rota grava segue aceito", () => {
    expect(isLeadAttachmentPathOwnedBy(`${ORG}/leads/${LEAD}/doc/${CONVERSA}.pdf`, ORG, LEAD)).toBe(true);
  });
});
