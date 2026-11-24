import { beforeAll, describe, expect, it } from "vitest";

import { diaDeHojeLocal } from "@/lib/ai/pacing-knobs";
import { applyFilters, type LeadFilters } from "@/lib/kanban/filters";
import {
  colunasDaResposta,
  corteDeParado,
  filtrosDoQuadro,
  opcoesDaResposta,
  resumoDaResposta,
  totaisDaColuna,
  type RespostaDoBancoDoQuadro,
} from "@/lib/kanban/quadro-por-etapa";
import { recortaEncerradosAntigos } from "@/lib/kanban/recorte-de-encerrados";
import { categoriaDoMotivo } from "@/lib/leads/motivos-de-perda-do-funil";
import { MOEDA_PADRAO, somaPorMoeda } from "@/lib/money";
import { resumoDoFunil } from "@/lib/nautilus/funil";
import type { Lead } from "@/lib/types/leads";

import { sql } from "./gov-helpers";

/**
 * Migration 9976 — `fn_quadro_do_funil`: o quadro do funil montado POR ETAPA no
 * banco, com os filtros da barra valendo sobre o funil inteiro.
 *
 * O que só o banco responde, e este arquivo mede:
 *
 *  1. ⭐ PARIDADE com a tela: para cada combinação de filtro, o conjunto de
 *     negócios que a função devolve é EXATAMENTE o que `applyFilters` (a régua
 *     que a tela usava em memória) devolve sobre os mesmos negócios, depois do
 *     contato pessoal e do recorte de encerrados. Se uma das duas réguas mudar
 *     sozinha, o caso daquela combinação fica vermelho;
 *  2. o total e a soma da coluna são da etapa INTEIRA, não da página;
 *  3. a página respeita ordem, `offset` e o limite por coluna;
 *  4. o `?lead=` volta mesmo fora da página, do filtro e do recorte;
 *  5. a posição do próximo card conta o card que o filtro escondeu;
 *  6. a RLS continua decidindo: o atendente conta o que ele vê;
 *  7. o custo: um funil de 17.669 negócios monta abaixo de um teto curto.
 *
 * Namespace 9976xxxx.
 */

const ORG = "99760000-0000-4000-8000-000000000001";
const GERENTE = "99761111-0000-4000-8000-000000000001";
const AGENTE = "99761111-0000-4000-8000-000000000002";
const OUTRO = "99761111-0000-4000-8000-000000000003";
const SESSAO = "99762222-0000-4000-8000-000000000001";
const SESSAO2 = "99762222-0000-4000-8000-000000000002";

const PIPE = "99763333-0000-4000-8000-000000000001";
const E_NOVO = "99764444-0000-4000-8000-000000000001";
const E_PROPOSTA = "99764444-0000-4000-8000-000000000002";
const E_GANHO = "99764444-0000-4000-8000-000000000003";
const E_PERDIDO = "99764444-0000-4000-8000-000000000004";
const E_ARQUIVADA = "99764444-0000-4000-8000-000000000005";

const C_VIP = "99765555-0000-4000-8000-000000000001";
const C_TEL = "99765555-0000-4000-8000-000000000002";
const C_ANON = "99765555-0000-4000-8000-000000000003";
const C_PESSOAL = "99765555-0000-4000-8000-000000000004";
const C_CONV = "99765555-0000-4000-8000-000000000005";
const C_CONV2 = "99765555-0000-4000-8000-000000000006";
const C_MISTO = "99765555-0000-4000-8000-000000000007";

const lead = (n: number) => `99766666-0000-4000-8000-${String(n).padStart(12, "0")}`;
const L_VIP = lead(9001);
const L_TEL = lead(9002);
const L_ANON = lead(9003);
const L_PESSOAL = lead(9004);
const L_CONV = lead(9005);
const L_CONV2 = lead(9006);
const L_MISTO = lead(9007);
const L_ATRASADO = lead(9008);
const L_HOJE = lead(9009);
const L_PARADO = lead(9010);
const L_PARADO_MEXEU = lead(9011);
const G_NOVO = lead(9012);
const G_VELHO = lead(9013);
const P_PRECO = lead(9014);
const P_CONCORRENTE = lead(9015);
const P_SUMIU = lead(9016);
const P_SEM_RESPOSTA = lead(9017);
const L_ARQUIVADA = lead(9018);

