/**
 * Cópia do modelo da agência (Nautilus 6.10).
 *
 * Modos de falha vigiados: id da origem sobrando na empresa nova (funil,
 * etapa, agente, grupo); credencial, número ou base de conhecimento da origem
 * viajando no agente; agente ou automação nascendo ligados; responsável e
 * calendário da origem no tipo de agenda; mídia de outro armazenamento na
 * resposta; macro que transfere para uma pessoa da origem; destino e segredo
 * de webhook da origem viajando na automação.
 */
import { describe, expect, it } from "vitest";

import {
  idsSemPar,
  prepararAgente,
  prepararAutomacao,
  prepararConfiguracao,
  prepararEtapa,
  prepararFunil,
  prepararMacros,
  prepararResposta,
  prepararTipoDeAgenda,
  prepararVersaoDoAgente,
  temAcaoDeWebhook,
  trocarIds,
} from "./copiar-modelo";

const ORIGEM_FUNIL = "11111111-1111-4111-8111-111111111111";
const NOVO_FUNIL = "21111111-1111-4111-8111-111111111111";
const ORIGEM_ETAPA = "11111111-1111-4111-8111-222222222222";
const NOVA_ETAPA = "21111111-1111-4111-8111-222222222222";
const ORIGEM_AGENTE = "11111111-1111-4111-8111-333333333333";
const NOVO_AGENTE = "21111111-1111-4111-8111-333333333333";
const ORIGEM_GRUPO = "11111111-1111-4111-8111-444444444444";
const NOVO_GRUPO = "21111111-1111-4111-8111-444444444444";
const PESSOA_DA_ORIGEM = "99999999-9999-4999-8999-999999999999";
const DESTINO = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const AUTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const mapa = new Map([
  [ORIGEM_FUNIL, NOVO_FUNIL],
  [ORIGEM_ETAPA, NOVA_ETAPA],
  [ORIGEM_AGENTE, NOVO_AGENTE],
  [ORIGEM_GRUPO, NOVO_GRUPO],
]);
const novos = new Set(mapa.values());

describe("trocarIds e idsSemPar", () => {
  it("troca em qualquer profundidade e deixa o resto como está", () => {
    const valor = { a: [ORIGEM_FUNIL, { b: ORIGEM_ETAPA, c: "texto", d: 3 }], e: null };
    expect(trocarIds(valor, mapa)).toEqual({ a: [NOVO_FUNIL, { b: NOVA_ETAPA, c: "texto", d: 3 }], e: null });
  });

  it("acha o id da origem que ficou sem par", () => {
    const acoes = trocarIds([{ tipo: "mover", stage_id: ORIGEM_ETAPA }, { tipo: "atribuir", user_id: PESSOA_DA_ORIGEM }], mapa);
    expect(idsSemPar(acoes, mapa, novos)).toEqual([PESSOA_DA_ORIGEM]);
    expect(idsSemPar([{ stage_id: NOVA_ETAPA }], mapa, novos)).toEqual([]);
  });
});

describe("funil e etapa", () => {
  it("a etapa vai para o funil novo e o funil leva as configurações com ids trocados", () => {
    const funil = prepararFunil(
      { id: ORIGEM_FUNIL, name: "Vendas", slug: "vendas", position: 1, vocabulary: {}, settings: { etapa_de_entrada: ORIGEM_ETAPA } },
      NOVO_FUNIL,
      DESTINO,
      mapa,
    );
    expect(funil).toMatchObject({ id: NOVO_FUNIL, organization_id: DESTINO, settings: { etapa_de_entrada: NOVA_ETAPA } });
    const etapa = prepararEtapa({ id: ORIGEM_ETAPA, pipeline_id: ORIGEM_FUNIL, name: "Novo", slug: "novo", position: 1 }, NOVA_ETAPA, DESTINO, mapa);
    expect(etapa).toMatchObject({ id: NOVA_ETAPA, pipeline_id: NOVO_FUNIL, organization_id: DESTINO });
  });
});

describe("resposta rápida e tipo de agenda", () => {
  it("a resposta fica sem mídia, sem dono pessoal e no grupo novo", () => {
    const r = prepararResposta(
      { title: "Oi", body: "Olá!", midias: [{ path: "outra-org/a.jpg" }], grupo_id: ORIGEM_GRUPO, owner_user_id: null },
      DESTINO,
      AUTOR,
      mapa,
    );
    expect(r).toMatchObject({ organization_id: DESTINO, midias: [], owner_user_id: null, grupo_id: NOVO_GRUPO, created_by_user_id: AUTOR });
  });

  it("o tipo de agenda perde responsável, número de lembrete e calendário", () => {
    const t = prepararTipoDeAgenda(
      {
        id: "x",
        organization_id: "origem",
        name: "Consulta",
        slug: "consulta",
        duration_minutes: 45,
        default_owner_user_id: PESSOA_DA_ORIGEM,
        reminder_channel_session_id: "canal",
        destination_calendar_id: "cal",
        service_publication_mode: "public",
        service_revision: 7,
        created_at: "2026-01-01",
      },
      DESTINO,
    );
    expect(t).toEqual({
      organization_id: DESTINO,
      name: "Consulta",
      slug: "consulta",
      duration_minutes: 45,
      default_owner_user_id: null,
      reminder_channel_session_id: null,
      destination_calendar_id: null,
      service_publication_mode: "none",
    });
  });
});

