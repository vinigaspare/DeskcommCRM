/**
 * O relatório por campanha (Nautilus 5.9).
 *
 * Leads, agendamentos, vendas e valor por origem, campanha, conjunto e
 * anúncio, no primeiro ou no último toque, cruzados com o custo que o CRM já
 * lê da Meta e do Google: custo por lead, custo por venda e retorno.
 *
 * ─── De onde vem cada número ──────────────────────────────────────────────
 *
 *  - Lead: negócio criado no período (`crm_leads.created_at`).
 *  - Venda e valor: negócio ganho no período (`closed_at`, `status = won`).
 *  - Agendamento: compromisso marcado no período (`calendar_appointments`),
 *    do contato. Cancelado não conta.
 *  - Toque (5.2, `contact_touches`): no ÚLTIMO toque, o negócio vale pela
 *    origem que ele guardou (`toque_de_origem_id`); o agendamento, pelo toque
 *    mais novo do contato até a hora em que foi marcado. No PRIMEIRO toque,
 *    tudo vale pelo primeiro toque do contato.
 *  - Custo: só por campanha (é o nível em que as duas plataformas dão gasto
 *    por id), e só para Meta e Google. A moeda do custo é a da conta de
 *    anúncios; o valor das vendas soma na moeda dos negócios, e o retorno só
 *    é calculado quando as duas batem.
 *
 * O cálculo (`montarRelatorio`) é puro, para o teste julgar sem banco.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { lerCredencialDeLeitura } from "@/lib/plataformas-de-anuncio/credenciais-de-leitura";
import { lerCampanhas as lerCampanhasGoogle, lerConexaoGoogleParaApi } from "@/lib/plataformas-de-anuncio/google/api-google-ads";
import { lerInsights, listarContas } from "@/lib/plataformas-de-anuncio/meta/insights";

export const NIVEIS = ["origem", "campanha", "conjunto", "anuncio"] as const;
export type Nivel = (typeof NIVEIS)[number];
export const MODELOS = ["ultimo", "primeiro"] as const;
export type Modelo = (typeof MODELOS)[number];

export interface ToqueDoRelatorio {
  id: string;
  contactId: string;
  ocorridoEm: string;
  canal: string;
  plataforma: string | null;
  campanhaId: string | null;
  campanhaNome: string | null;
  conjuntoId: string | null;
  conjuntoNome: string | null;
  anuncioId: string | null;
  anuncioNome: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
}

export interface NegocioDoRelatorio {
  id: string;
  contactId: string | null;
  criadoEm: string;
  status: string;
  fechadoEm: string | null;
  valorCentavos: number | null;
  moeda: string | null;
  toqueDeOrigemId: string | null;
}

export interface AgendamentoDoRelatorio {
  contactId: string | null;
  criadoEm: string;
}

export interface CustoDaCampanha {
  plataforma: "meta_ads" | "google_ads";
  campanhaId: string;
  campanhaNome: string;
  custoCentavos: number;
  moeda: string;
}

export interface LinhaDoRelatorio {
  chave: string;
  plataforma: string | null;
  /** O nome que a pessoa reconhece: campanha, conjunto ou anúncio, ou a origem. */
  nome: string;
  /** Para conjunto e anúncio, a campanha a que pertence. */
  campanha: string | null;
  leads: number;
  agendamentos: number;
  vendas: number;
  valorCentavos: number;
  custoCentavos: number | null;
  custoPorLeadCentavos: number | null;
  custoPorVendaCentavos: number | null;
  /** Valor ÷ custo (2 = cada real investido voltou em dois). `null` sem custo ou com moedas diferentes. */
  retorno: number | null;
}

export interface Relatorio {
  linhas: LinhaDoRelatorio[];
  totais: Omit<LinhaDoRelatorio, "chave" | "plataforma" | "nome" | "campanha">;
  moeda: string;
  moedasMisturadas: boolean;
}

const SEM_ORIGEM = "sem_origem";

