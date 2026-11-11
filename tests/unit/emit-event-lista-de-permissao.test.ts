/**
 * A LISTA DE PERMISSÃO DO `emit_event` COBRE TODO EMISSOR DE SESSÃO DO CÓDIGO.
 *
 * Desde a migration 9959, quem chama `emit_event` com sessão (fora de gatilho de
 * tabela) só emite os tipos da lista que mora DENTRO da função, cada um com o
 * papel mínimo de quem pode emiti-lo. Tipo fora da lista recusa com 42501.
 *
 * O modo de falha que este arquivo previne é o contrário do furo: um emissor
 * NOVO pela sessão, com um tipo que a lista não tem, passa no typecheck, passa
 * no lint, e vira 42501 na primeira vez que alguém clica na tela. O evento não
 * nasce e ninguém vê, porque a maioria dos emissores trata a falha como log.
 *
 * O que se mede, no texto (o banco não sabe quem o chama):
 *   (1) todo `.rpc("emit_event")` e `.rpc("fn_log_event")` de `app/`, `lib/`,
 *       `workers/`, `hooks/` e `components/` é do servidor pelo NOME do cliente
 *       (`admin`, `createAdminClient()`), ou está no inventário abaixo, dito de
 *       sessão ou de servidor com o motivo;
 *   (2) todo tipo que um emissor de sessão emite está na lista do banco, com
 *       papel mínimo que o papel da rota alcança;
 *   (3) os tipos dinâmicos (o gatilho da agenda, a ação em lote) são relidos da
 *       fonte, para o tipo novo de lá não escapar da conta;
 *   (4) do lado do SQL, toda função que alcança `emit_event` fora de gatilho
 *       está declarada (a sessão chama ou só o servidor chama);
 *   (5) nada sobra: entrada do inventário sem emissor, e tipo da lista que
 *       ninguém emite pela sessão, reprovam. Permissão a mais é porta aberta.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();
const BASELINE = readFileSync(join(RAIZ, "supabase", "baseline.sql"), "utf8");

type Papel = "viewer" | "agent" | "manager" | "admin";
const NIVEL: Record<Papel, number> = { viewer: 1, agent: 2, manager: 3, admin: 4 };

// ---------------------------------------------------------------------------
// A lista do banco: a ÚLTIMA definição de emit_event no baseline.
// ---------------------------------------------------------------------------

function ultimaDefinicao(nome: string): string {
  const re = new RegExp(`create\\s+or\\s+replace\\s+function\\s+"?public"?\\."?${nome}"?\\s*\\(`, "gi");
  let ultima = -1;
  for (let m = re.exec(BASELINE); m !== null; m = re.exec(BASELINE)) ultima = m.index;
  if (ultima < 0) throw new Error(`${nome} não está no baseline`);
  const abre = /\$([a-z_]*)\$/i.exec(BASELINE.slice(ultima, ultima + 2000));
  if (!abre) throw new Error(`${nome} sem corpo`);
  const inicio = ultima + abre.index + abre[0].length;
  return BASELINE.slice(ultima, BASELINE.indexOf(abre[0], inicio) + abre[0].length);
}

function listaDoBanco(): Map<string, Papel> {
  const corpo = ultimaDefinicao("emit_event");
  const bloco = /from\s*\(values([\s\S]*?)\)\s*as\s+m\s*\(\s*tipo\s*,\s*papel\s*\)/i.exec(corpo);
  if (!bloco) throw new Error("a lista de permissão sumiu da última definição de emit_event");
  const lista = new Map<string, Papel>();
  for (const [, tipo, papel] of bloco[1]!.matchAll(/\(\s*'([a-z_.]+)'\s*,\s*'([a-z]+)'\s*\)/g)) {
    lista.set(tipo!, papel as Papel);
  }
  return lista;
}

// ---------------------------------------------------------------------------
// Os emissores do TypeScript.
// ---------------------------------------------------------------------------

interface Emissor {
  arquivo: string;
  linha: number;
  receptor: string;
  tipo: string;
}

const PASTAS = ["app", "lib", "workers", "hooks", "components"];

function arquivos(dir: string): string[] {
  const abs = join(RAIZ, dir);
  let nomes: string[];
  try {
    nomes = readdirSync(abs);
  } catch {
    return [];
  }
  return nomes.flatMap((n) => {
    const caminho = join(abs, n);
    if (statSync(caminho).isDirectory()) return n === "node_modules" ? [] : arquivos(relative(RAIZ, caminho));
    return /\.(ts|tsx)$/.test(n) && !/\.(test|spec)\.tsx?$/.test(n) ? [relative(RAIZ, caminho)] : [];
  });
}

function emissores(): Emissor[] {
  const achados: Emissor[] = [];
  for (const arquivo of PASTAS.flatMap(arquivos)) {
    const fonte = readFileSync(join(RAIZ, arquivo), "utf8");
    for (const m of fonte.matchAll(/\.rpc\(\s*"(emit_event|fn_log_event)"/g)) {
      const antes = fonte.slice(0, m.index);
      const receptor = /([A-Za-z_$][\w$.]*(?:\(\))?)\s*$/.exec(antes)?.[1] ?? "?";
      const tipo = /p_event_type:\s*([^,\n]+)/.exec(fonte.slice(m.index, m.index + 800))?.[1]?.trim() ?? "?";
      achados.push({ arquivo, linha: antes.split("\n").length, receptor, tipo });
    }
  }
  return achados;
}

/** Cliente do servidor pelo nome: a chave de serviço. */
const SERVIDOR_PELO_NOME = new Set(["admin", "ctx.admin", "p.admin", "deps.admin", "createAdminClient()"]);

