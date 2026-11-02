/**
 * Bloco 3 do pós-virada: a IA da barra propõe, a pessoa confirma.
 *
 * O que estes testes prendem: o modelo não tem como fazer nada sozinho (as
 * ferramentas não têm `execute`), a proposta só nasce com id que a RLS de quem
 * pediu enxerga, o "Confirmar" chama a rota da tela e o "Desfazer" devolve tudo
 * como estava. E marcar na agenda nunca leva contato, que é o que faria o
 * lembrete sair para o cliente.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import {
  chamadaDaProposta,
  chamadaDeDesfazer,
  FERRAMENTAS_DE_PROPOSTA,
  montarProposta,
  PedidoRecusado,
  type CtxDaProposta,
  type Proposta,
} from "./pedido-de-acao";

const ORG = "00000000-0000-4000-8000-000000000001";
const EU = "00000000-0000-4000-8000-000000000002";
const NEGOCIO = "00000000-0000-4000-8000-0000000000a1";
const ETAPA_A = "00000000-0000-4000-8000-0000000000b1";
const ETAPA_B = "00000000-0000-4000-8000-0000000000b2";
const ETAPA_OUTRO_FUNIL = "00000000-0000-4000-8000-0000000000b9";
const FUNIL = "00000000-0000-4000-8000-0000000000c1";
const CONVERSA = "00000000-0000-4000-8000-0000000000d1";
const TIPO = "00000000-0000-4000-8000-0000000000e1";

type Linha = Record<string, unknown>;

/**
 * Banco de mentira com o filtro que importa: `eq`/`in` filtram de verdade, então
 * id de outra empresa (ou que a RLS esconde) simplesmente não volta.
 */