function chaveENome(t: ToqueDoRelatorio | null, nivel: Nivel) {
  if (!t) return { chave: SEM_ORIGEM, nome: "Sem origem registrada", plataforma: null, campanha: null };
  const plataforma = t.plataforma;
  const campanhaId = t.campanhaId ?? t.utmCampaign;
  const campanhaNome = t.campanhaNome ?? t.utmCampaign ?? t.campanhaId;
  if (nivel === "origem") {
    const origem = plataforma ?? `canal:${t.canal}`;
    return { chave: origem, nome: origem, plataforma, campanha: null };
  }
  if (!campanhaId) {
    const origem = plataforma ?? `canal:${t.canal}`;
    return { chave: `${origem}|sem_campanha`, nome: "Sem campanha", plataforma, campanha: null };
  }
  if (nivel === "campanha")
    return { chave: `${plataforma}|${campanhaId}`, nome: campanhaNome ?? campanhaId, plataforma, campanha: null };
  if (nivel === "conjunto") {
    const id = t.conjuntoId ?? t.conjuntoNome ?? "sem_conjunto";
    return {
      chave: `${plataforma}|${campanhaId}|${id}`,
      nome: t.conjuntoNome ?? t.conjuntoId ?? "Sem conjunto",
      plataforma,
      campanha: campanhaNome,
    };
  }
  const id = t.anuncioId ?? t.utmContent ?? "sem_anuncio";
  return {
    chave: `${plataforma}|${campanhaId}|${id}`,
    nome: t.anuncioNome ?? t.utmContent ?? t.anuncioId ?? "Sem anúncio",
    plataforma,
    campanha: campanhaNome,
  };
}

