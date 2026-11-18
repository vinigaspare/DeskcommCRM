import { describe, expect, it } from "vitest";

import { DICIONARIO } from "@/lib/i18n/dicionario";

import { conexoesDoCabecalho, ROTULOS_DAS_PILULAS } from "./pilulas-de-conexao";

const qr = (status: string, metadata: unknown = null) => ({ provider: "waha", status, metadata });

describe("pílulas de conexão do cabeçalho de Conversas", () => {
  it("sem canal, ou sem lista, não desenha pílula", () => {
    expect(conexoesDoCabecalho(undefined)).toEqual([]);
    expect(conexoesDoCabecalho([])).toEqual([]);
  });

  it("uma pílula por marca, WhatsApp antes do Instagram", () => {
    expect(
      conexoesDoCabecalho([
        { provider: "instagram", status: "WORKING" },
        qr("WORKING"),
        { provider: "meta_cloud", status: "WORKING" },
      ]),
    ).toEqual([
      { rotulo: "WhatsApp conectado", estado: "ok" },
      { rotulo: "Instagram conectado", estado: "ok" },
    ]);
  });

  it("um número caído vence os que estão no ar", () => {
    expect(conexoesDoCabecalho([qr("WORKING"), qr("FAILED")])).toEqual([
      { rotulo: "WhatsApp fora do ar", estado: "fora" },
    ]);
  });

  it("esperando o QR é atenção, não queda", () => {
    expect(conexoesDoCabecalho([qr("WORKING"), qr("SCAN_QR_CODE")])).toEqual([
      { rotulo: "WhatsApp conectando", estado: "atencao" },
    ]);
  });

  it("número pausado não derruba a pílula; todos pausados, ela diz pausado", () => {
    expect(conexoesDoCabecalho([qr("WORKING"), qr("STOPPED", { disabled: true })])).toEqual([
      { rotulo: "WhatsApp conectado", estado: "ok" },
    ]);
    expect(conexoesDoCabecalho([qr("STOPPED", { disabled: true })])).toEqual([
      { rotulo: "WhatsApp pausado", estado: "atencao" },
    ]);
  });

  it("canal que não é WhatsApp nem Instagram não vira pílula", () => {
    expect(conexoesDoCabecalho([{ provider: "email", status: "WORKING" }])).toEqual([]);
  });

  it("todo texto de pílula tem espanhol", () => {
    for (const texto of ROTULOS_DAS_PILULAS) {
      // Pela entrada, e não pelo texto: "WhatsApp conectado" é igual nos dois idiomas.
      expect(DICIONARIO[texto]?.es, texto).toBeTruthy();
    }
  });
});