interface DeSessao {
  quem: "sessao";
  /** Tipo emitido → o papel mínimo da rota que chega aqui pela sessão. */
  tipos: Record<string, Papel>;
  /** Para tipo dinâmico: de onde o teste relê os valores possíveis. */
  fonte?: () => string[];
}
interface DoServidor {
  quem: "servidor";
  porque: string;
  /** Quando a prova está no próprio arquivo: o texto que tem de estar lá. */
  prova?: RegExp;
}

/** Os tipos `appointment.*` que `gatilhoDaTransicao` devolve. */
function gatilhosDaAgenda(): string[] {
  const fonte = readFileSync(join(RAIZ, "lib/agenda/laco.ts"), "utf8");
  const i = fonte.indexOf("export function gatilhoDaTransicao");
  const corpo = fonte.slice(i, fonte.indexOf("\n}\n", i));
  return [...new Set([...corpo.matchAll(/"(appointment\.[a-z_]+)"/g)].map((m) => m[1]!))].sort();
}

/** Os tipos que a ação em lote escolhe em `const eventType = …`. */
function tiposDaAcaoEmLote(): string[] {
  const fonte = readFileSync(join(RAIZ, "app/api/v1/leads/bulk/route.ts"), "utf8");
  const i = fonte.indexOf("const eventType =");
  const expr = fonte.slice(i, fonte.indexOf(";", i));
  return [...expr.matchAll(/"(lead\.bulk_[a-z_]+)"/g)].map((m) => m[1]!).sort();
}

const AGENDA: Record<string, Papel> = {
  "appointment.created": "agent",
  "appointment.confirmed": "agent",
  "appointment.rescheduled": "agent",
  "appointment.cancelled": "agent",
  "appointment.completed": "agent",
  "appointment.no_show": "agent",
};

/**
 * Chave: `arquivo|receptor|expressão do tipo`. Emissor pela sessão entra com os
 * tipos e o papel da rota mais baixa que o alcança; emissor do servidor com
 * nome de cliente ambíguo entra com o motivo.
 */
