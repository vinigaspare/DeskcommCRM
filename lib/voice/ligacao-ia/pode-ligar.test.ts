import { describe, expect, it } from "vitest";

import {
  carregarContextoParaLigar,
  decidirSePodeLigar,
  enderecoDoTronco,
  MENSAGEM_DE_NAO_LIGAR,
  MOTIVOS_DE_NAO_LIGAR,
  type FatosParaLigar,
} from "./pode-ligar";

const PODE: FatosParaLigar = {
  empresaOperante: true,
  agenteDeVozId: "agente-voz",
  troncoEndpoint: "org-1-trunk-endpoint",
  negocio: { id: "negocio-1" },
  contato: {
    id: "contato-1",
    phone_number: "+5511999990000",
    is_blocked: false,
    is_personal: false,
    is_anonymized: false,
    kind: "person",
    consent: {},
    name: "Ana Souza",
    display_name: null,
  },
  ligacoesDaIaHoje: 0,
  maxPorDia: 1,
};

const com = (parcial: Partial<FatosParaLigar>, contato: Partial<NonNullable<FatosParaLigar["contato"]>> = {}): FatosParaLigar => ({
  ...PODE,
  ...parcial,
  contato: parcial.contato === null ? null : { ...PODE.contato!, ...contato },
});

describe("a IA pode ligar?", () => {
  it("lead da empresa, com telefone, sem recusa e dentro do limite: pode", () => {
    expect(decidirSePodeLigar(PODE)).toEqual({ ok: true });
  });

  it.each([
    ["empresa_suspensa", com({ empresaOperante: false })],
    ["sem_agente_de_voz", com({ agenteDeVozId: null })],
    ["sem_tronco", com({ troncoEndpoint: null })],
    ["sem_negocio", com({ negocio: null })],
    ["sem_contato", com({ contato: null })],
    ["sem_contato", com({}, { is_anonymized: true })],
    ["sem_contato", com({}, { kind: "whatsapp_group" })],
    ["contato_marcado_pessoal", com({}, { is_personal: true })],
    ["contato_bloqueado", com({}, { is_blocked: true })],
    ["recusou_ligacao", com({}, { consent: { ligacao: { declined_at: "2026-11-01T10:00:00Z" } } })],
    ["contato_sem_telefone", com({}, { phone_number: null })],
    ["contato_sem_telefone", com({}, { phone_number: "123" })],
    ["numero_excluido", com({ numeroExcluido: true })],
    ["pausa_por_resultado", com({ pausaPorResultado: true })],
    ["limite_do_dia", com({ ligacoesDaIaHoje: 1 })],
  ])("recusa com %s", (motivo, fatos) => {
    expect(decidirSePodeLigar(fatos)).toEqual({ ok: false, motivo });
  });

  it("recusa de marketing não é recusa de ligação", () => {
    expect(decidirSePodeLigar(com({}, { consent: { marketing: { declined_at: "2026-11-01T10:00:00Z" } } }))).toEqual({
      ok: true,
    });
  });

  it("todo motivo tem frase para a tela", () => {
    for (const m of MOTIVOS_DE_NAO_LIGAR) expect(MENSAGEM_DE_NAO_LIGAR[m].length).toBeGreaterThan(10);
  });

  it("o endereço do tronco ganha o PJSIP/ que o ARI espera", () => {
    expect(enderecoDoTronco("org-1-trunk-endpoint")).toBe("PJSIP/org-1-trunk-endpoint");
    expect(enderecoDoTronco("PJSIP/meu-tronco")).toBe("PJSIP/meu-tronco");
  });
});

describe("o tronco que a IA disca", () => {
  const ORG = "fe000000-0000-4000-8000-000000000001";

  /** Cliente de serviço em memória: só a linha do tronco responde. */
  function admin(tronco: { endpoint_name: string; is_active: boolean } | null) {
    const de = (tabela: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "limit"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: tabela === "voip_trunk_settings" ? tronco : null, error: null });
      return b;
    };
    return { from: de } as never;
  }

  it("é o derivado da organização, não o nome gravado na linha", async () => {
    const ctx = await carregarContextoParaLigar(
      admin({ endpoint_name: "org-outra-empresa-trunk-endpoint", is_active: true }),
      ORG,
      "negocio-1",
      new Date(),
    );
    expect(ctx.fatos.troncoEndpoint).toBe(`org-${ORG}-trunk-endpoint`);
    expect(ctx.troncoDiscagem).toBe(`PJSIP/org-${ORG}-trunk-endpoint`);
  });

  it("CONTROLE: tronco desligado ou ausente fica sem tronco", async () => {
    for (const tronco of [{ endpoint_name: `org-${ORG}-trunk-endpoint`, is_active: false }, null]) {
      const ctx = await carregarContextoParaLigar(admin(tronco), ORG, "negocio-1", new Date());
      expect(ctx.fatos.troncoEndpoint).toBeNull();
      expect(ctx.troncoDiscagem).toBeNull();
    }
  });
});
