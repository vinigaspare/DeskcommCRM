/**
 * O QUADRO DO FUNIL POR ETAPA — a rota (migration 9976).
 *
 * A rota lia todo negócio do funil numa consulta só e o PostgREST cortava em
 * 1.000 linhas: num funil de 17.669 negócios colunas inteiras vinham vazias e a
 * contagem, a soma e os filtros (aplicados em memória) erravam. Agora quem
 * filtra, conta, soma e pagina é o banco (`fn_quadro_do_funil`), e a rota:
 *
 *  1. traduz o pedido (filtros da barra, recorte de encerrados, contatos
 *     pessoais, `?lead=`, "Carregar mais") para os argumentos da função;
 *  2. lê as linhas SÓ dos ids que a função devolveu e as enriquece como antes;
 *  3. monta as colunas (total, soma, quantos vieram) e o negócio do link.
 *
 * A REGRA de cada filtro, do recorte (#2995) e do contato pessoal é medida no
 * banco de verdade, contra `applyFilters`, em
 * `tests/invariants/quadro-do-funil-por-etapa.test.ts`. Aqui o dublê responde a
 * função como o banco responderia, e o que se mede é a rota.
 */
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: vi.fn(async () => ({
    id: "11111111-1111-4111-8111-111111111111",
    idioma: "pt-BR",
  })),
}));

import { ORG_ID, PIPE, funilRow, makeDb, negocio } from "@/tests/helpers/stages-db-double";
import { filtersFromParams } from "@/lib/kanban/filters";
import {
  CARDS_POR_ETAPA,
  TETO_DO_CALENDARIO,
  assinaturaDoQuadro,
  filtrosDoQuadro,
  type RespostaDoBancoDoQuadro,
} from "@/lib/kanban/quadro-por-etapa";
import type { BoardData } from "@/lib/kanban/types";

const STAGE = "e2";
const DIA = 24 * 60 * 60 * 1000;
const uuid = (n: number) => `66666666-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CONTATO_PESSOAL = "77777777-0000-4000-8000-000000000001";
const ETAPA_UUID = "88888888-0000-4000-8000-000000000001";

/** Os negócios do funil, como as linhas de `crm_leads`. */
const NEGOCIOS = [1, 2, 3, 4].map((n) =>
  negocio(uuid(n), STAGE, { status: "open", position_in_stage: n * 1000, title: `N${n}` }),
);

/** A resposta da função: etapa com 120 negócios, 3 na página, um deles com o vizinho. */
function respostaDoBanco(over: Partial<RespostaDoBancoDoQuadro> = {}): RespostaDoBancoDoQuadro {
  return {
    etapas: [
      {
        stage_id: STAGE,
        total: 120,
        moedas: [{ moeda: "BRL", soma_cents: 990_000, com_valor: 80, ponderado_cents: null }],
        primeira_posicao: 1000,
        ultima_posicao: 120_000,
      },
    ],
    cards: [
      { id: uuid(1), stage_id: STAGE, posicao_seguinte: 2000 },
      { id: uuid(2), stage_id: STAGE, posicao_seguinte: 2500 },
      { id: uuid(3), stage_id: STAGE, posicao_seguinte: 3000 },
    ],
    pedido: null,
    resumo: { abertos: 120, sem_valor: 40, parados: 7, abertos_por_etapa: { [STAGE]: 120 } },
    opcoes: { etiquetas: ["vip", "lote"], motivos: ["price"] },
    ...over,
  };
}

function dbDoQuadro(opts: {
  settings?: Record<string, unknown>;
  resposta?: RespostaDoBancoDoQuadro;
  erro?: string;
  contatos?: Array<Record<string, unknown>>;
  negocios?: ReturnType<typeof negocio>[];
}) {
  return makeDb({
    pipelines: [funilRow({ id: PIPE, name: "Pedidos", settings: opts.settings ?? {} })],
    leads: opts.negocios ?? NEGOCIOS,
    contacts: opts.contatos ?? [],
    rpc: (nome) =>
      nome === "fn_quadro_do_funil"
        ? opts.erro
          ? { data: null, error: { message: opts.erro } }
          : { data: opts.resposta ?? respostaDoBanco(), error: null }
        : undefined,
  });
}

async function pedir(qs = ""): Promise<{ status: number; data?: BoardData }> {
  const { GET } = await import("./route");
  const res = await GET(new NextRequest(`http://localhost/api/v1/pipelines/${PIPE}/board${qs}`), {
    params: Promise.resolve({ id: PIPE }),
  });
  const body = (await res.json()) as { data?: BoardData };
  return { status: res.status, data: body.data };
}