const INVENTARIO: Record<string, DeSessao | DoServidor> = {
  'app/actions/settings/updateProfile.ts|supabase|"user.profile_updated"': {
    quem: "sessao",
    tipos: { "user.profile_updated": "viewer" },
  },
  "app/api/v1/agenda/agendamentos/_handler.ts|supabase|args.gatilho": {
    quem: "sessao",
    tipos: AGENDA,
    fonte: gatilhosDaAgenda,
  },
  'app/api/v1/contacts/_handler.ts|supabase|"contact.created"': {
    quem: "sessao",
    tipos: { "contact.created": "agent" },
  },
  'app/api/v1/contacts/_handler.ts|supabase|"contact.updated"': {
    quem: "sessao",
    tipos: { "contact.updated": "agent" },
  },
  'app/api/v1/contacts/_handler.ts|supabase|"contact.deleted"': {
    quem: "sessao",
    tipos: { "contact.deleted": "agent" },
  },
  'app/api/v1/conversations/[id]/transfer/route.ts|supabase|"conversation.transferred"': {
    quem: "sessao",
    tipos: { "conversation.transferred": "agent" },
  },
  'app/api/v1/leads/[id]/move/route.ts|supabase|"lead.stage_changed"': {
    quem: "sessao",
    tipos: { "lead.stage_changed": "agent" },
  },
  'app/api/v1/leads/_handler.ts|supabase|"lead.updated"': {
    quem: "sessao",
    tipos: { "lead.updated": "agent" },
  },
  'app/api/v1/leads/bulk/route.ts|supabase|"lead.stage_changed"': {
    quem: "sessao",
    tipos: { "lead.stage_changed": "agent" },
  },
  "app/api/v1/leads/bulk/route.ts|supabase|eventType": {
    quem: "sessao",
    // Atribuir em lote passa pelo `requireRole("manager")` da própria rota.
    tipos: {
      "lead.bulk_moved": "agent",
      "lead.bulk_assigned": "manager",
      "lead.bulk_tagged": "agent",
      "lead.bulk_deleted": "agent",
    },
    fonte: tiposDaAcaoEmLote,
  },
  'app/api/v1/lgpd/anonymize/route.ts|supabase|"contact.anonymized"': {
    quem: "sessao",
    tipos: { "contact.anonymized": "admin" },
  },
  'app/api/v1/messages/_handler.ts|supabase|"message.sent"': {
    quem: "sessao",
    tipos: { "message.sent": "agent" },
  },
  'lib/contacts/importar-csv.ts|supabase|"contact.created"': {
    quem: "sessao",
    tipos: { "contact.created": "agent" },
  },
  'lib/escalacao/retomada.ts|supabase|"ai.handoff_resolved"': {
    quem: "sessao",
    tipos: { "ai.handoff_resolved": "agent" },
  },
  'lib/inbox/assumir-conversa-apos-envio.ts|p.supabase|"conversation.claimed"': {
    quem: "sessao",
    tipos: { "conversation.claimed": "agent" },
  },
  'lib/inbox/assumir-conversa.ts|supabase|"conversation.claimed"': {
    quem: "sessao",
    tipos: { "conversation.claimed": "agent" },
  },
  'lib/leads/activity-write-failure.ts|supabase|"crm.activity_write_failed"': {
    quem: "sessao",
    tipos: { "crm.activity_write_failed": "agent" },
  },

  'app/actions/settings/atualizarInterfaceDaEmpresa.ts|supabase|"org.updated"': {
    quem: "servidor",
    porque: "grava a interface pela chave de serviço depois de `podeAdministrarEmpresa`",
    prova: /const supabase = createAdminClient\(\);/,
  },
  'app/actions/settings/updateTenant.ts|supabase|"org.updated"': {
    quem: "servidor",
    porque: "grava a empresa pela chave de serviço depois de `podeAdministrarEmpresa`",
    prova: /const supabase = createAdminClient\(\);/,
  },
  "lib/agenda/google/mudanca-vinda-do-google.ts|db|gatilho": {
    quem: "servidor",
    porque: "só o executor da sincronização com o Google a chama, com a chave de serviço",
    prova: /o client é o de service role/,
  },
  'lib/leads/nascimento-do-lead.ts|db|"lead.created"': {
    quem: "servidor",
    porque: "`garantirLeadDaConversa` é chamada pela entrada de mensagem e pelo agente de voz, com a chave de serviço",
  },
  "lib/mcp/tools/governance.ts|ctx.supabase|eventoDeTag.eventType": {
    quem: "servidor",
    porque: "o `supabase` do contexto da MCP é o cliente de serviço (`lib/mcp/types.ts`)",
  },
};