/** O relatório inteiro, puro. As datas já vêm filtradas pelo período. */
export function montarRelatorio(entrada: {
  nivel: Nivel;
  modelo: Modelo;
  de: string;
  ate: string;
  negocios: readonly NegocioDoRelatorio[];
  agendamentos: readonly AgendamentoDoRelatorio[];
  toques: readonly ToqueDoRelatorio[];
  custos: readonly CustoDaCampanha[];
}): Relatorio {
  const { nivel, modelo, de, ate } = entrada;
  const noPeriodo = (iso: string | null) => Boolean(iso) && iso! >= de && iso! <= ate;
  const porId = new Map(entrada.toques.map((t) => [t.id, t]));
  const doContato = new Map<string, ToqueDoRelatorio[]>();
  for (const t of [...entrada.toques].sort((a, b) => a.ocorridoEm.localeCompare(b.ocorridoEm))) {
    doContato.set(t.contactId, [...(doContato.get(t.contactId) ?? []), t]);
  }
  const primeiro = (contato: string | null) => (contato ? (doContato.get(contato)?.[0] ?? null) : null);
  const ultimoAte = (contato: string | null, quando: string) =>
    contato ? ([...(doContato.get(contato) ?? [])].reverse().find((t) => t.ocorridoEm <= quando) ?? null) : null;

  const toqueDoNegocio = (n: NegocioDoRelatorio) =>
    modelo === "primeiro"
      ? primeiro(n.contactId)
      : ((n.toqueDeOrigemId ? porId.get(n.toqueDeOrigemId) : undefined) ?? ultimoAte(n.contactId, n.criadoEm));

  const linhas = new Map<string, LinhaDoRelatorio>();
  const linha = (t: ToqueDoRelatorio | null) => {
    const k = chaveENome(t, nivel);
    let l = linhas.get(k.chave);
    if (!l) {
      l = {
        ...k,
        leads: 0,
        agendamentos: 0,
        vendas: 0,
        valorCentavos: 0,
        custoCentavos: null,
        custoPorLeadCentavos: null,
        custoPorVendaCentavos: null,
        retorno: null,
      };
      linhas.set(k.chave, l);
    }
    return l;
  };

  const moedas = new Map<string, number>();
  for (const n of entrada.negocios) {
    const t = toqueDoNegocio(n);
    if (noPeriodo(n.criadoEm)) linha(t).leads += 1;
    if (n.status === "won" && noPeriodo(n.fechadoEm)) {
      const l = linha(t);
      l.vendas += 1;
      if (n.valorCentavos && n.valorCentavos > 0) {
        l.valorCentavos += n.valorCentavos;
        const m = (n.moeda ?? "BRL").toUpperCase();
        moedas.set(m, (moedas.get(m) ?? 0) + 1);
      }
    }
  }
  for (const a of entrada.agendamentos) {
    if (!noPeriodo(a.criadoEm)) continue;
    linha(modelo === "primeiro" ? primeiro(a.contactId) : ultimoAte(a.contactId, a.criadoEm)).agendamentos += 1;
  }

  const moeda = [...moedas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? entrada.custos[0]?.moeda ?? "BRL";
  const moedasMisturadas = moedas.size > 1;

  // O custo entra no nível de campanha (e somado por plataforma na origem).
  if (nivel === "campanha" || nivel === "origem") {
    // Negócio que chegou só com o `utm_campaign` fica na chave do NOME, e o
    // custo vem pelo id. Sem este índice os dois ficavam em linhas separadas
    // (o lead numa, o custo na outra) e o custo por lead nunca aparecia.
    const porNome = new Map<string, string>();
    if (nivel === "campanha")
      for (const [chave, l] of linhas)
        if (l.plataforma) porNome.set(`${l.plataforma}|${l.nome.trim().toLowerCase()}`, chave);
    for (const c of entrada.custos) {
      const chaveDoId = nivel === "campanha" ? `${c.plataforma}|${c.campanhaId}` : c.plataforma;
      const chave =
        nivel === "campanha" && !linhas.has(chaveDoId)
          ? (porNome.get(`${c.plataforma}|${c.campanhaNome.trim().toLowerCase()}`) ?? chaveDoId)
          : chaveDoId;
      let l = linhas.get(chave);
      if (!l) {
        l = {
          chave,
          plataforma: c.plataforma,
          nome: nivel === "campanha" ? c.campanhaNome : c.plataforma,
          campanha: null,
          leads: 0,
          agendamentos: 0,
          vendas: 0,
          valorCentavos: 0,
          custoCentavos: null,
          custoPorLeadCentavos: null,
          custoPorVendaCentavos: null,
          retorno: null,
        };
        linhas.set(chave, l);
      }
      l.custoCentavos = (l.custoCentavos ?? 0) + c.custoCentavos;
    }
  }

  const moedaDoCusto = entrada.custos[0]?.moeda?.toUpperCase() ?? moeda;
  const retornoValido = !moedasMisturadas && moedaDoCusto === moeda;
  const derivar = <T extends Omit<LinhaDoRelatorio, "chave" | "plataforma" | "nome" | "campanha">>(l: T): T => {
    const custo = l.custoCentavos;
    return {
      ...l,
      custoPorLeadCentavos: custo !== null && l.leads > 0 ? Math.round(custo / l.leads) : null,
      custoPorVendaCentavos: custo !== null && l.vendas > 0 ? Math.round(custo / l.vendas) : null,
      retorno: custo && custo > 0 && retornoValido ? Math.round((l.valorCentavos / custo) * 100) / 100 : null,
    };
  };

  const prontas = [...linhas.values()]
    .map(derivar)
    .sort((a, b) => b.vendas - a.vendas || b.leads - a.leads || (b.custoCentavos ?? 0) - (a.custoCentavos ?? 0));
  const soma = (f: (l: LinhaDoRelatorio) => number) => prontas.reduce((s, l) => s + f(l), 0);
  const temCusto = prontas.some((l) => l.custoCentavos !== null);
  const totais = derivar({
    leads: soma((l) => l.leads),
    agendamentos: soma((l) => l.agendamentos),
    vendas: soma((l) => l.vendas),
    valorCentavos: soma((l) => l.valorCentavos),
    custoCentavos: temCusto ? soma((l) => l.custoCentavos ?? 0) : null,
    custoPorLeadCentavos: null,
    custoPorVendaCentavos: null,
    retorno: null,
  });
  return { linhas: prontas, totais, moeda, moedasMisturadas };
}

export { relatorioEmCsv } from "./relatorio-em-planilha";

// ─── Leitura ────────────────────────────────────────────────────────────────

const LOTE = 200;
const LIMITE = 5000;

async function emLotes<T>(ids: readonly string[], ler: (lote: string[]) => Promise<T[]>): Promise<T[]> {
  const saida: T[] = [];
  for (let i = 0; i < ids.length; i += LOTE) saida.push(...(await ler(ids.slice(i, i + LOTE))));
  return saida;
}

export interface AvisoDoCusto {
  plataforma: "meta_ads" | "google_ads";
  motivo: "sem_conexao" | "sem_conta" | "falha";
}

/** O custo das campanhas no período. Falha numa plataforma não derruba a outra. */
async function lerCustos(
  admin: SupabaseClient,
  organizationId: string,
  de: string,
  ate: string,
): Promise<{ custos: CustoDaCampanha[]; avisos: AvisoDoCusto[] }> {
  const custos: CustoDaCampanha[] = [];
  const avisos: AvisoDoCusto[] = [];
  const dia = (iso: string) => iso.slice(0, 10);

  const meta = await lerCredencialDeLeitura(admin, organizationId, "meta_ads").catch(() => null);
  if (!meta?.ok) avisos.push({ plataforma: "meta_ads", motivo: "sem_conexao" });
  else if (!meta.credencial.contaPadrao) avisos.push({ plataforma: "meta_ads", motivo: "sem_conta" });
  else {
    const conta = meta.credencial.contaPadrao;
    const [r, contas] = await Promise.all([
      lerInsights(meta.credencial.accessToken, conta, dia(de), dia(ate)),
      listarContas(meta.credencial.accessToken),
    ]);
    // A Graph devolve o gasto na moeda da conta: é ela que vale para o custo.
    const moedaDaConta = (contas.ok ? contas.dados.find((c) => c.id === conta)?.moeda : null) ?? "BRL";
    if (!r.ok) avisos.push({ plataforma: "meta_ads", motivo: "falha" });
    else
      for (const l of r.dados) {
        const gasto = Number(l.spend ?? 0);
        if (l.campaign_id && Number.isFinite(gasto) && gasto > 0)
          custos.push({
            plataforma: "meta_ads",
            campanhaId: l.campaign_id,
            campanhaNome: l.campaign_name ?? l.campaign_id,
            custoCentavos: Math.round(gasto * 100),
            moeda: moedaDaConta.toUpperCase(),
          });
      }
  }

  const google = await lerConexaoGoogleParaApi(admin, organizationId).catch(() => null);
  if (!google?.ok) avisos.push({ plataforma: "google_ads", motivo: "sem_conexao" });
  else {
    const r = await lerCampanhasGoogle(google.dados, { de: dia(de), ate: dia(ate) });
    if (!r.ok) avisos.push({ plataforma: "google_ads", motivo: "falha" });
    else
      for (const c of r.dados)
        if (c.custo > 0)
          custos.push({
            plataforma: "google_ads",
            campanhaId: c.id,
            campanhaNome: c.nome,
            custoCentavos: Math.round(c.custo * 100),
            // A moeda da conta vem na mesma consulta (6.9). O real só quando
            // o Google não a disse.
            moeda: c.moeda ?? "BRL",
          });
  }
  return { custos, avisos };
}

/**
 * Lê o período e monta o relatório. `de`/`ate` em ISO. Lança em falha de
 * leitura do banco; custo que não veio vira aviso, não erro.
 */
export async function lerRelatorioPorCampanha(
  admin: SupabaseClient,
  organizationId: string,
  opcoes: { de: string; ate: string; nivel: Nivel; modelo: Modelo; comCusto?: boolean },
): Promise<{ relatorio: Relatorio; avisos: AvisoDoCusto[]; cortado: boolean }> {
  const { de, ate } = opcoes;
  const colunas = "id, contact_id, created_at, status, closed_at, value_cents, currency, toque_de_origem_id";
  const [criados, ganhos, agenda] = await Promise.all([
    admin
      .from("crm_leads")
      .select(colunas)
      .eq("organization_id", organizationId)
      .gte("created_at", de)
      .lte("created_at", ate)
      .limit(LIMITE),
    admin
      .from("crm_leads")
      .select(colunas)
      .eq("organization_id", organizationId)
      .eq("status", "won")
      .gte("closed_at", de)
      .lte("closed_at", ate)
      .limit(LIMITE),
    admin
      .from("calendar_appointments")
      .select("contact_id, created_at, status")
      .eq("organization_id", organizationId)
      .gte("created_at", de)
      .lte("created_at", ate)
      .neq("status", "cancelled")
      .limit(LIMITE),
  ]);
  if (criados.error || ganhos.error || agenda.error) throw new Error("Não foi possível ler o período.");

  type LinhaDoNegocio = {
    id: string;
    contact_id: string | null;
    created_at: string;
    status: string;
    closed_at: string | null;
    value_cents: number | string | null;
    currency: string | null;
    toque_de_origem_id: string | null;
  };
  const porNegocio = new Map<string, NegocioDoRelatorio>();
  for (const n of [...(criados.data ?? []), ...(ganhos.data ?? [])] as LinhaDoNegocio[])
    porNegocio.set(n.id, {
      id: n.id,
      contactId: n.contact_id,
      criadoEm: n.created_at,
      status: n.status,
      fechadoEm: n.closed_at,
      valorCentavos: n.value_cents === null ? null : Number(n.value_cents),
      moeda: n.currency,
      toqueDeOrigemId: n.toque_de_origem_id,
    });
  const negocios = [...porNegocio.values()];
  const agendamentos = ((agenda.data ?? []) as Array<{ contact_id: string | null; created_at: string }>).map(
    (a) => ({ contactId: a.contact_id, criadoEm: a.created_at }),
  );

  const contatos = [
    ...new Set([...negocios.map((n) => n.contactId), ...agendamentos.map((a) => a.contactId)].filter(
      (c): c is string => Boolean(c),
    )),
  ];
  const toquesCrus = await emLotes(contatos, async (lote) => {
    const { data, error } = await admin
      .from("contact_touches")
      .select(
        "id, contact_id, ocorrido_em, canal, plataforma, campanha_id, campanha_nome, conjunto_id, conjunto_nome, anuncio_id, anuncio_nome, utm_source, utm_campaign, utm_content",
      )
      .eq("organization_id", organizationId)
      .in("contact_id", lote)
      .lte("ocorrido_em", ate)
      .limit(LIMITE);
    if (error) throw new Error("Não foi possível ler as origens.");
    return (data ?? []) as Array<Record<string, string | null>>;
  });
  const v = (t: Record<string, string | null>, k: string): string | null => t[k] ?? null;
  const toques: ToqueDoRelatorio[] = toquesCrus.map((t) => ({
    id: v(t, "id") ?? "",
    contactId: v(t, "contact_id") ?? "",
    ocorridoEm: v(t, "ocorrido_em") ?? "",
    canal: v(t, "canal") ?? "manual",
    plataforma: v(t, "plataforma"),
    campanhaId: v(t, "campanha_id"),
    campanhaNome: v(t, "campanha_nome"),
    conjuntoId: v(t, "conjunto_id"),
    conjuntoNome: v(t, "conjunto_nome"),
    anuncioId: v(t, "anuncio_id"),
    anuncioNome: v(t, "anuncio_nome"),
    utmSource: v(t, "utm_source"),
    utmCampaign: v(t, "utm_campaign"),
    utmContent: v(t, "utm_content"),
  }));

  let custos: CustoDaCampanha[] = [];
  let avisos: AvisoDoCusto[] = [];
  if (opcoes.comCusto !== false) {
    try {
      ({ custos, avisos } = await lerCustos(admin, organizationId, de, ate));
    } catch (err) {
      logger.warn("[relatorio-por-campanha] custo não lido", {
        organizationId,
        erro: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    relatorio: montarRelatorio({ ...opcoes, negocios, agendamentos, toques, custos }),
    avisos,
    cortado: [criados.data, ganhos.data, agenda.data].some((d) => (d?.length ?? 0) >= LIMITE),
  };
}