function bancoFalso(tabelas: Record<string, Linha[]>): SupabaseClient {
  return {
    from(tabela: string) {
      let linhas = [...(tabelas[tabela] ?? [])];
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => ((linhas = linhas.filter((l) => l[col] === v)), q),
        in: (col: string, vs: unknown[]) => ((linhas = linhas.filter((l) => vs.includes(l[col]))), q),
        order: (col: string, o?: { ascending?: boolean }) => (
          (linhas = linhas.sort((a, b) => (Number(a[col]) - Number(b[col])) * (o?.ascending === false ? -1 : 1))), q
        ),
        limit: (n: number) => ((linhas = linhas.slice(0, n)), q),
        maybeSingle: async () => ({ data: linhas[0] ?? null, error: null }),
        then: (ok: (r: { data: Linha[]; error: null }) => unknown) => Promise.resolve(ok({ data: linhas, error: null })),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const banco = bancoFalso({
  crm_leads: [
    { id: NEGOCIO, organization_id: ORG, title: "Pedido do João", pipeline_id: FUNIL, stage_id: ETAPA_A, position_in_stage: 2000, updated_at: "2026-11-02T10:00:00.000Z" },
    { id: "x", organization_id: ORG, title: "Outro", pipeline_id: FUNIL, stage_id: ETAPA_B, position_in_stage: 5000, updated_at: "2026-11-01T10:00:00.000Z" },
  ],
  crm_stages: [
    { id: ETAPA_A, organization_id: ORG, name: "Contato feito", pipeline_id: FUNIL },
    { id: ETAPA_B, organization_id: ORG, name: "Proposta enviada", pipeline_id: FUNIL },
    { id: ETAPA_OUTRO_FUNIL, organization_id: ORG, name: "Pós-venda", pipeline_id: "outro-funil" },
  ],
  calendar_event_types: [{ id: TIPO, organization_id: ORG, name: "Reunião", duration_minutes: 30, is_active: true }],
  conversations: [{ id: CONVERSA, organization_id: ORG, tags: ["novo"], contacts: { display_name: "Maria" } }],
});

const ctx: CtxDaProposta = { orgId: ORG, userId: EU, fuso: "America/Sao_Paulo", idioma: "pt-BR", t: (s) => s };

describe("as ferramentas só propõem", () => {
  it("são as quatro da decisão P2, e nenhuma tem execute", () => {
    expect(Object.keys(FERRAMENTAS_DE_PROPOSTA).sort()).toEqual([
      "propor_criar_tarefa",
      "propor_etiquetar_conversa",
      "propor_marcar_na_agenda",
      "propor_mover_negocio",
    ]);
    for (const ferramenta of Object.values(FERRAMENTAS_DE_PROPOSTA)) {
      expect((ferramenta as { execute?: unknown }).execute).toBeUndefined();
    }
  });
});

describe("mover negócio", () => {
  it("monta a prévia, vai para o fim da etapa e desfaz para a posição de antes", async () => {
    const p = await montarProposta(banco, "propor_mover_negocio", { negocio_id: NEGOCIO, etapa_id: ETAPA_B }, ctx);
    expect(p.resumo).toBe('Mover o negócio "Pedido do João" de Contato feito para Proposta enviada.');
    const chamada = chamadaDaProposta(p);
    expect(chamada).toEqual({
      metodo: "POST",
      caminho: `/api/v1/leads/${NEGOCIO}/move`,
      corpo: { stage_id: ETAPA_B, position_in_stage: 6000, expected_updated_at: "2026-11-02T10:00:00.000Z" },
    });
    const volta = chamadaDeDesfazer(p, { id: NEGOCIO, updated_at: "2026-11-02T10:05:00.000Z" }, "motivo");
    expect(volta?.corpo).toEqual({ stage_id: ETAPA_A, position_in_stage: 2000, expected_updated_at: "2026-11-02T10:05:00.000Z" });
  });

  it("recusa etapa de outro funil, a mesma etapa e negócio que não aparece", async () => {
    await expect(montarProposta(banco, "propor_mover_negocio", { negocio_id: NEGOCIO, etapa_id: ETAPA_OUTRO_FUNIL }, ctx)).rejects.toThrow(
      "Essa etapa não é do funil deste negócio.",
    );
    await expect(montarProposta(banco, "propor_mover_negocio", { negocio_id: NEGOCIO, etapa_id: ETAPA_A }, ctx)).rejects.toThrow(
      "O negócio já está nessa etapa.",
    );
    const deOutraEmpresa = { ...ctx, orgId: "00000000-0000-4000-8000-00000000ffff" };
    await expect(montarProposta(banco, "propor_mover_negocio", { negocio_id: NEGOCIO, etapa_id: ETAPA_B }, deOutraEmpresa)).rejects.toBeInstanceOf(
      PedidoRecusado,
    );
  });
});

describe("criar tarefa", () => {
  it("é para quem pediu, com prazo e negócio, e o desfazer apaga a tarefa criada", async () => {
    const p = await montarProposta(
      banco,
      "propor_criar_tarefa",
      { titulo: "Ligar para o João", prazo: "2026-11-03T10:00:00-03:00", negocio_id: NEGOCIO },
      ctx,
    );
    expect(p.resumo).toMatch(/^Criar a tarefa "Ligar para o João" para você\. Prazo: .+\. Ligada ao negócio "Pedido do João"\.$/);
    expect(chamadaDaProposta(p)).toEqual({
      metodo: "POST",
      caminho: "/api/v1/tasks",
      corpo: { title: "Ligar para o João", due_date: "2026-11-03T10:00:00-03:00", lead_id: NEGOCIO, assigned_to: EU },
    });
    expect(chamadaDeDesfazer(p, { task: { id: "t1" } }, "m")).toEqual({ metodo: "DELETE", caminho: "/api/v1/tasks/t1", corpo: {} });
    expect(chamadaDeDesfazer(p, {}, "m")).toBeNull();
  });

  it("recusa prazo que não é data", async () => {
    await expect(montarProposta(banco, "propor_criar_tarefa", { titulo: "x", prazo: "amanhã" }, ctx)).rejects.toThrow(/data do prazo/);
  });
});

describe("marcar na agenda", () => {
  it("é compromisso da equipe: sem contato e sem convidado, e o desfazer cancela com motivo", async () => {
    const p = await montarProposta(banco, "propor_marcar_na_agenda", { titulo: "Revisar propostas", inicio: "2026-11-03T14:00:00-03:00" }, ctx);
    expect(p.resumo).toContain("Nenhum cliente é avisado.");
    expect(p.resumo).toContain("30 min (Reunião)");
    const { corpo } = chamadaDaProposta(p);
    expect(corpo).toEqual({ event_type_id: TIPO, starts_at: "2026-11-03T14:00:00-03:00", owner_user_id: EU, title: "Revisar propostas" });
    expect(corpo).not.toHaveProperty("contact_id");
    expect(corpo).not.toHaveProperty("conversation_id");
    expect(corpo).not.toHaveProperty("guest_email");
    expect(chamadaDeDesfazer(p, { id: "ag1" }, "Desfeito")).toEqual({
      metodo: "DELETE",
      caminho: "/api/v1/agenda/agendamentos",
      corpo: { id: "ag1", reason: "Desfeito" },
    });
  });

  it("sem tipo de agendamento, diz onde criar", async () => {
    const vazio = bancoFalso({});
    await expect(montarProposta(vazio, "propor_marcar_na_agenda", { titulo: "x", inicio: "2026-11-03T14:00:00-03:00" }, ctx)).rejects.toThrow(
      /Agenda › Tipos/,
    );
  });
});

describe("etiquetar conversa", () => {
  it("acrescenta a etiqueta e o desfazer devolve a lista de antes", async () => {
    const p = await montarProposta(banco, "propor_etiquetar_conversa", { conversa_id: CONVERSA, etiqueta: "VIP" }, ctx);
    expect(p.resumo).toBe('Pôr a etiqueta "vip" na conversa com Maria.');
    expect(chamadaDaProposta(p)).toEqual({ metodo: "PATCH", caminho: `/api/v1/conversations/${CONVERSA}`, corpo: { tags: ["novo", "vip"] } });
    expect(chamadaDeDesfazer(p, {}, "m")?.corpo).toEqual({ tags: ["novo"] });
  });

  it("não propõe etiqueta que a conversa já tem", async () => {
    await expect(montarProposta(banco, "propor_etiquetar_conversa", { conversa_id: CONVERSA, etiqueta: "novo" }, ctx)).rejects.toThrow(
      "A conversa já tem essa etiqueta.",
    );
  });
});

it("pedido fora das quatro ações não vira proposta", async () => {
  await expect(montarProposta(banco, "send_message", { body: "oi" }, ctx)).rejects.toThrow("Ainda não sei fazer esse pedido.");
  const qualquer: Proposta["tipo"][] = ["mover_negocio", "criar_tarefa", "marcar_na_agenda", "etiquetar_conversa"];
  expect(qualquer).toHaveLength(4);
});