describe("agente", () => {
  it("nasce desligado, sem versão publicada", () => {
    const a = prepararAgente(
      { id: ORIGEM_AGENTE, name: "Ana", model: "m", system_prompt: "p", kind: "mcp_agent", is_active: true, published_version_id: "v" },
      NOVO_AGENTE,
      DESTINO,
      AUTOR,
      mapa,
    );
    expect(a).toMatchObject({ id: NOVO_AGENTE, organization_id: DESTINO, is_active: false, created_by: AUTOR });
    expect(a).not.toHaveProperty("published_version_id");
  });

  it("a versão vira rascunho sem credencial, número, conhecimento nem acompanhamento", () => {
    const v = prepararVersaoDoAgente(
      {
        system_prompt: "p",
        provider: "anthropic",
        model: "m",
        credential_id: "cred-da-origem",
        channel_session_id: "numero-da-origem",
        knowledge_source_ids: ["fonte"],
        pipeline_ids: [ORIGEM_FUNIL, "55555555-5555-4555-8555-555555555555"],
        tool_ids: ["crm.mover_etapa", "66666666-6666-4666-8666-666666666666"],
        operator_tool_ids: [],
        trigger_config: { etapas: [ORIGEM_ETAPA] },
        followup: { enabled: true, flow_point: "x" },
        status: "published",
      },
      NOVO_AGENTE,
      DESTINO,
      AUTOR,
      mapa,
    );
    expect(v).toMatchObject({
      agent_id: NOVO_AGENTE,
      organization_id: DESTINO,
      version_number: 1,
      status: "draft",
      credential_id: null,
      channel_session_id: null,
      knowledge_source_ids: [],
      pipeline_ids: [NOVO_FUNIL],
      tool_ids: ["crm.mover_etapa"],
      trigger_config: { etapas: [NOVA_ETAPA] },
      followup: { enabled: false, flow_point: "x" },
    });
  });
});

describe("automação", () => {
  it("nasce pausada, com os ids trocados", () => {
    const a = prepararAutomacao(
      { name: "Boas-vindas", trigger_event: "lead.created", is_active: true, actions: [{ agent_id: ORIGEM_AGENTE }], conditions: [] },
      DESTINO,
      AUTOR,
      mapa,
    );
    expect(a).toMatchObject({ is_active: false, organization_id: DESTINO, actions: [{ agent_id: NOVO_AGENTE }], created_by_user_id: AUTOR });
  });
});

describe("automação com webhook", () => {
  const webhook = (extra: Record<string, unknown> = {}) => ({
    type: "call_webhook",
    config: { url: "https://origem.example.test/gancho", secret_enc: "cifrado-da-origem", secret: "aberto-da-origem", include_owner: true, ...extra },
  });

  it("a ação de webhook chega sem endereço nem segredo, no topo, dentro do ai_decide e nos caminhos do se", () => {
    const a = prepararAutomacao(
      {
        name: "Avisar o ERP",
        trigger_event: "lead.created",
        conditions: [],
        actions: [
          webhook(),
          {
            type: "ai_decide",
            config: { custo_de_token: true, instrucao: "x", opcoes: [{ id: "a", rotulo: "A", acao: webhook() }, { id: "b", rotulo: "B", acao: { type: "add_tag", config: { tags: ["t"] } } }] },
          },
          { type: "se", config: { combinar: "todas", condicoes: [], sim: [webhook()], nao: [{ type: "se", config: { combinar: "todas", condicoes: [], sim: [], nao: [webhook()] } }] } },
        ],
      },
      DESTINO,
      AUTOR,
      mapa,
    );
    const texto = JSON.stringify(a.actions);
    expect(texto).not.toContain("origem.example.test");
    expect(texto).not.toContain("cifrado-da-origem");
    expect(texto).not.toContain("aberto-da-origem");
    // A ação continua lá, com o que não é da origem, para a empresa nova configurar.
    expect((a.actions as Array<{ type: string; config: Record<string, unknown> }>)[0]).toEqual({ type: "call_webhook", config: { include_owner: true } });
    expect(temAcaoDeWebhook(a.actions)).toBe(true);
  });

  it("regra sem webhook segue igual e não pede revisão por isso", () => {
    const acoes = [{ type: "add_tag", config: { tags: ["vip"] } }];
    const a = prepararAutomacao({ name: "Etiqueta", trigger_event: "lead.created", actions: acoes, conditions: [] }, DESTINO, AUTOR, mapa);
    expect(a.actions).toEqual(acoes);
    expect(temAcaoDeWebhook(a.actions)).toBe(false);
  });
});

describe("etiquetas e macros", () => {
  it("macro perde o passo de transferir para a pessoa da origem; a que fica vazia sai", () => {
    const macros = prepararMacros(
      [
        { id: "m1", nome: "Fechar", passos: [{ tipo: "etapa", pipeline_id: ORIGEM_FUNIL, stage_id: ORIGEM_ETAPA }, { tipo: "transferir", user_id: PESSOA_DA_ORIGEM }] },
        { id: "m2", nome: "Passar", passos: [{ tipo: "transferir", user_id: PESSOA_DA_ORIGEM }] },
      ],
      mapa,
      () => "novo-id",
    );
    expect(macros).toEqual([{ id: "novo-id", nome: "Fechar", passos: [{ tipo: "etapa", pipeline_id: NOVO_FUNIL, stage_id: NOVA_ETAPA }] }]);
  });

  it("a configuração da empresa nova fica com o que ela já tinha, mais etiquetas e macros", () => {
    const c = prepararConfiguracao(
      { canonical_conversation_tags: ["vip"], macros: [], interface_nova: false, outra: 1 },
      { interface_nova: true },
      mapa,
    );
    expect(c).toEqual({ interface_nova: true, canonical_conversation_tags: ["vip"], macros: [] });
  });
});