/** Os negócios gerados na etapa Novo: o bastante para três páginas. */
const GERADOS = 130;

const SETTINGS = {
  lost_reasons: [{ label: "Concorrente", categoria: "Nós" }, "Sumiu"],
};

const PIPE_GRANDE = "99763333-0000-4000-8000-000000000002";
const NEGOCIOS_DO_GRANDE = 17_669;
const ETAPAS_DO_GRANDE = 6;
/** Teto do quadro inteiro do funil grande, em ms (medido: ver a mensagem do caso). */
const TETO_GRANDE_MS = 2500;

const HOJE = diaDeHojeLocal();
const RECORTE_DIAS = 30;

beforeAll(() => {
  sql(`
    insert into public.organizations (id, slug, legal_name, display_name, settings)
    values ('${ORG}', 's9976-quadro', 'S9976 Quadro', 'S9976 Quadro', '{}'::jsonb)
    on conflict (id) do nothing;

    insert into auth.users (id, email) values
      ('${GERENTE}', 'gerente@s9976.test'),
      ('${AGENTE}',  'agente@s9976.test'),
      ('${OUTRO}',   'outro@s9976.test')
    on conflict (id) do nothing;

    insert into public.user_organizations (user_id, organization_id, role) values
      ('${GERENTE}', '${ORG}', 'manager'),
      ('${AGENTE}',  '${ORG}', 'agent'),
      ('${OUTRO}',   '${ORG}', 'agent')
    on conflict do nothing;

    insert into public.channel_sessions (id, organization_id, webhook_secret_encrypted, waha_session_name)
    values ('${SESSAO}', '${ORG}', '\\x00'::bytea, 's9976-sessao'),
           ('${SESSAO2}', '${ORG}', '\\x00'::bytea, 's9976-sessao-2')
    on conflict (id) do nothing;

    insert into public.crm_pipelines (id, organization_id, name, slug, settings) values
      ('${PIPE}', '${ORG}', 'Quadro', 's9976-quadro', $j$${JSON.stringify(SETTINGS)}$j$::jsonb),
      ('${PIPE_GRANDE}', '${ORG}', 'Grande', 's9976-grande', '{}'::jsonb)
    on conflict (id) do nothing;

    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position, is_won, is_lost, is_archived, win_probability) values
      ('${E_NOVO}',      '${ORG}', '${PIPE}', 'Novo',      'novo',      1000, false, false, false, 30),
      ('${E_PROPOSTA}',  '${ORG}', '${PIPE}', 'Proposta',  'proposta',  2000, false, false, false, null),
      ('${E_GANHO}',     '${ORG}', '${PIPE}', 'Ganho',     'ganho',     3000, true,  false, false, null),
      ('${E_PERDIDO}',   '${ORG}', '${PIPE}', 'Perdido',   'perdido',   4000, false, true,  false, null),
      ('${E_ARQUIVADA}', '${ORG}', '${PIPE}', 'Arquivada', 'arquivada', 5000, false, false, true,  null)
    on conflict (id) do nothing;

    insert into public.contacts (id, organization_id, name, tags, phone_number, is_personal, is_anonymized, anonymized_at) values
      ('${C_VIP}',     '${ORG}', 'Vip',     array['vip','orcamento'], null, false, false, null),
      ('${C_TEL}',     '${ORG}', 'Tel',     '{}', '+5511999998888', false, false, null),
      ('${C_ANON}',    '${ORG}', 'Anon',    '{}', '+5511888887777', false, true, now()),
      ('${C_PESSOAL}', '${ORG}', 'Pessoal', array['vip'], null, true, false, null),
      ('${C_CONV}',    '${ORG}', 'Conv',    '{}', null, false, false, null),
      ('${C_CONV2}',   '${ORG}', 'Conv2',   '{}', null, false, false, null),
      ('${C_MISTO}',   '${ORG}', 'Misto',   array['orcamento'], null, false, false, null)
    on conflict (id) do nothing;

    insert into public.conversations (organization_id, contact_id, channel_session_id, tags) values
      ('${ORG}', '${C_CONV}',  '${SESSAO}', array['quente']),
      ('${ORG}', '${C_CONV2}', '${SESSAO}', array['vip']),
      ('${ORG}', '${C_CONV2}', '${SESSAO2}', array['orcamento']);

    -- Os gerados: três donos em rodízio, três moedas (uma nula), valor em dois de
    -- cada três, e uma etiqueta do negócio a cada cinco.
    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, title, owner_user_id,
                                  position_in_stage, value_cents, currency, tags)
    select ('99766666-0000-4000-8000-' || lpad(g.i::text, 12, '0'))::uuid,
           '${ORG}', '${PIPE}', '${E_NOVO}', 'Negócio ' || g.i,
           case g.i % 3 when 0 then '${GERENTE}'::uuid when 1 then '${AGENTE}'::uuid else null end,
           g.i * 1000,
           case when g.i % 3 = 2 then null else g.i * 100 end,
           case when g.i % 7 = 0 then null when g.i % 2 = 0 then 'BRL' else 'USD' end,
           case when g.i % 5 = 0 then array['lote'] else '{}'::text[] end
      from generate_series(1, ${GERADOS}) as g(i);

    insert into public.crm_leads (id, organization_id, pipeline_id, stage_id, contact_id, title, description,
                                  owner_user_id, status, lost_reason, closed_at, position_in_stage,
                                  value_cents, currency, tags, expected_close_date,
                                  stage_changed_at, last_activity_at) values
      ('${L_VIP}',      '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_VIP}',  'Clínica Vip', 'retorno',  '${OUTRO}', 'open', null, null, 1000, 5000, 'BRL', array['lead-tag'], null, now(), now()),
      ('${L_TEL}',      '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_TEL}',  'Pedido do telefone', null, null, 'open', null, null, 2000, null, null, '{}', null, now(), now()),
      ('${L_ANON}',     '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_ANON}', 'Anônimo', null, null, 'open', null, null, 3000, null, null, '{}', null, now(), now()),
      ('${L_PESSOAL}',  '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_PESSOAL}', 'Pessoal', null, null, 'open', null, null, 4000, 999, 'BRL', array['vip'], null, now(), now()),
      ('${L_CONV}',     '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_CONV}', 'Conversa quente', null, null, 'open', null, null, 5000, null, null, '{}', null, now(), now()),
      ('${L_CONV2}',    '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_CONV2}', 'Duas conversas', null, null, 'open', null, null, 6000, null, null, array['vip'], null, now(), now()),
      ('${L_MISTO}',    '${ORG}', '${PIPE}', '${E_PROPOSTA}', '${C_MISTO}', 'Caixas misturadas', null, null, 'open', null, null, 7000, null, null, array['vip'], null, now(), now()),
      ('${L_ATRASADO}', '${ORG}', '${PIPE}', '${E_PROPOSTA}', null, 'Atrasado', null, null, 'open', null, null, 8000, null, null, '{}', current_date - 5, now(), now()),
      ('${L_HOJE}',     '${ORG}', '${PIPE}', '${E_PROPOSTA}', null, 'Fecha hoje', null, null, 'open', null, null, 9000, null, null, '{}', '${HOJE}'::date, now(), now()),
      ('${L_PARADO}',   '${ORG}', '${PIPE}', '${E_PROPOSTA}', null, 'Parado', null, null, 'open', null, null, 10000, null, null, '{}', null, now() - interval '10 days', now() - interval '10 days'),
      ('${L_PARADO_MEXEU}', '${ORG}', '${PIPE}', '${E_PROPOSTA}', null, 'Parado mas mexeu', null, null, 'open', null, null, 11000, null, null, '{}', null, now() - interval '10 days', now()),
      ('${G_NOVO}',     '${ORG}', '${PIPE}', '${E_GANHO}', null, 'Ganho novo', null, '${GERENTE}', 'won', null, now() - interval '2 days', 1000, 7000, 'BRL', '{}', null, now(), now()),
      ('${G_VELHO}',    '${ORG}', '${PIPE}', '${E_GANHO}', null, 'Ganho velho', null, '${GERENTE}', 'won', null, now() - interval '40 days', 2000, 3000, 'BRL', '{}', null, now(), now()),
      ('${P_PRECO}',    '${ORG}', '${PIPE}', '${E_PERDIDO}', null, 'Perdeu no preço', null, null, 'lost', 'price', now() - interval '1 day', 1000, null, null, '{}', null, now(), now()),
      ('${P_CONCORRENTE}', '${ORG}', '${PIPE}', '${E_PERDIDO}', null, 'Perdeu pro concorrente', null, null, 'lost', 'Concorrente', now() - interval '1 day', 2000, null, null, '{}', null, now(), now()),
      ('${P_SUMIU}',    '${ORG}', '${PIPE}', '${E_PERDIDO}', null, 'Sumiu', null, null, 'lost', 'Sumiu', now() - interval '1 day', 3000, null, null, '{}', null, now(), now()),
      ('${P_SEM_RESPOSTA}', '${ORG}', '${PIPE}', '${E_PERDIDO}', null, 'Sem resposta', null, null, 'lost', 'no_response', now() - interval '1 day', 4000, null, null, '{}', null, now(), now()),
      ('${L_ARQUIVADA}', '${ORG}', '${PIPE}', '${E_ARQUIVADA}', null, 'Em etapa arquivada', null, null, 'open', null, null, 1000, null, null, '{}', null, now(), now());

    -- O funil grande: 17.669 negócios em seis etapas, como a conta que abriu o
    -- defeito. Sem contato (o custo medido é o da contagem e da página).
    insert into public.crm_stages (id, organization_id, pipeline_id, name, slug, position)
    select ('99764444-0000-4000-8000-0000000001' || lpad(g.i::text, 2, '0'))::uuid,
           '${ORG}', '${PIPE_GRANDE}', 'Etapa ' || g.i, 'etapa-' || g.i, g.i * 1000
      from generate_series(0, ${ETAPAS_DO_GRANDE - 1}) as g(i)
    on conflict (id) do nothing;

    -- Sem os gatilhos por linha (evento, toque de origem): é fixture, e 17 mil
    -- linhas com eles estourariam o tempo do beforeAll sem medir nada do quadro.
    set session_replication_role = replica;
    insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, owner_user_id,
                                  position_in_stage, value_cents, tags)
    select '${ORG}', '${PIPE_GRANDE}',
           ('99764444-0000-4000-8000-0000000001' || lpad((g.i % ${ETAPAS_DO_GRANDE})::text, 2, '0'))::uuid,
           'Grande ' || g.i,
           case g.i % 3 when 0 then '${GERENTE}'::uuid when 1 then '${AGENTE}'::uuid else null end,
           g.i * 10, g.i, case when g.i % 9 = 0 then array['vip'] else '{}'::text[] end
      from generate_series(1, ${NEGOCIOS_DO_GRANDE}) as g(i);
    set session_replication_role = origin;
    analyze public.crm_leads;
  `);
});