/**
 * Funções do banco que alcançam `emit_event` fora de gatilho de tabela. As da
 * sessão entram com os tipos que emitem e o papel que elas mesmas exigem; as do
 * servidor, com o motivo.
 */
const SQL_QUE_EMITE: Record<string, { quem: "sessao"; tipos: Record<string, Papel> } | { quem: "servidor" | "rpc"; porque: string }> = {
  fn_log_event: { quem: "rpc", porque: "delega a emit_event com o mesmo tipo; a lista vale para ela igual" },
  fn_definir_cliente_pela_agenda: { quem: "sessao", tipos: { "contact.tag_added": "admin" } },
  fn_recalcular_cliente_do_contato: {
    quem: "servidor",
    porque: "revogada de authenticated; a sessão só a alcança por gatilho ou por fn_definir_cliente_pela_agenda",
  },
  fn_nascer_lead_da_mensagem: { quem: "servidor", porque: "só service_role a executa" },
  fn_solicitar_reenvio_conversao: { quem: "servidor", porque: "só service_role a executa" },
  fn_solicitar_reenvio_meta_ctwa_click: { quem: "servidor", porque: "só service_role a executa" },
  fn_upsert_wa_contact: { quem: "servidor", porque: "só service_role a executa" },
};

/** Grafo de chamadas entre as ÚLTIMAS definições do baseline. */
function funcoesQueAlcancamEmitEvent(): string[] {
  const re = /create\s+or\s+replace\s+function\s+"?public"?\."?([a-z_0-9]+)"?\s*\(/gi;
  const nomes = new Set<string>();
  for (const m of BASELINE.matchAll(re)) nomes.add(m[1]!.toLowerCase());
  const corpos = new Map<string, { corpo: string; gatilho: boolean }>();
  for (const nome of nomes) {
    const def = ultimaDefinicao(nome);
    const cabecalho = def.slice(0, def.search(/\$[a-z_]*\$/i));
    corpos.set(nome, { corpo: def.slice(cabecalho.length), gatilho: /returns\s+"?trigger/i.test(cabecalho) });
  }
  const alcanca = new Set(["emit_event"]);
  for (let mudou = true; mudou; ) {
    mudou = false;
    for (const [nome, { corpo }] of corpos) {
      if (alcanca.has(nome)) continue;
      if ([...alcanca].some((alvo) => new RegExp(`\\b${alvo}\\s*\\(`).test(corpo))) {
        alcanca.add(nome);
        mudou = true;
      }
    }
  }
  return [...alcanca].filter((n) => n !== "emit_event" && !corpos.get(n)!.gatilho).sort();
}

// ---------------------------------------------------------------------------

describe("emit_event: a lista de permissão cobre os emissores de sessão", () => {
  const lista = listaDoBanco();
  const achados = emissores();
  const chave = (e: Emissor) => `${e.arquivo}|${e.receptor}|${e.tipo}`;

  it("controle: a lista do banco e a varredura do código não estão vazias", () => {
    expect(lista.size).toBeGreaterThan(10);
    expect(achados.length).toBeGreaterThan(40);
    expect(achados.filter((e) => SERVIDOR_PELO_NOME.has(e.receptor)).length).toBeGreaterThan(30);
  });

  it("(1) todo emissor é do servidor pelo nome do cliente, ou está no inventário", () => {
    const soltos = achados
      .filter((e) => !SERVIDOR_PELO_NOME.has(e.receptor) && !(chave(e) in INVENTARIO))
      .map((e) => `${e.arquivo}:${e.linha} (${e.receptor} → ${e.tipo})`);
    expect(
      soltos,
      "emissor novo de emit_event com cliente que não é a chave de serviço: declare-o no INVENTARIO " +
        "(e, se for pela sessão, ponha o tipo na lista da função emit_event, com o papel mínimo da rota)",
    ).toEqual([]);
  });

  it("(1b) o servidor declarado pelo próprio arquivo continua com a chave de serviço", () => {
    const semProva = Object.entries(INVENTARIO)
      .filter(([, v]) => v.quem === "servidor" && v.prova)
      .filter(([k, v]) => !(v as DoServidor).prova!.test(readFileSync(join(RAIZ, k.split("|")[0]!), "utf8")))
      .map(([k]) => k);
    expect(semProva).toEqual([]);
  });

  it("(2) todo tipo emitido pela sessão está na lista, com papel que a rota alcança", () => {
    const problemas: string[] = [];
    for (const [k, v] of Object.entries(INVENTARIO)) {
      if (v.quem !== "sessao") continue;
      for (const [tipo, papelDaRota] of Object.entries(v.tipos)) {
        const minimo = lista.get(tipo);
        if (!minimo) problemas.push(`${k}: ${tipo} fora da lista`);
        else if (NIVEL[minimo] > NIVEL[papelDaRota])
          problemas.push(`${k}: ${tipo} pede ${minimo}, a rota deixa ${papelDaRota}`);
      }
    }
    for (const [fn, v] of Object.entries(SQL_QUE_EMITE)) {
      if (v.quem !== "sessao") continue;
      for (const [tipo, papel] of Object.entries(v.tipos)) {
        const minimo = lista.get(tipo);
        if (!minimo || NIVEL[minimo] > NIVEL[papel]) problemas.push(`${fn}: ${tipo} (${minimo ?? "fora"})`);
      }
    }
    expect(problemas).toEqual([]);
  });

  it("(3) o tipo literal é o declarado, e o dinâmico é relido da fonte", () => {
    const divergentes: string[] = [];
    for (const [k, v] of Object.entries(INVENTARIO)) {
      if (v.quem !== "sessao") continue;
      const expr = k.split("|")[2]!;
      const declarados = Object.keys(v.tipos).sort();
      const literal = /^"([a-z_.]+)"$/.exec(expr)?.[1];
      const reais = literal ? [literal] : v.fonte ? v.fonte() : null;
      if (!reais) divergentes.push(`${k}: tipo dinâmico sem fonte para conferir`);
      else if (JSON.stringify(reais.sort()) !== JSON.stringify(declarados))
        divergentes.push(`${k}: declarado ${declarados.join(",")} x fonte ${reais.join(",")}`);
    }
    expect(divergentes).toEqual([]);
  });

  it("(4) toda função do banco que emite fora de gatilho está declarada", () => {
    expect(funcoesQueAlcancamEmitEvent()).toEqual(Object.keys(SQL_QUE_EMITE).sort());
  });

  it("(5) nada sobra: inventário sem emissor e permissão que ninguém usa reprovam", () => {
    const presentes = new Set(achados.map(chave));
    expect(Object.keys(INVENTARIO).filter((k) => !presentes.has(k))).toEqual([]);

    const usados = new Set<string>();
    for (const v of Object.values(INVENTARIO)) if (v.quem === "sessao") Object.keys(v.tipos).forEach((t) => usados.add(t));
    for (const v of Object.values(SQL_QUE_EMITE)) if (v.quem === "sessao") Object.keys(v.tipos).forEach((t) => usados.add(t));
    expect([...lista.keys()].filter((t) => !usados.has(t))).toEqual([]);
  });

  it("(5b) o papel da lista é o MENOR entre os emissores de cada tipo (sem aperto que derruba tela)", () => {
    const menor = new Map<string, Papel>();
    const anota = (tipo: string, papel: Papel) => {
      const atual = menor.get(tipo);
      if (!atual || NIVEL[papel] < NIVEL[atual]) menor.set(tipo, papel);
    };
    for (const v of Object.values(INVENTARIO)) if (v.quem === "sessao") Object.entries(v.tipos).forEach(([t, p]) => anota(t, p));
    for (const v of Object.values(SQL_QUE_EMITE)) if (v.quem === "sessao") Object.entries(v.tipos).forEach(([t, p]) => anota(t, p));
    const diferentes = [...lista].filter(([t, p]) => menor.get(t) !== p).map(([t, p]) => `${t}: lista ${p}, emissor ${menor.get(t)}`);
    expect(diferentes).toEqual([]);
  });
});