function argsDoQuadro(db: ReturnType<typeof makeDb>): Record<string, unknown> {
  const chamada = db.rpcs.find((r) => r.nome === "fn_quadro_do_funil");
  expect(chamada, "a rota não chamou fn_quadro_do_funil").toBeDefined();
  return chamada!.args as Record<string, unknown>;
}

describe("GET /board — o quadro por etapa", () => {
  it("⭐ a coluna traz a página e o total da etapa INTEIRA, não o que veio", async () => {
    dbDoQuadro({});

    const { status, data } = await pedir();

    expect(status).toBe(200);
    expect(data?.leads.map((l) => l.id)).toEqual([uuid(1), uuid(2), uuid(3)]);
    expect(data?.colunas?.[STAGE]).toMatchObject({ total: 120, carregados: 3 });
    expect(data?.colunas?.[STAGE]?.moedas).toEqual([
      { moeda: "BRL", soma_cents: 990_000, com_valor: 80, ponderado_cents: null },
    ]);
    // O vizinho do arrasto vem no card.
    expect(data?.leads.find((l) => l.id === uuid(2))?.posicao_seguinte).toBe(2500);
    // O resumo e as opções são do funil inteiro.
    expect(data?.resumo).toMatchObject({ abertos: 120, parados: 7 });
    expect(data?.opcoes).toEqual({ etiquetas: ["lote", "vip"], motivos: ["price"] });
  });

  it("⭐ não lê o funil inteiro: as linhas vêm só pelos ids que o banco devolveu", async () => {
    const db = dbDoQuadro({});

    // `uuid(4)` existe no funil e não está na página: não pode chegar.
    const { data } = await pedir();
    expect(data?.leads.some((l) => l.id === uuid(4))).toBe(false);
    expect(argsDoQuadro(db)).toMatchObject({ p_pipeline_id: PIPE, p_limite: CARDS_POR_ETAPA });
  });

  it("os filtros da barra vão ao banco pela mesma tradução da tela", async () => {
    const db = dbDoQuadro({});
    const qs =
      "?status=open&tag=vip&tag=lote&modo=ou&q=%20Foo%20&owner=unassigned&overdue=1&parados=1&hoje=2026-11-20";

    const { data } = await pedir(qs);

    const filtros = filtersFromParams(new URLSearchParams(qs));
    expect(argsDoQuadro(db).p_filtros).toEqual(
      filtrosDoQuadro(filtros, { settings: {}, hoje: "2026-11-20" }),
    );
    expect(argsDoQuadro(db).p_filtros).toMatchObject({
      status: "open",
      etiquetas: ["vip", "lote"],
      modo: "ou",
      busca: "foo",
      sem_dono: true,
      atrasados_antes: "2026-11-20",
      parados: true,
    });
    // A resposta diz a que pergunta responde: é assim que o cache sabe se serve.
    expect(data?.assinatura).toBe(assinaturaDoQuadro(filtros, "quadro"));
  });

  it("a categoria da perda vai ao banco como a lista de motivos do funil", async () => {
    const db = dbDoQuadro({
      settings: { lost_reasons: [{ label: "Concorrente", categoria: "Nós" }, "Sumiu"] },
    });

    await pedir("?categoria=N%C3%B3s");

    const motivos = (argsDoQuadro(db).p_filtros as { motivos_da_categoria?: string[] })
      .motivos_da_categoria;
    expect(motivos).toContain("Concorrente");
    expect(motivos).toContain("price");
    expect(motivos).not.toContain("Sumiu");
  });

  it("⭐ o recorte de encerrados (#2995) vai ao banco como a data de corte, e só com a opção", async () => {
    let db = dbDoQuadro({ settings: { ocultar_encerrados_dias: 30 } });
    await pedir();
    const corte = Date.parse(String(argsDoQuadro(db).p_encerrados_desde));
    expect(Math.abs(corte - (Date.now() - 30 * DIA))).toBeLessThan(60_000);

    db = dbDoQuadro({ settings: {} });
    await pedir();
    expect(argsDoQuadro(db).p_encerrados_desde).toBeNull();

    db = dbDoQuadro({ settings: { ocultar_encerrados_dias: 0 } });
    await pedir();
    expect(argsDoQuadro(db).p_encerrados_desde).toBeNull();
  });

  it("⭐ contato pessoal vai ao banco ANTES de contar, e não passa nem se escapar", async () => {
    const negocios = [
      ...NEGOCIOS,
      negocio(uuid(9), STAGE, { contact_id: CONTATO_PESSOAL, position_in_stage: 9000 }),
    ];
    const db = dbDoQuadro({
      negocios,
      contatos: [{ id: CONTATO_PESSOAL, organization_id: ORG_ID, is_personal: true }],
      // Um banco que deixasse o pessoal escapar: a rota não o mostra.
      resposta: respostaDoBanco({
        cards: [
          { id: uuid(1), stage_id: STAGE, posicao_seguinte: null },
          { id: uuid(9), stage_id: STAGE, posicao_seguinte: null },
        ],
      }),
    });

    const { data } = await pedir();

    expect(argsDoQuadro(db).p_contatos_ocultos).toEqual([CONTATO_PESSOAL]);
    expect(data?.leads.map((l) => l.id)).toEqual([uuid(1)]);
  });

  it("⭐ o `?lead=` fora da página entra no quadro; fora do filtro, vai ao lado (o dossiê abre)", async () => {
    let db = dbDoQuadro({
      resposta: respostaDoBanco({
        pedido: { id: uuid(4), stage_id: STAGE, no_filtro: true, posicao_seguinte: null },
      }),
    });
    let r = await pedir(`?lead=${uuid(4)}`);
    expect(argsDoQuadro(db).p_lead).toBe(uuid(4));
    expect(r.data?.leads.map((l) => l.id)).toContain(uuid(4));
    expect(r.data?.lead_pedido).toBeNull();

    db = dbDoQuadro({
      resposta: respostaDoBanco({
        pedido: { id: uuid(4), stage_id: STAGE, no_filtro: false, posicao_seguinte: null },
      }),
    });
    r = await pedir(`?status=won&lead=${uuid(4)}`);
    expect(r.data?.leads.map((l) => l.id)).not.toContain(uuid(4));
    expect(r.data?.lead_pedido?.id).toBe(uuid(4));
  });

  it("`?lead=` que não é uuid é ignorado (o quadro abre, sem cast quebrado no banco)", async () => {
    const db = dbDoQuadro({});
    const { status } = await pedir("?lead=ganho-40");
    expect(status).toBe(200);
    expect(argsDoQuadro(db).p_lead).toBeNull();
  });

  it("⭐ Carregar mais: só a etapa pedida, a partir do que já veio, sem resumo nem link", async () => {
    const db = dbDoQuadro({
      resposta: respostaDoBanco({
        cards: [{ id: uuid(4), stage_id: STAGE, posicao_seguinte: null }],
        resumo: null,
        opcoes: null,
      }),
    });

    const { status, data } = await pedir(`?etapa=${ETAPA_UUID}&offset=50&lead=${uuid(1)}`);

    expect(status).toBe(200);
    expect(argsDoQuadro(db)).toMatchObject({ p_etapa: ETAPA_UUID, p_offset: 50, p_lead: null });
    expect(data?.colunas?.[STAGE]).toMatchObject({ total: 120, carregados: 51 });
    expect(data?.leads.map((l) => l.id)).toEqual([uuid(4)]);
  });

  it("etapa que não é uuid é pergunta errada: 422", async () => {
    dbDoQuadro({});
    expect((await pedir("?etapa=lixo&offset=50")).status).toBe(422);
  });

  it("o refetch mantém o que cada coluna carregou (`mais=`), e o Calendário pede um teto único", async () => {
    let db = dbDoQuadro({});
    await pedir(`?mais=${ETAPA_UUID}:150&mais=lixo:9`);
    expect(argsDoQuadro(db).p_limites).toEqual({ [ETAPA_UUID]: 150 });
    expect(argsDoQuadro(db).p_limite_total).toBeNull();

    db = dbDoQuadro({});
    const { data } = await pedir("?visao=calendario");
    expect(argsDoQuadro(db).p_limite_total).toBe(TETO_DO_CALENDARIO);
    expect(data?.assinatura).toBe(assinaturaDoQuadro({ status: "all" }, "calendario"));
  });

  it("erro da função derruba o quadro com 500 (um quadro vazio mentiria)", async () => {
    dbDoQuadro({ erro: "function public.fn_quadro_do_funil does not exist" });
    expect((await pedir()).status).toBe(500);
  });

  it("banco sem resposta (função devolve nulo) é quadro vazio, não exceção", async () => {
    makeDb({ pipelines: [funilRow({ id: PIPE, name: "Pedidos", settings: {} })], leads: NEGOCIOS });
    const { status, data } = await pedir();
    expect(status).toBe(200);
    expect(data?.leads).toEqual([]);
    expect(data?.colunas).toEqual({});
  });
});