interface ArgsDoQuadro {
  usuario?: string;
  pipeline?: string;
  filtros?: LeadFilters;
  ocultos?: string[];
  recorte?: boolean;
  etapa?: string;
  offset?: number;
  limite?: number;
  limites?: Record<string, number>;
  lead?: string;
  limiteTotal?: number;
}

const AGORA = new Date();

/** Chama a função como o PostgREST chamaria: papel authenticated e os claims. */
function quadro(a: ArgsDoQuadro = {}): RespostaDoBancoDoQuadro {
  const filtros = filtrosDoQuadro(a.filtros ?? {}, { settings: SETTINGS, hoje: HOJE });
  const encerrados = a.recorte
    ? `'${new Date(AGORA.getTime() - RECORTE_DIAS * 86_400_000).toISOString()}'::timestamptz`
    : "null";
  const ocultos = `array[${(a.ocultos ?? [C_PESSOAL]).map((c) => `'${c}'`).join(",")}]::uuid[]`;
  const saida = sql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${a.usuario ?? GERENTE}"}', false);
    select public.fn_quadro_do_funil(
      p_pipeline_id => '${a.pipeline ?? PIPE}',
      p_filtros => $j$${JSON.stringify(filtros)}$j$::jsonb,
      p_contatos_ocultos => ${ocultos},
      p_encerrados_desde => ${encerrados},
      p_parado_antes => '${corteDeParado(AGORA).toISOString()}'::timestamptz,
      p_etapa => ${a.etapa ? `'${a.etapa}'` : "null"},
      p_offset => ${a.offset ?? 0},
      p_limite => ${a.limite ?? 50},
      p_limites => ${a.limites ? `$j$${JSON.stringify(a.limites)}$j$::jsonb` : "null"},
      p_lead => ${a.lead ? `'${a.lead}'` : "null"},
      p_limite_total => ${a.limiteTotal ?? "null"}
    )::text;
  `);
  return JSON.parse(saida.split("\n").pop() as string) as RespostaDoBancoDoQuadro;
}

/** Os negócios do funil como a rota antiga os montava para a tela (três caixas, telefone). */
function negociosComoATela(): Array<Lead & { pessoal: boolean; etapa_arquivada: boolean }> {
  const saida = sql(`
    select coalesce(json_agg(json_build_object(
      'id', l.id, 'organization_id', l.organization_id, 'pipeline_id', l.pipeline_id,
      'stage_id', l.stage_id, 'contact_id', l.contact_id, 'title', l.title,
      'description', l.description, 'status', l.status, 'lost_reason', l.lost_reason,
      'position_in_stage', l.position_in_stage, 'value_cents', l.value_cents,
      'recurring_value_cents', l.recurring_value_cents, 'currency', l.currency,
      'owner_user_id', l.owner_user_id, 'owner_agent_id', l.owner_agent_id,
      'expected_close_date', l.expected_close_date, 'closed_at', l.closed_at,
      'stage_changed_at', l.stage_changed_at, 'last_activity_at', l.last_activity_at,
      'tags', l.tags,
      'contact_tags', c.tags,
      'conversation_tags', (select array_agg(distinct t) from public.conversations cv
                              cross join lateral unnest(cv.tags) t
                             where cv.contact_id = l.contact_id and cv.organization_id = l.organization_id),
      'contact_phone', case when coalesce(c.is_anonymized, false) then null else c.phone_number end,
      'pessoal', coalesce(c.is_personal, false),
      'etapa_arquivada', s.is_archived
    )), '[]') from public.crm_leads l
      join public.crm_stages s on s.id = l.stage_id
      left join public.contacts c on c.id = l.contact_id
     where l.pipeline_id = '${PIPE}';
  `);
  const linhas = JSON.parse(saida.split("\n").pop() as string) as Array<
    Lead & { pessoal: boolean; etapa_arquivada: boolean }
  >;
  return linhas.map((l) => ({
    ...l,
    position_in_stage: Number(l.position_in_stage),
    tags: l.tags ?? [],
    contact_tags: l.contact_tags ?? [],
    conversation_tags: l.conversation_tags ?? [],
    contact_phone: l.contact_phone ?? null,
  })) as Array<Lead & { pessoal: boolean; etapa_arquivada: boolean }>;
}

/** A régua da tela: pessoal fora, etapa viva, recorte, e a barra (`applyFilters`). */
function pelaTela(filtros: LeadFilters, recorte = false): string[] {
  const visiveis = negociosComoATela().filter((l) => !l.pessoal && !l.etapa_arquivada);
  const recortados = recortaEncerradosAntigos(visiveis, recorte ? RECORTE_DIAS : null, AGORA);
  return applyFilters(recortados, filtros, {
    categoriaDo: (m) => categoriaDoMotivo(m, SETTINGS),
    agora: AGORA,
  })
    .map((l) => l.id)
    .sort();
}

const pelaFuncao = (filtros: LeadFilters, recorte = false) =>
  (quadro({ filtros, recorte, limite: 1000 }).cards ?? []).map((c) => c.id).sort();

const COMBINACOES: Array<[string, LeadFilters, boolean?]> = [
  ["sem filtro", {}],
  ["sem filtro, com recorte de 30 dias", {}, true],
  ["dono: gerente", { owner: GERENTE }],
  ["dono: atendente", { owner: AGENTE }],
  ["sem responsável", { owner: "unassigned" }],
  ["dono que não é uuid", { owner: "lixo" }],
  ["abertos", { status: "open" }],
  ["ganhos", { status: "won" }],
  ["perdidos", { status: "lost" }],
  ["motivo exato", { status: "lost", lostReason: "price" }],
  ["motivo sem a aba Perdidos", { lostReason: "Concorrente" }],
  ["categoria Nós (padrão + cadastrada)", { lostCategory: "Nós" }],
  ["categoria Ausência", { lostCategory: "Ausência" }],
  ["categoria sem motivo nenhum", { lostCategory: "Cliente" }],
  ["etiqueta vip", { tag: "vip" }],
  ["etiqueta da conversa", { tag: "quente" }],
  ["vip E orçamento (mesma caixa)", { tag: ["vip", "orcamento"] }],
  ["vip OU orçamento", { tag: ["vip", "orcamento"], tagMode: "ou" }],
  ["etiqueta do lote", { tag: "lote" }],
  ["busca no título", { search: "Negócio 1" }],
  ["busca na descrição, com maiúscula", { search: "RETORNO" }],
  ["busca pelo telefone formatado", { search: "(11) 99999-8888" }],
  ["busca pelo telefone de anonimizado", { search: "88888-7777" }],
  ["busca sem resultado", { search: "não existe nada assim" }],
  ["só atrasados", { overdueOnly: true }],
  ["só parados", { stalledOnly: true }],
  [
    "combinação: abertos + sem responsável + busca",
    { status: "open", owner: "unassigned", search: "a" },
  ],
];

describe("9976 — quadro do funil por etapa", () => {
  it.each(COMBINACOES)("⭐ paridade com applyFilters: %s", (_nome, filtros, recorte) => {
    expect(pelaFuncao(filtros, recorte ?? false)).toEqual(pelaTela(filtros, recorte ?? false));
  });

  it("CONTROLE: as combinações não são vácuas (cada uma separa alguma coisa)", () => {
    const todos = pelaTela({}).length;
    const tamanhos = COMBINACOES.slice(2).map(([, f]) => pelaTela(f).length);
    expect(tamanhos.some((n) => n === 0)).toBe(true);
    expect(tamanhos.filter((n) => n > 0 && n < todos).length).toBeGreaterThan(15);
  });

  it("⭐ o total da coluna é o da etapa inteira, não o da página", () => {
    const r = quadro();
    const colunas = colunasDaResposta(r, 0);
    expect(colunas[E_NOVO]?.total).toBe(GERADOS);
    expect(colunas[E_NOVO]?.carregados).toBe(50);
    expect((r.cards ?? []).filter((c) => c.stage_id === E_NOVO)).toHaveLength(50);
    // A etapa arquivada não é coluna; o pessoal não conta.
    expect(colunas[E_ARQUIVADA]).toBeUndefined();
    expect(colunas[E_PROPOSTA]?.total).toBe(10);
  });

  it("⭐ a soma e o ponderado da coluna são da etapa inteira, pela régua do cabeçalho", () => {
    const colunas = colunasDaResposta(quadro(), 0);
    const daEtapa = negociosComoATela().filter((l) => l.stage_id === E_NOVO);
    const moeda = (l: Lead) => l.currency ?? MOEDA_PADRAO;
    const esperado = somaPorMoeda(daEtapa, (l) => l.value_cents, moeda);
    const esperadoPonderado = somaPorMoeda(
      daEtapa,
      (l) => (l.value_cents == null ? null : Math.round((l.value_cents * 30) / 100)),
      moeda,
    );
    const { totais, ponderados } = totaisDaColuna(colunas[E_NOVO]!);
    expect(Object.fromEntries(totais)).toEqual(Object.fromEntries(esperado));
    expect(Object.fromEntries(ponderados ?? new Map())).toEqual(
      Object.fromEntries(esperadoPonderado),
    );
    // Etapa sem chance calibrada: não há ponderado.
    expect(totaisDaColuna(colunas[E_PROPOSTA]!).ponderados).toBeNull();
    // Ganho vale 100.
    expect(Object.fromEntries(totaisDaColuna(colunas[E_GANHO]!).ponderados ?? new Map())).toEqual({
      BRL: 10_000,
    });
  });

  it("a página segue a ordem do quadro, e o `offset` e o limite por coluna valem", () => {
    const ordem = negociosComoATela()
      .filter((l) => l.stage_id === E_NOVO)
      .sort((a, b) => a.position_in_stage - b.position_in_stage || a.id.localeCompare(b.id))
      .map((l) => l.id);
    const primeira = (quadro().cards ?? []).filter((c) => c.stage_id === E_NOVO).map((c) => c.id);
    expect(primeira).toEqual(ordem.slice(0, 50));
    const segunda = quadro({ etapa: E_NOVO, offset: 50 });
    expect((segunda.cards ?? []).map((c) => c.id)).toEqual(ordem.slice(50, 100));
    expect(colunasDaResposta(segunda, 50)[E_NOVO]).toMatchObject({
      total: GERADOS,
      carregados: 100,
    });
    // O "carregar mais" não paga pelo resumo nem pelas opções.
    expect(segunda.resumo).toBeNull();
    expect(segunda.opcoes).toBeNull();
    // O refetch mantém o que a coluna já carregou.
    const refetch = quadro({ limites: { [E_NOVO]: 120 } });
    expect((refetch.cards ?? []).filter((c) => c.stage_id === E_NOVO)).toHaveLength(120);
    expect((refetch.cards ?? []).filter((c) => c.stage_id === E_PROPOSTA)).toHaveLength(10);
  });

  it("⭐ o `?lead=` volta fora da página, fora do filtro e fora do recorte", () => {
    const ultimo = lead(GERADOS); // posição 130.000: fora da página de 50
    expect(quadro({ lead: ultimo }).pedido).toMatchObject({ id: ultimo, no_filtro: true });
    expect(quadro({ lead: G_VELHO, recorte: true }).pedido).toMatchObject({
      id: G_VELHO,
      no_filtro: false,
    });
    expect(quadro({ lead: L_TEL, filtros: { status: "won" } }).pedido).toMatchObject({
      id: L_TEL,
      no_filtro: false,
    });
    // Etapa arquivada: o dossiê ainda abre.
    expect(quadro({ lead: L_ARQUIVADA }).pedido).toMatchObject({ id: L_ARQUIVADA });
    // Contato pessoal: o link não traz de volta o que a regra esconde.
    expect(quadro({ lead: L_PESSOAL }).pedido).toBeNull();
  });

  it("a posição seguinte conta o card que o filtro escondeu (o arrasto não cai em cima dele)", () => {
    const r = quadro({ filtros: { search: "Negócio 1" }, limite: 1000 });
    const do1 = (r.cards ?? []).find((c) => c.id === lead(1));
    // "Negócio 2" (posição 2.000) não passa na busca, e é o vizinho de verdade.
    expect(Number(do1?.posicao_seguinte)).toBe(2000);
    const colunas = colunasDaResposta(r, 0);
    expect(colunas[E_NOVO]).toMatchObject({
      primeira_posicao: 1000,
      ultima_posicao: GERADOS * 1000,
    });
  });

  it("as opções da barra são do funil inteiro (três caixas) e o resumo também", () => {
    const r = quadro({ filtros: { status: "won" } });
    expect(opcoesDaResposta(r)).toEqual({
      etiquetas: ["lead-tag", "lote", "orcamento", "quente", "vip"],
      motivos: ["Concorrente", "no_response", "price", "Sumiu"].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    });
    const visiveis = negociosComoATela().filter((l) => !l.pessoal && !l.etapa_arquivada);
    const esperado = resumoDoFunil(visiveis, [], AGORA);
    const resumo = resumoDaResposta(r);
    expect(resumo).toMatchObject({
      abertos: esperado.abertos,
      sem_valor: esperado.semValor,
      parados: esperado.parados,
    });
    expect(resumo?.abertos_por_etapa[E_NOVO]).toBe(GERADOS);
  });

  it("o teto único do calendário corta o funil filtrado na ordem do quadro", () => {
    const r = quadro({ limiteTotal: 60 });
    const cards = r.cards ?? [];
    expect(cards).toHaveLength(60);
    expect(cards.every((c) => c.stage_id === E_NOVO)).toBe(true);
    expect(colunasDaResposta(r, 0)[E_NOVO]?.total).toBe(GERADOS);
  });

  it("⭐ a RLS decide: o atendente conta e recebe só o que ele vê", () => {
    // Padrão own_and_unassigned: os dele (i % 3 = 1) e os sem dono (i % 3 = 2).
    const dele = Array.from({ length: GERADOS }, (_, i) => i + 1).filter((i) => i % 3 !== 0).length;
    const r = quadro({ usuario: AGENTE, limite: 1000 });
    expect(colunasDaResposta(r, 0)[E_NOVO]?.total).toBe(dele);
    expect((r.cards ?? []).some((c) => c.id === lead(3))).toBe(false);
    // O ganho do gerente não chega nem pela contagem.
    expect(colunasDaResposta(r, 0)[E_GANHO]?.total).toBe(0);
  });

  it(`monta o quadro de ${NEGOCIOS_DO_GRANDE} negócios abaixo de ${TETO_GRANDE_MS} ms (gerente e atendente, com e sem filtro)`, () => {
    const medir = (usuario: string, filtros: LeadFilters) => {
      const f = filtrosDoQuadro(filtros, { settings: {}, hoje: HOJE });
      const saida = sql(`
        set role authenticated;
        select set_config('request.jwt.claims', '{"sub":"${usuario}"}', false);
        explain (analyze, format json, costs off)
          select public.fn_quadro_do_funil(
            p_pipeline_id => '${PIPE_GRANDE}',
            p_filtros => $j$${JSON.stringify(f)}$j$::jsonb,
            p_parado_antes => now() - interval '3 days');
      `);
      const json = JSON.parse(saida.slice(saida.indexOf("["))) as Array<Record<string, unknown>>;
      return Number(json[0]?.["Execution Time"]);
    };
    const casos: Array<[string, string, LeadFilters]> = [
      ["gerente, sem filtro", GERENTE, {}],
      ["atendente, sem filtro", AGENTE, {}],
      ["gerente, etiqueta", GERENTE, { tag: "vip" }],
      ["gerente, busca", GERENTE, { search: "Grande 17" }],
    ];
    const tempos = casos.map(([nome, u, f]) => [nome, Math.min(medir(u, f), medir(u, f))] as const);
    const texto = tempos.map(([n, t]) => `${n}: ${t.toFixed(0)} ms`).join("; ");
    for (const [, t] of tempos) expect(t, texto).toBeLessThan(TETO_GRANDE_MS);

    const r = quadro({ pipeline: PIPE_GRANDE });
    const totais = Object.values(colunasDaResposta(r, 0)).reduce((s, c) => s + c.total, 0);
    expect(totais).toBe(NEGOCIOS_DO_GRANDE);
    expect(r.cards).toHaveLength(ETAPAS_DO_GRANDE * 50);
  });
});
