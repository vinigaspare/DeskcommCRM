#!/usr/bin/env node
// Prova no ar do lote 3 de segurança no crm-teste (imagem 5422d03, migrations 9954, 9956 e 9957):
// mídia e foto na pasta da empresa; destinos de saída com régua (endereço próprio da IA, servidor
// de e-mail, banco externo na rede privada); identidade entre empresas (loja Nuvemshop, retorno do
// OAuth, página do Lead Ads, autor da atividade, sessão de voz, agência, relatório); voz e relógio
// (nome derivado do tronco, batida manual recusada).
// Empresas p46-* e contas p46.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem sai,
// nenhuma ligação, nenhuma campanha, nenhuma sessão WAHA, nenhum e-mail, nenhum provedor externo.
// Segredos só em memória: nada aqui imprime chave, senha, token, segredo ou cookie.
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });

function doServidor(arquivo, so) {
  const cmd = so ? `sudo grep -m1 '^${so}=' /opt/stack/crm-teste/${arquivo}` : `sudo cat /opt/stack/crm-teste/${arquivo}`;
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return Object.fromEntries(
    txt
      .split("\n")
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
  );
}
const maestro = doServidor(".env.maestro");
const segredos = doServidor(".env.segredos");
const SEGREDO_INTERNO = doServidor(".env", "INTERNAL_SECRET").INTERNAL_SECRET.trim();
const URL_SB = maestro.NEXT_PUBLIC_SUPABASE_URL;
const ANON = maestro.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? segredos.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) throw new Error("chave anon não encontrada pelo nome");
const svc = createClient(URL_SB, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = {
  dona: "p46.dona@exemplo.test",
  gerente: "p46.gerente@exemplo.test",
  atendente: "p46.atendente@exemplo.test",
  fora: "p46.fora@exemplo.test",
  agencia: "p46.agencia@exemplo.test",
  plataforma: "p46.plataforma@exemplo.test",
};
const NOMES = {
  dona: "Dona de Prova",
  gerente: "Gerente de Prova",
  atendente: "Atendente de Prova",
  fora: "Pessoa de Fora de Prova",
  agencia: "Pessoa da Agencia de Prova",
  plataforma: "Administracao de Prova",
};
const BUCKET = "whatsapp-media";
const CHAVE_MODULO = "MODULO_BANCO_EXTERNO";
const CHAVE_REDE = "BANCO_EXTERNO_REDE_PRIVADA";

const passos = [];
const naoProvado = [];
const prints = [];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: ${JSON.stringify(medido)}`);
}
async function exigir(p, onde) {
  const { data, error } = await p;
  if (error) throw new Error(`${onde}: ${error.message}`);
  return data;
}

// Estado da instalação que o item 2c pode tocar, guardado para voltar exatamente como estava.
const instalacao = { moduloAntes: undefined, redeAntes: undefined, moduloTrocado: false, redeTocada: false };
const objetosNoStorage = [];

async function devolverInstalacao() {
  const r = {};
  if (instalacao.redeTocada) {
    if (instalacao.redeAntes === null) {
      r.rede = (await svc.from("platform_config").delete().eq("chave", CHAVE_REDE)).error?.message ?? "linha apagada (estava ausente)";
    } else if (instalacao.redeAntes) {
      const { chave: _c, ...resto } = instalacao.redeAntes;
      r.rede = (await svc.from("platform_config").update(resto).eq("chave", CHAVE_REDE)).error?.message ?? "linha devolvida";
    }
    instalacao.redeTocada = false;
  }
  if (instalacao.moduloTrocado && instalacao.moduloAntes) {
    const { chave: _c, ...resto } = instalacao.moduloAntes;
    r.modulo = (await svc.from("platform_config").update(resto).eq("chave", CHAVE_MODULO)).error?.message ?? "linha devolvida";
    instalacao.moduloTrocado = false;
  }
  return r;
}

async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const minhas = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const idsMinhas = minhas.map((u) => u.id);
  // Sobra de rodada anterior que tocou a instalação: devolve o padrão (desligado).
  if (idsMinhas.length) {
    const { data: cfg } = await svc.from("platform_config").select("chave, valor, updated_by").in("chave", [CHAVE_MODULO, CHAVE_REDE]);
    for (const l of cfg ?? []) {
      if (l.updated_by && idsMinhas.includes(l.updated_by)) {
        if (l.chave === CHAVE_REDE) r.sobraRede = (await svc.from("platform_config").delete().eq("chave", CHAVE_REDE)).error?.message ?? "apagada";
        else r.sobraModulo = (await svc.from("platform_config").update({ valor: "desligado" }).eq("chave", CHAVE_MODULO)).error?.message ?? "desligado";
      }
    }
  }
  if (objetosNoStorage.length) {
    r.storage = (await svc.storage.from(BUCKET).remove([...objetosNoStorage])).error?.message ?? `${objetosNoStorage.length} removidos`;
    objetosNoStorage.length = 0;
  }
  const { data: marcadas } = await svc.from("organizations").select("id, slug").like("slug", "p46-%");
  // A agência primeiro (o gatilho dela olha as clientes), depois as outras.
  const ordenadas = [...(marcadas ?? [])].sort((a, b) => Number(b.slug.startsWith("p46-ag-")) - Number(a.slug.startsWith("p46-ag-")));
  for (const o of ordenadas) {
    const tk = await svc.from("api_tokens").delete().eq("organization_id", o.id).select("id");
    if (tk.data?.length) r[`tokens:${o.id.slice(0, 6)}`] = tk.data.length;
    r[`org:${o.slug.slice(0, 18)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  }
  for (const u of minhas) {
    await svc.from("platform_admins").delete().eq("user_id", u.id);
    await svc.from("api_tokens").delete().eq("created_by", u.id);
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}
const contarSaidaTotal = async () => {
  const { count, error } = await svc.from("messages").select("id", { count: "exact", head: true }).eq("direction", "outbound");
  return error ? `erro: ${error.message}` : count;
};
const contarLigacoesTotal = async () => {
  const a = await svc.from("voice_calls").select("id", { count: "exact", head: true });
  const b = await svc.from("org_voice_calls").select("*", { count: "exact", head: true });
  return { voice_calls: a.error ? `erro: ${a.error.message}` : a.count, org_voice_calls: b.error ? `erro: ${b.error.message}` : b.count };
};

const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));
const saidaNoComeco = await contarSaidaTotal();
const ligacoesNoComeco = await contarLigacoesTotal();

const navegador = await chromium.launch();
const errosJs = [];
const respostas5xx = [];
async function contexto(chave) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave} ${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
  p.on("response", (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 500 && !r.url().includes("/revalidate")) respostas5xx.push(`${r.status()} ${r.url().replace(BASE, "").split("?")[0]}`);
  });
  return { ctx, p };
}
async function logado(chave) {
  const { ctx, p } = await contexto(chave);
  await p.goto(`${BASE}/login`);
  await p.locator("#email").fill(CONTAS[chave]);
  await p.locator("#password").fill(SENHA);
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, p };
}
const print = async (p, nome) => {
  await p.screenshot({ path: join(SAIDA, `${nome}.png`) });
  prints.push(`${nome}.png`);
};
const abrir = async (p, rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
};
// Chamada da própria tela: mesma origem, cookie da sessão, JSON.
const api = (p, metodo, rota, corpo) =>
  p.evaluate(async ([m, r, c]) => {
    const res = await fetch(r, { method: m, redirect: "manual", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: c ? JSON.stringify(c) : undefined });
    let j = null;
    try { j = await res.json(); } catch {}
    return { status: res.status, code: j?.error?.code ?? null, message: j?.error?.message ?? null, details: j?.error?.details ?? null, data: j?.data ?? null };
  }, [metodo, rota, corpo]);
// Rota pública, de fora, sem cookie e sem seguir redirecionamento.
async function publico(metodo, rota) {
  const res = await fetch(`${BASE}${rota}`, { method: metodo, redirect: "manual" });
  if (res.status >= 500) respostas5xx.push(`${res.status} ${rota.split("?")[0]} (fetch)`);
  return { status: res.status, location: res.headers.get("location") };
}
async function sessaoRest(chave) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await exigir(c.auth.signInWithPassword({ email: CONTAS[chave], password: SENHA }), `sessão REST ${chave}`);
  return c;
}
// Resultado de uma escrita pela REST: código do erro, se o nome da recusa aparece, linhas afetadas.
async function escrita(p, recusa) {
  const { data, error } = await p;
  return { code: error?.code ?? null, recusa: recusa ? (error?.message ?? "").includes(recusa) : null, linhas: Array.isArray(data) ? data.length : data ? 1 : 0, msg: error ? String(error.message).slice(0, 90) : null };
}
const recusado = (nome) => (m) => m.code === "42501" && m.recusa === true;
const contar = async (tabela, filtro, sel = "id") => {
  let q = svc.from(tabela).select(sel, { count: "exact", head: true });
  for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`contar ${tabela}: ${error.message}`);
  return count;
};
const bytea = (n) => `\\x${randomBytes(n).toString("hex")}`;
const toast = async (p) => {
  await p.locator("[data-sonner-toast]").first().waitFor({ timeout: 15000 }).catch(() => {});
  return ((await p.locator("[data-sonner-toast]").first().innerText().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
};
// PNG de 1x1 pixel, para a foto de controle.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const SO = (process.env.SO ?? "1,2a,2b,2c,3a,3b,3c,3d,3e,3f,3g,4a,4b").split(",").map((s) => s.trim());
const rodar = (k) => SO.includes(k);
let falhaGeral = null;
const ids = {};
const orgs = {};
let resumo = null;
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  const novaOrg = async (letra, extra = {}) =>
    (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova p46 ${letra} ${SUFIXO}`, legal_name: `Empresa de prova p46 ${letra} ${SUFIXO}`, slug: `p46-${letra}-${SUFIXO}`, ...molde, ...extra }).select("id").single(), `org ${letra}`)).id;
  orgs.a = await novaOrg("a");
  orgs.b = await novaOrg("b");
  for (const [k, email] of Object.entries(CONTAS)) {
    ids[k] = (await exigir(svc.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: NOMES[k] } }), `conta ${k}`)).user.id;
  }
  const aceito = new Date(Date.now() - 3 * 3600e3).toISOString();
  const vinculo = (org, k, role) => exigir(svc.from("user_organizations").insert({ organization_id: org, user_id: ids[k], role, accepted_at: aceito, via_agencia: false }), `vínculo ${k}`);
  await vinculo(orgs.a, "dona", "admin");
  await vinculo(orgs.a, "gerente", "manager");
  await vinculo(orgs.a, "atendente", "agent");
  await vinculo(orgs.b, "fora", "agent");

  medir(
    "preparo: as empresas A e B nascem sem agente de IA, sem automação e sem canal",
    [0, 0, 0, 0, 0, 0],
    [
      await contar("ai_agents", { organization_id: orgs.a }), await contar("automation_rules", { organization_id: orgs.a }), await contar("channel_sessions", { organization_id: orgs.a }),
      await contar("ai_agents", { organization_id: orgs.b }), await contar("automation_rules", { organization_id: orgs.b }), await contar("channel_sessions", { organization_id: orgs.b }),
    ],
  );

  // Base comum: dois canais do chat do site PARADOS em A (nenhum envia nada), um contato, uma
  // conversa atribuída à atendente, uma mensagem recebida gravada pelo servidor.
  const canal = async (nome) =>
    (await exigir(svc.from("channel_sessions").insert({
      organization_id: orgs.a, provider: "site", display_name: nome, status: "STOPPED",
      webhook_secret_encrypted: await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: randomBytes(32).toString("hex") }), "cifra"),
      metadata: { ai_gate: "allowlist", ai_gate_mode: "pre_go_live", ai_test_phone_numbers: [] }, created_by: ids.dona,
    }).select("id").single(), `canal ${nome}`)).id;
  ids.canal1 = await canal("Chat do site de prova p46 um");
  ids.canal2 = await canal("Chat do site de prova p46 dois");
  ids.contato = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Contato de Prova p46", phone_number: "+5511900004601", source: "manual" }).select("id").single(), "contato")).id;
  ids.conv = String(await exigir(svc.rpc("fn_upsert_wa_conversation", { p_org: orgs.a, p_contact: ids.contato, p_session: ids.canal1 }), "conversa"));
  await exigir(svc.from("conversations").update({ assigned_to_user_id: ids.atendente, assigned_at: new Date().toISOString() }).eq("organization_id", orgs.a).eq("id", ids.conv), "atribuição");
  ids.msg = (await exigir(svc.from("messages").insert({
    organization_id: orgs.a, conversation_id: ids.conv, channel_session_id: ids.canal1, contact_id: ids.contato,
    external_id: `p46-${randomBytes(6).toString("hex")}`, type: "text", direction: "inbound", status: "received", body: "Mensagem recebida de prova p46",
  }).select("id").single(), "mensagem")).id;

  let pipe = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", orgs.a).limit(1), "funil"))[0]?.id;
  if (!pipe) pipe = (await exigir(svc.from("crm_pipelines").insert({ organization_id: orgs.a, name: "Funil de prova", slug: "prova" }).select("id").single(), "funil novo")).id;
  let etapa = (await exigir(svc.from("crm_stages").select("id").eq("pipeline_id", pipe).limit(1), "etapa"))[0]?.id;
  if (!etapa) etapa = (await exigir(svc.from("crm_stages").insert({ organization_id: orgs.a, pipeline_id: pipe, name: "Novo", slug: "novo", position: 1000 }).select("id").single(), "etapa nova")).id;
  ids.pipe = pipe;
  ids.etapa = etapa;

  // ───────────────────────── 1. Mídia e foto na pasta da empresa ─────────────────────────
  if (rodar("1")) {
    const restAt = await sessaoRest("atendente");
    // (a) foto do contato pela REST.
    const vista = await restAt.from("contacts").select("id").eq("id", ids.contato);
    medir("mídia (a, controle): a atendente de A enxerga o contato pela REST (a recusa não é de RLS)", 1, vista.error ? `erro: ${vista.error.message}` : vista.data.length);
    const deB = await escrita(restAt.from("contacts").update({ avatar_storage_path: `${orgs.b}/avatars/${ids.contato}.jpg` }).eq("id", ids.contato).select("id"), "foto_do_contato_fora_da_pasta_da_empresa");
    medir("mídia (a): a sessão da atendente de A grava foto com caminho da pasta de B e o banco recusa (42501 foto_do_contato_fora_da_pasta_da_empresa)", "42501 com o nome da recusa", deB, recusado());
    const escape = await escrita(restAt.from("contacts").update({ avatar_storage_path: `${orgs.a}/../${orgs.b}/avatars/${ids.contato}.jpg` }).eq("id", ids.contato).select("id"), "foto_do_contato_fora_da_pasta_da_empresa");
    medir("mídia (a): começar pela pasta de A e subir com .. até B também é recusado", "42501 com o nome da recusa", escape, recusado());
    const deA = await escrita(restAt.from("contacts").update({ avatar_storage_path: `${orgs.a}/avatars/${ids.contato}.jpg` }).eq("id", ids.contato).select("id"));
    medir("mídia (a, controle): com caminho da pasta de A a mesma sessão grava", { code: null, linhas: 1 }, { code: deA.code, linhas: deA.linhas });
    const limpa = await escrita(restAt.from("contacts").update({ avatar_storage_path: null }).eq("id", ids.contato).select("id"));
    medir("mídia (a, controle): limpar a foto (nulo) segue livre", { code: null, linhas: 1 }, { code: limpa.code, linhas: limpa.linhas });

    // (b) colunas da mensagem que já existe.
    const vMsg = await restAt.from("messages").select("id").eq("id", ids.msg);
    medir("mídia (b, controle): a atendente enxerga a mensagem recebida pela REST", 1, vMsg.error ? `erro: ${vMsg.error.message}` : vMsg.data.length);
    for (const [col, val] of [["direction", "outbound"], ["channel_session_id", ids.canal2], ["media_mime", "image/png"]]) {
      const r = await escrita(restAt.from("messages").update({ [col]: val }).eq("id", ids.msg).select("id"), "midia_da_mensagem_so_pelo_servidor");
      medir(`mídia (b): a sessão não troca ${col} da mensagem que já existe (42501 midia_da_mensagem_so_pelo_servidor)`, "42501 com o nome da recusa", r, recusado());
    }
    const msgDepois = await exigir(svc.from("messages").select("direction, channel_session_id, media_mime").eq("id", ids.msg).single(), "mensagem depois");
    medir("mídia (b): a mensagem segue recebida, no canal de origem e sem tipo de arquivo", ["inbound", true, null], [msgDepois.direction, msgDepois.channel_session_id === ids.canal1, msgDepois.media_mime]);
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});

    // (c) linha antiga com foto na pasta de B. Arquivo de verdade nas DUAS pastas: a recusa tem de
    // vir do caminho, não de arquivo ausente. Controle: com a foto na pasta de A a rota assina (307).
    const caminhoA = `${orgs.a}/avatars/${ids.contato}.jpg`;
    const caminhoB = `${orgs.b}/avatars/${ids.contato}.jpg`;
    for (const c of [caminhoA, caminhoB]) {
      await exigir(svc.storage.from(BUCKET).upload(c, PNG, { contentType: "image/png", upsert: true }), `upload ${c.slice(0, 8)}`);
      objetosNoStorage.push(c);
    }
    const { ctx, p } = await logado("atendente");
    await exigir(svc.from("contacts").update({ avatar_storage_path: caminhoA }).eq("id", ids.contato), "foto em A");
    // O pedido sai do contexto do navegador logado (mesmos cookies), sem seguir o redirecionamento.
    const avatar = async () => (await p.request.get(`${BASE}/api/v1/contacts/${ids.contato}/avatar`, { maxRedirects: 0 })).status();
    medir("mídia (c, controle): com a foto na pasta de A a rota do avatar assina e redireciona (307)", 307, await avatar());
    await exigir(svc.from("contacts").update({ avatar_storage_path: caminhoB }).eq("id", ids.contato), "foto plantada em B");
    const pedidos = [];
    p.on("response", (r) => { if (r.url().includes(`/api/v1/contacts/${ids.contato}/avatar`)) pedidos.push(r.status()); });
    await abrir(p, `/app/inbox/${ids.conv}`);
    // A conversa é da atendente: aparece na aba Minhas da lista.
    await p.getByText(/^Minhas/).first().click().catch(() => {});
    await p.waitForTimeout(3000);
    const img = await p.locator(`img[src*="/api/v1/contacts/${ids.contato}/avatar"]`).count();
    const iniciais = await p.getByText("CP", { exact: true }).first().isVisible().catch(() => false);
    medir("mídia (c): na tela, a lista pede a foto, a rota responde 404 e o contato aparece sem foto, só com as iniciais", "pedido 404, nenhuma <img>, iniciais visíveis", { pedidos, img, iniciais }, (m) => m.pedidos.length >= 1 && m.pedidos.every((s) => s === 404) && m.img === 0 && m.iniciais);
    await print(p, "1c-inbox-contato-com-foto-de-outra-empresa-aparece-sem-foto");
    medir("mídia (c): a rota do avatar responde 404 para o caminho da pasta de B, mesmo com o arquivo existindo lá", 404, await avatar());
    await ctx.close();
  }

  // ───────────────────────── 2a. Endereço próprio da IA ─────────────────────────
  if (rodar("2a")) {
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/ai/providers");
    // Os cartões de cada ponto ficam na Configuração avançada de cada grupo.
    await p.locator('[data-testid^="avancado-"]').first().waitFor({ timeout: 20000 });
    for (const b of await p.locator('[data-testid^="avancado-"]').all()) await b.click();
    const seletor = p.locator('[data-testid^="provider-"]').first();
    await seletor.waitFor({ timeout: 20000 });
    const ponto = (await seletor.getAttribute("data-testid")).replace(/^provider-/, "");
    let escolhido = null;
    for (const nome of ["OpenRouter", "DeepSeek", "Requesty"]) {
      await seletor.click();
      const opcao = p.getByRole("option", { name: new RegExp(nome, "i") }).first();
      if (!(await opcao.isVisible().catch(() => false))) { await p.keyboard.press("Escape"); continue; }
      await opcao.click();
      await p.waitForTimeout(500);
      if (await p.getByTestId(`base-url-${ponto}`).isVisible().catch(() => false)) { escolhido = nome; break; }
    }
    medir("IA (a): o cartão do ponto oferece o campo de endereço próprio para um provedor compatível", true, Boolean(escolhido), (v) => v === true);
    if (escolhido) {
      const modelo = p.getByTestId(`modelo-${ponto}`);
      const tag = await modelo.evaluate((e) => e.tagName).catch(() => "");
      if (tag === "INPUT") await modelo.fill("modelo-de-prova-p46");
      else { await modelo.click(); await p.getByRole("option").first().click(); }
      await p.getByTestId(`base-url-${ponto}`).fill("http://127.0.0.1:9/v1");
      const [resp] = await Promise.all([
        p.waitForResponse((r) => r.url().includes("/api/v1/ai/providers") && r.request().method() === "PUT", { timeout: 30000 }).catch(() => null),
        p.getByTestId(`salvar-${ponto}`).click(),
      ]);
      const j = resp ? await resp.json().catch(() => null) : null;
      const aviso = await toast(p);
      medir(`IA (a): a tela salva ${escolhido} com http://127.0.0.1:9/v1 e o servidor recusa (422 base_url_recusada) antes de gravar`, [422, "base_url_recusada"], [resp?.status() ?? null, j?.error?.code ?? null]);
      medir("IA (a): a tela mostra o motivo em português", "aviso de endereço recusado", aviso, (t) => /não pode ser usado|rede interna/i.test(t));
      await print(p, "2a-ia-endereco-proprio-127-recusado");
      medir("IA (a): o motivo da régua para http://127.0.0.1:9/v1", "unsafe_url:*", j?.error?.details?.motivo ?? null, (m) => typeof m === "string" && m.startsWith("unsafe_url:"));
      // Com https o http não é o motivo: o que recusa é o endereço de loopback.
      await p.locator("[data-sonner-toast]").first().waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
      await p.getByTestId(`base-url-${ponto}`).fill("https://127.0.0.1:9/v1");
      const [resp2] = await Promise.all([
        p.waitForResponse((r) => r.url().includes("/api/v1/ai/providers") && r.request().method() === "PUT", { timeout: 30000 }).catch(() => null),
        p.getByTestId(`salvar-${ponto}`).click(),
      ]);
      const j2 = resp2 ? await resp2.json().catch(() => null) : null;
      await toast(p);
      medir("IA (a): com https://127.0.0.1:9/v1 também recusa, e o motivo é o endereço interno, não o http", [422, "base_url_recusada", true], [resp2?.status() ?? null, j2?.error?.code ?? null, j2?.error?.details?.motivo ?? null], (m) => m[0] === 422 && m[1] === "base_url_recusada" && typeof m[2] === "string" && m[2] !== "unsafe_url:https_required");
      await print(p, "2a-ia-endereco-proprio-https-127-recusado");
    }
    const gravados = await contar("ai_purpose_bindings", { organization_id: orgs.a });
    medir("IA (a): nada ficou gravado em ai_purpose_bindings de A", 0, gravados);
    await ctx.close();
  }

  // ───────────────────────── 2b. Servidor da caixa de e-mail ─────────────────────────
  if (rodar("2b")) {
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/settings/email");
    await p.locator("#email-modelo").selectOption("outro");
    await p.locator("#email-endereco").fill(`p46-caixa-${SUFIXO}@exemplo.test`);
    await p.locator("#email-nome").fill("Caixa de prova p46");
    await p.locator("#email-senha-de-app").fill(`senha-ficticia-${SUFIXO}`);
    await p.locator("summary").filter({ hasText: /Servidores/ }).click();
    const preencher = async (imapHost, imapPort, smtpHost, smtpPort) => {
      await p.locator("#email-imapHost").fill(imapHost);
      await p.locator("#email-imapPort").fill(String(imapPort));
      await p.locator("#email-smtpHost").fill(smtpHost);
      await p.locator("#email-smtpPort").fill(String(smtpPort));
      const [resp] = await Promise.all([
        p.waitForResponse((r) => r.url().includes("/api/v1/canal-email") && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
        p.getByRole("button", { name: "Testar e conectar" }).click(),
      ]);
      const j = resp ? await resp.json().catch(() => null) : null;
      return { status: resp?.status() ?? null, code: j?.error?.code ?? null, message: j?.error?.message ?? null };
    };
    const r1 = await preencher("127.0.0.1", 993, "127.0.0.1", 465);
    const t1 = await toast(p);
    medir("e-mail (b): IMAP e SMTP em 127.0.0.1 (portas 993 e 465) são recusados com 422 email_servidor_recusado", [422, "email_servidor_recusado"], [r1.status, r1.code]);
    medir("e-mail (b): a tela diz que o servidor aponta para a rede interna", "frase da rede interna", t1, (t) => /rede interna/i.test(t));
    await print(p, "2b-email-servidor-127-recusado");
    await p.locator("[data-sonner-toast]").first().waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
    const r2 = await preencher("example.com", 22, "example.com", 465);
    const t2 = await toast(p);
    medir("e-mail (b): servidor público de documentação (example.com) na porta 22 é recusado pela porta (422)", [422, "validation_failed", true], [r2.status, r2.code, /993 ou 143/.test(r2.message ?? "")]);
    medir("e-mail (b): a tela diz quais portas valem", "frase das portas", t2, (t) => /993 ou 143/.test(t));
    await print(p, "2b-email-porta-22-recusada");
    medir("e-mail (b): nenhuma caixa de e-mail nasceu em A", 0, await contar("channel_sessions", { organization_id: orgs.a, provider: "email" }));
    await ctx.close();
  }

  // ───────────────────────── 2c. Banco externo na rede privada ─────────────────────────
  if (rodar("2c")) {
    await exigir(svc.from("platform_admins").insert({ user_id: ids.plataforma, granted_by: ids.plataforma, scope: "full", mfa_required: false, reason: "prova p46 do lote 3, apagada no fim" }), "platform admin");
    instalacao.moduloAntes = await exigir(svc.from("platform_config").select("chave, valor, updated_by, updated_at").eq("chave", CHAVE_MODULO).maybeSingle(), "módulo antes");
    instalacao.redeAntes = await exigir(svc.from("platform_config").select("chave, valor, updated_by, updated_at").eq("chave", CHAVE_REDE).maybeSingle(), "rede antes");
    medir("banco (c, preparo): antes da prova o módulo de banco externo está desligado e a chave da rede privada não existe (padrão desligado)", ["desligado", null], [instalacao.moduloAntes?.valor ?? null, instalacao.redeAntes?.valor ?? null]);

    const adm = await logado("plataforma");
    await abrir(adm.p, "/admin/sistema");
    medir("banco (c): com o módulo desligado, /admin/sistema abre para a administração da instalação e não mostra a chave da rede privada", ["/admin/sistema", 0], [new URL(adm.p.url()).pathname, await adm.p.locator("#banco-externo-rede-privada").count()]);
    await print(adm.p, "2c-1-recursos-opcionais-modulo-desligado");

    // O interruptor só aparece com o módulo ligado: liga o módulo por alguns minutos, pelo banco,
    // e devolve a linha exatamente como estava no fim.
    instalacao.moduloTrocado = true;
    await exigir(svc.from("platform_config").update({ valor: "ligado", updated_by: ids.plataforma }).eq("chave", CHAVE_MODULO), "liga módulo");
    await abrir(adm.p, "/admin/sistema");
    const chave = adm.p.locator("#banco-externo-rede-privada");
    await chave.scrollIntoViewIfNeeded().catch(() => {});
    medir("banco (c): com o módulo ligado, Recursos opcionais mostra a chave da rede privada DESLIGADA (padrão)", [true, "false"], [await chave.isVisible().catch(() => false), await chave.getAttribute("aria-checked").catch(() => null)]);
    await print(adm.p, "2c-2-recursos-opcionais-rede-privada-desligada");

    const dona = await logado("dona");
    const corpo = (host, label) => ({ label, host, database_name: "prova", username: "prova", password: `senha-ficticia-${SUFIXO}` });
    const nova = await api(dona.p, "POST", "/api/v1/external-db/connections", corpo("10.255.255.1", "Banco de prova p46 na rede privada"));
    medir("banco (c): cadastrar conexão para 10.255.255.1 é recusado com 422 e o motivo rede_privada_desligada", [422, "external_db_rede_privada_bloqueada", "rede_privada_desligada"], [nova.status, nova.code, nova.details?.motivo ?? null]);
    medir("banco (c): nada ficou cadastrado com o endereço privado", 0, await contar("external_db_connections", { organization_id: orgs.a, host: "10.255.255.1" }));
    // Conexão guardada de antes da régua: nasce pela rota com um IP público literal (o cadastro
    // não conecta) e o servidor troca o host para o privado, como uma linha antiga.
    const guardada = await api(dona.p, "POST", "/api/v1/external-db/connections", corpo("1.1.1.1", "Banco de prova p46 guardado"));
    ids.conexao = guardada.data?.id ?? null;
    if (ids.conexao) await exigir(svc.from("external_db_connections").update({ host: "10.255.255.1" }).eq("organization_id", orgs.a).eq("id", ids.conexao), "host privado");
    medir("banco (c, preparo): a conexão guardada existe em A apontando para 10.255.255.1", [201, 1], [guardada.status, await contar("external_db_connections", { organization_id: orgs.a, host: "10.255.255.1" })]);
    await abrir(dona.p, "/app/integracao-dados");
    const [resp] = await Promise.all([
      dona.p.waitForResponse((r) => r.url().includes(`/external-db/connections/${ids.conexao}/test`), { timeout: 30000 }).catch(() => null),
      dona.p.getByRole("button", { name: "Testar", exact: true }).first().click(),
    ]);
    const jt = resp ? await resp.json().catch(() => null) : null;
    await dona.p.waitForTimeout(2000);
    medir("banco (c): o teste da conexão guardada responde 422 external_db_rede_privada_bloqueada, sem conectar", [422, "external_db_rede_privada_bloqueada"], [resp?.status() ?? null, jt?.error?.code ?? null]);
    const linha = await exigir(svc.from("external_db_connections").select("last_test_ok, last_test_error").eq("id", ids.conexao).single(), "conexão depois");
    medir("banco (c): o teste grava o motivo na conexão e a tela o mostra no aviso", [false, true, true], [linha.last_test_ok, /rede privada do servidor/.test(linha.last_test_error ?? ""), await dona.p.locator("[data-sonner-toast]").filter({ hasText: /não libera rede privada/ }).first().isVisible().catch(() => false)]);
    await print(dona.p, "2c-3-teste-da-conexao-guardada-recusado");
    await abrir(dona.p, "/app/integracao-dados");
    const noCartao = await dona.p.locator("p.text-destructive").filter({ hasText: /não libera rede privada/ }).first().isVisible().catch(() => false);
    medir("banco (c): ao reabrir a tela, o cartão da conexão guardada mostra o motivo da rede privada desligada", true, noCartao);
    await print(dona.p, "2c-3b-cartao-da-conexao-com-o-motivo");
    await dona.ctx.close();

    // Liga e desliga a chave pela tela (sem testar conexão nenhuma no meio) e confere a auditoria.
    const desde = new Date().toISOString();
    instalacao.redeTocada = true;
    await chave.click();
    await adm.p.waitForTimeout(3000);
    const ligada = await svc.from("platform_config").select("valor").eq("chave", CHAVE_REDE).maybeSingle();
    medir("banco (c): ligar a chave pela tela grava ligado", "ligado", ligada.data?.valor ?? null);
    await print(adm.p, "2c-4-rede-privada-ligada-por-instantes");
    await chave.click();
    await adm.p.waitForTimeout(3000);
    const desligada = await svc.from("platform_config").select("valor").eq("chave", CHAVE_REDE).maybeSingle();
    medir("banco (c): desligar pela tela grava desligado", "desligado", desligada.data?.valor ?? null);
    await print(adm.p, "2c-5-rede-privada-desligada-de-novo");
    const aud = await exigir(svc.from("api_audit_log").select("metadata, created_at").eq("action", "platform.banco_externo_rede_privada_updated").eq("actor_user_id", ids.plataforma).gte("created_at", desde).order("created_at"), "auditoria da chave");
    medir("banco (c): a auditoria tem as duas trocas, de desligado para ligado e de volta", [{ de: false, para: true }, { de: true, para: false }], aud.map((a) => ({ de: a.metadata?.de, para: a.metadata?.para })));
    await adm.ctx.close();

    const devolvido = await devolverInstalacao();
    const moduloDepois = await exigir(svc.from("platform_config").select("chave, valor, updated_by, updated_at").eq("chave", CHAVE_MODULO).maybeSingle(), "módulo depois");
    const redeDepois = await exigir(svc.from("platform_config").select("chave").eq("chave", CHAVE_REDE).maybeSingle(), "rede depois");
    medir("banco (c): no fim a instalação ficou como estava (módulo com o mesmo valor e o mesmo autor, chave da rede ausente)", [instalacao.moduloAntes?.valor, instalacao.moduloAntes?.updated_by ?? null, null], [moduloDepois?.valor, moduloDepois?.updated_by ?? null, redeDepois]);
    if (moduloDepois?.updated_at !== instalacao.moduloAntes?.updated_at) naoProvado.push("banco (c): a data de atualização da linha MODULO_BANCO_EXTERNO mudou (o gatilho trg_platform_config_touch carimba toda escrita); valor e autor voltaram ao que eram");
    console.log("devolução da instalação:", JSON.stringify(devolvido));
  }

  // ───────────────────────── 3a. Nuvemshop: loja numa empresa só ─────────────────────────
  if (rodar("3a")) {
    const loja = `p46${Date.now()}`;
    const integracao = (org) => svc.from("tenant_integrations").insert({
      organization_id: org, provider: "nuvemshop", status: "disconnected", status_reason: "prova p46",
      oauth_access_token_encrypted: bytea(32), webhook_secret_encrypted: bytea(32), store_metadata: { store_id: loja },
    }).select("id").single();
    const emA = await integracao(orgs.a);
    ids.integracaoA = emA.data?.id ?? null;
    const emB = await integracao(orgs.b);
    medir("Nuvemshop (a): a mesma loja gravada pelo servidor em A passa e em B é recusada pelo índice único (23505)", [null, "23505", true], [emA.error?.code ?? null, emB.error?.code ?? null, (emB.error?.message ?? "").includes("tenant_integrations_loja_nuvemshop_uk")]);
    const restDona = await sessaoRest("dona");
    const vista = await restDona.from("tenant_integrations").select("id").eq("id", ids.integracaoA);
    medir("Nuvemshop (a, controle): a dona de A enxerga a integração pela REST", 1, vista.error ? `erro: ${vista.error.message}` : vista.data.length);
    const troca = await escrita(restDona.from("tenant_integrations").update({ store_metadata: { store_id: `${loja}-outra` } }).eq("id", ids.integracaoA).select("id"), "loja_da_integracao_so_pelo_servidor");
    medir("Nuvemshop (a): a sessão da dona não troca store_metadata (42501 loja_da_integracao_so_pelo_servidor)", "42501 com o nome da recusa", troca, recusado());
    const ins = await escrita(restDona.from("tenant_integrations").insert({ organization_id: orgs.a, provider: "shopify", status: "disconnected", oauth_access_token_encrypted: bytea(16), webhook_secret_encrypted: bytea(16), store_metadata: { store_id: `${loja}-nova` } }).select("id"), "loja_da_integracao_so_pelo_servidor");
    medir("Nuvemshop (a): a sessão também não cria integração já com loja", "42501 com o nome da recusa", ins, recusado());
    const outra = await escrita(restDona.from("tenant_integrations").update({ status_reason: "prova p46 controle" }).eq("id", ids.integracaoA).select("id"));
    medir("Nuvemshop (a, controle): a mesma sessão troca outra coluna da integração", { code: null, linhas: 1 }, { code: outra.code, linhas: outra.linhas });
    const dep = await exigir(svc.from("tenant_integrations").select("store_metadata").eq("id", ids.integracaoA).single(), "integração depois");
    medir("Nuvemshop (a): a loja de A segue a mesma", loja, dep.store_metadata?.store_id ?? null);
    await restDona.auth.signOut({ scope: "local" }).catch(() => {});
  }

  // ───────────────────────── 3b. Retorno do OAuth amarrado ao navegador ─────────────────────────
  if (rodar("3b")) {
    // Nuvemshop: state qualquer, sem cookie.
    const nv = await publico("GET", `/api/v1/integrations/nuvemshop/callback?code=codigo-de-prova-p46&state=${randomBytes(24).toString("base64url")}`);
    const motivoNv = nv.location ? new URL(nv.location, BASE).searchParams.get("error") : null;
    medir("OAuth (b): o retorno da Nuvemshop com state qualquer e sem cookie recusa e redireciona sem trocar o código", "redirecionamento com erro", { status: nv.status, erro: motivoNv }, (m) => m.status >= 300 && m.status < 400 && Boolean(m.erro));
    if (motivoNv === "not_configured") naoProvado.push("OAuth (b): a Nuvemshop não está configurada no crm-teste (sem NUVEMSHOP_APP_ID e CLIENT_ID): o retorno para em not_configured antes até de ler o state, então a amarra ao navegador da Nuvemshop não foi exercida no ar");
    // Instagram: state ASSINADO de verdade (segredo interno em memória), sem o cookie de vínculo e
    // SEM code. Se a amarra falhasse, a resposta seria sem_codigo, e nenhuma troca acontece.
    const n = randomBytes(16).toString("hex");
    const carga = { org: orgs.a, usuario: ids.dona, volta: `${BASE}/app/settings/instagram`, exp: Date.now() + 10 * 60e3, n };
    const corpo = Buffer.from(JSON.stringify(carga), "utf8").toString("base64url");
    const assinatura = createHmac("sha256", SEGREDO_INTERNO).update(`nautilus:instagram-login:v1:${corpo}`, "utf8").digest().toString("base64url");
    const ig = await publico("GET", `/api/v1/canal-instagram/retorno?state=${corpo}.${assinatura}`);
    const u = ig.location ? new URL(ig.location, BASE) : null;
    medir("OAuth (b): o retorno do Instagram com state válido mas sem o cookie do navegador que iniciou recusa com navegador_diferente", ["erro", "navegador_diferente"], [u?.searchParams.get("instagram") ?? null, u?.searchParams.get("motivo") ?? null]);
    const queimado = await svc.from("calendar_oauth_nonces").select("nonce", { count: "exact", head: true }).eq("nonce", `instagram-login:${n}`);
    medir("OAuth (b): o nonce não foi queimado (a recusa veio antes da queima e da troca do código)", 0, queimado.error ? `erro: ${queimado.error.message}` : queimado.count);
    const lixo = await publico("GET", `/api/v1/canal-instagram/retorno?state=${randomBytes(24).toString("base64url")}`);
    const ul = lixo.location ? new URL(lixo.location, BASE) : null;
    medir("OAuth (b, controle): com state qualquer o Instagram recusa como estado_invalido", "estado_invalido", ul?.searchParams.get("motivo") ?? null);
    medir("OAuth (b): nenhum canal de Instagram nasceu em A", 0, await contar("channel_sessions", { organization_id: orgs.a, provider: "instagram" }));
  }

  // ───────────────────────── 3c. Lead Ads: página só com posse ─────────────────────────
  if (rodar("3c")) {
    const fonte = await exigir(svc.from("webhook_sources").insert({ organization_id: orgs.a, name: "Lead Ads de prova p46", path_token: randomBytes(16).toString("hex"), default_pipeline_id: ids.pipe, default_stage_id: ids.etapa, is_active: false, created_by_user_id: ids.dona }).select("id").single(), "fonte");
    const PAGINA = "100000000000046";
    const restDona = await sessaoRest("dona");
    const pelaRest = await escrita(restDona.from("webhook_sources").update({ meta_page_id: PAGINA }).eq("id", fonte.id).select("id"), "pagina_do_lead_ads_so_pelo_servidor");
    medir("Lead Ads (c): pela REST a sessão da dona não liga página (42501 pagina_do_lead_ads_so_pelo_servidor)", "42501 com o nome da recusa", pelaRest, recusado());
    await restDona.auth.signOut({ scope: "local" }).catch(() => {});
    const { ctx, p } = await logado("dona");
    const rota = await api(p, "PATCH", `/api/v1/webhook-sources/${fonte.id}`, { meta_page_id: PAGINA });
    medir("Lead Ads (c): a rota da fonte recusa ligar a página sem conexão da Meta (422 page_not_accessible, frase de conectar a Meta)", [422, "page_not_accessible", true], [rota.status, rota.code, /Conecte a conta da Meta/.test(rota.message ?? "")]);
    await abrir(p, "/app/settings/conversoes");
    // O formulário da identidade (ID da Página) só aparece com a Meta conectada nesta empresa.
    medir("Lead Ads (c): sem conexão da Meta, a tela de Conversões nem oferece o campo do ID da Página", 0, await p.locator("#meta_page_id").count());
    naoProvado.push("Lead Ads (c): a recusa pela tela de Conversões não foi exercida: o campo do ID da Página só aparece com a Meta conectada, e uma conexão fictícia faria o servidor perguntar à Graph; a recusa foi provada pela rota da fonte (422 page_not_accessible) e pelo gatilho do banco");
    await print(p, "3c-conversoes-sem-meta-sem-campo-da-pagina");
    await ctx.close();
    const org = await exigir(svc.from("organizations").select("settings").eq("id", orgs.a).single(), "org A");
    const f = await exigir(svc.from("webhook_sources").select("meta_page_id").eq("id", fonte.id).single(), "fonte depois");
    medir("Lead Ads (c): nada ficou ligado (nem na fonte nem na identidade da empresa)", [null, null], [f.meta_page_id, org.settings?.conversions?.meta_page_id ?? null]);
    naoProvado.push("Lead Ads (c): que nenhuma chamada à Graph saiu é afirmado pelo código (empresaTemAcessoAPagina devolve sem_conexao_da_meta antes de qualquer fetch quando a empresa não tem credencial da Meta), não por captura de rede do servidor");
  }

  // ───────────────────────── 3d. Autor da atividade ─────────────────────────
  if (rodar("3d") || rodar("3g")) {
    ids.lead = (await exigir(svc.from("crm_leads").insert({ organization_id: orgs.a, pipeline_id: ids.pipe, stage_id: ids.etapa, title: "Negocio de prova p46", contact_id: ids.contato, owner_user_id: ids.atendente }).select("id").single(), "negócio")).id;
  }
  if (rodar("3d")) {
    const atividade = (autor, texto) => ({ organization_id: orgs.a, lead_id: ids.lead, contact_id: ids.contato, source_module: "crm", type: "note", actor_kind: "user", performed_by_user_id: autor, payload: { texto } });
    const restAt = await sessaoRest("atendente");
    const alheia = await escrita(restAt.from("crm_lead_activities").insert(atividade(ids.gerente, "atendente em nome da gerente")), "autor_da_atividade_e_quem_grava");
    medir("atividade (d): a atendente grava atividade com autor de outra pessoa e o banco recusa (42501 autor_da_atividade_e_quem_grava)", "42501 com o nome da recusa", alheia, recusado());
    const propria = await escrita(restAt.from("crm_lead_activities").insert(atividade(ids.atendente, "atendente em nome dela mesma")));
    medir("atividade (d, controle): a atendente grava com ela mesma de autora", null, propria.code);
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});
    const restGe = await sessaoRest("gerente");
    const gerente = await escrita(restGe.from("crm_lead_activities").insert(atividade(ids.atendente, "gerente registrando pela atendente")));
    medir("atividade (d, controle): a gerente registra em nome da atendente", null, gerente.code);
    await restGe.auth.signOut({ scope: "local" }).catch(() => {});
    const linhas = await exigir(svc.from("crm_lead_activities").select("performed_by_user_id, payload").eq("lead_id", ids.lead), "atividades");
    medir("atividade (d): ficaram só as duas atividades permitidas, nenhuma com a gerente como autora", [2, 0], [linhas.length, linhas.filter((l) => l.performed_by_user_id === ids.gerente).length]);
  }

  // ───────────────────────── 3e. Sessão de voz ─────────────────────────
  if (rodar("3e")) {
    const restDona = await sessaoRest("dona");
    const voz = await escrita(restDona.from("channel_sessions").update({ wacalls_session_id: `p46-sessao-${SUFIXO}` }).eq("id", ids.canal1).select("id"), "sessao_de_voz_so_pelo_servidor");
    medir("voz (e): pela REST a dona (admin) não grava wacalls_session_id (42501 sessao_de_voz_so_pelo_servidor)", "42501 com o nome da recusa", voz, recusado());
    const nome = await escrita(restDona.from("channel_sessions").update({ display_name: "Chat do site de prova p46 um (renomeado)" }).eq("id", ids.canal1).select("id"));
    medir("voz (e, controle): a mesma sessão renomeia o canal", { code: null, linhas: 1 }, { code: nome.code, linhas: nome.linhas });
    await restDona.auth.signOut({ scope: "local" }).catch(() => {});
    const c = await exigir(svc.from("channel_sessions").select("wacalls_session_id").eq("id", ids.canal1).single(), "canal depois");
    medir("voz (e): o canal segue sem sessão de voz", null, c.wacalls_session_id);
  }

  // ───────────────────────── 3f. Agência ─────────────────────────
  if (rodar("3f")) {
    orgs.ag = await novaOrg("ag", { e_agencia: true });
    await exigir(svc.from("user_organizations").insert({ organization_id: orgs.ag, user_id: ids.agencia, role: "admin", accepted_at: aceito, via_agencia: false }), "vínculo agência");
    const URL_FICTICIA = "https://gancho.exemplo.test/p46";
    const SEGREDO_FICTICIO = `segredo-ficticio-p46-${SUFIXO}`;
    await exigir(svc.from("automation_rules").insert({
      organization_id: orgs.ag, name: "Automacao com webhook de prova p46", trigger_event: "lead.created", is_active: false, created_by_user_id: ids.agencia,
      actions: [{ type: "call_webhook", config: { url: URL_FICTICIA, secret: SEGREDO_FICTICIO, method: "POST" } }],
    }), "automação do modelo");
    const { ctx, p } = await logado("agencia");
    const criada = await api(p, "POST", "/api/v1/agencia/empresas", { nome: `p46 Cliente da Agencia ${SUFIXO}`, modelo_id: orgs.ag });
    medir("agência (f): a agência cria a empresa cliente a partir do próprio modelo (201), sem convite de dono (nenhum e-mail)", 201, criada.status);
    await ctx.close();
    orgs.cliente = criada.data?.id ?? null;
    if (orgs.cliente) {
      const regras = await exigir(svc.from("automation_rules").select("name, is_active, actions").eq("organization_id", orgs.cliente), "regras da cliente");
      const texto = JSON.stringify(regras.map((r) => r.actions));
      medir("agência (f): a regra copiada chega pausada, com a ação de webhook sem endereço e sem segredo", [1, false, true, false, false], [regras.length, regras[0]?.is_active, texto.includes("call_webhook"), texto.includes(URL_FICTICIA), texto.includes(SEGREDO_FICTICIO)]);
      const vinc = await exigir(svc.from("user_organizations").select("id, via_agencia, revoked_at").eq("organization_id", orgs.cliente).eq("user_id", ids.agencia).single(), "vínculo via agência");
      medir("agência (f, preparo): a pessoa da agência tem vínculo via agência ativo na cliente", [true, null], [vinc.via_agencia, vinc.revoked_at]);
      const prefix = `dsk_p46_${randomBytes(3).toString("hex")}`;
      const bearer = `${prefix}_${randomBytes(32).toString("base64url")}`;
      ids.tokenCliente = (await exigir(svc.from("api_tokens").insert({ organization_id: orgs.cliente, created_by: ids.agencia, name: `Token de prova p46 ${SUFIXO}`, prefix, token_hash: `\\x${createHash("sha256").update(bearer).digest("hex")}`, scopes: ["contacts:read"], expires_at: new Date(Date.now() + 3600e3).toISOString(), tipo: "integracao" }).select("id").single(), "token")).id;
      const expira = new Date(Date.now() + 7 * 86400e3).toISOString();
      const convite = async (email, role) => (await exigir(svc.from("team_invites").insert({ organization_id: orgs.cliente, email, role, invited_by: ids.agencia, inviter_name: "Agencia de prova p46", email_dispatched: false, expires_at: expira }).select("id").single(), `convite ${role}`)).id;
      const cAgente = await convite(`p46.convidado-agente-${SUFIXO}@exemplo.test`, "agent");
      const cDono = await convite(`p46.dono-do-cliente-${SUFIXO}@exemplo.test`, "admin");
      const cDaAgencia = await convite(CONTAS.agencia, "admin");
      // Apagar a agência: pela linha, com o service role (o gatilho BEFORE DELETE em organizations
      // é o mesmo para qualquer caminho que apague a empresa).
      const apagada = await svc.from("organizations").delete().eq("id", orgs.ag);
      medir("agência (f): apagar a linha da agência pelo service role passa", null, apagada.error?.message ?? null);
      if (!apagada.error) delete orgs.ag;
      const v2 = await exigir(svc.from("user_organizations").select("revoked_at, encerrado_pela_agencia").eq("id", vinc.id).single(), "vínculo depois");
      const tk = await exigir(svc.from("api_tokens").select("revoked_at").eq("id", ids.tokenCliente).single(), "token depois");
      const cv = await exigir(svc.from("team_invites").select("id, revoked_at").in("id", [cAgente, cDono, cDaAgencia]), "convites depois");
      const rev = (id) => cv.find((c) => c.id === id)?.revoked_at !== null;
      medir("agência (f): o vínculo via agência foi encerrado e o token dsk_ da pessoa revogado", [true, true, true], [v2.revoked_at !== null, v2.encerrado_pela_agencia === true, tk.revoked_at !== null]);
      medir("agência (f): caem o convite de atendente mandado pela agência e o convite para a própria pessoa da agência; fica o convite de admin para quem é de fora", { agenteRevogado: true, daAgenciaRevogado: true, donoDeForaRevogado: false }, { agenteRevogado: rev(cAgente), daAgenciaRevogado: rev(cDaAgencia), donoDeForaRevogado: rev(cDono) });
      const audV = await contar("api_audit_log", { organization_id: orgs.cliente, action: "agencia.vinculo_encerrado" });
      medir("agência (f): ficou a linha agencia.vinculo_encerrado na auditoria da cliente", 1, audV);
    }
  }

  // ───────────────────────── 3g. Relatório sem nome de quem não é da empresa ─────────────────────────
  if (rodar("3g")) {
    await exigir(svc.from("crm_lead_activities").insert({ organization_id: orgs.a, lead_id: ids.lead, contact_id: ids.contato, source_module: "crm", type: "note", actor_kind: "user", performed_by_user_id: ids.fora, payload: { texto: "plantada com autor de B" } }), "atividade com autor de B");
    if (!rodar("3d")) await exigir(svc.from("crm_lead_activities").insert({ organization_id: orgs.a, lead_id: ids.lead, contact_id: ids.contato, source_module: "crm", type: "note", actor_kind: "user", performed_by_user_id: ids.atendente, payload: { texto: "controle" } }), "atividade de controle");
    const { ctx, p } = await logado("dona");
    const rel = await api(p, "GET", "/api/v1/reports/activities?days=7&tz=America%2FSao_Paulo");
    await ctx.close();
    const texto = JSON.stringify(rel.data ?? {});
    medir("relatório (g): o relatório de atividades de A responde 200 e traz o nome de quem é da empresa (controle)", [200, true], [rel.status, texto.includes(NOMES.atendente)]);
    medir("relatório (g): o relatório de A não traz nome nem e-mail da pessoa de B que foi plantada como autora", [false, false], [texto.includes(NOMES.fora), texto.includes(CONTAS.fora)]);
    medir("relatório (g, controle): a atividade com autor de B está no relatório (a contagem a inclui)", true, texto.includes(ids.fora) || /"total":\s*[3-9]/.test(texto), (v) => v === true);
  }

  // ───────────────────────── 4a. Nome derivado do tronco ─────────────────────────
  if (rodar("4a")) {
    const DERIVADO = `org-${orgs.a}-trunk-endpoint`;
    const linha = (nome) => ({ organization_id: orgs.a, host: "sip.exemplo.test", port: 5060, username: "p46", password_encrypted: bytea(16), password_iv: bytea(12), password_tag: bytea(16), password_last4: "0000", endpoint_name: nome, is_active: false });
    const restDona = await sessaoRest("dona");
    const livre = await escrita(restDona.from("voip_trunk_settings").insert(linha(`nome-livre-p46-${SUFIXO}`)).select("organization_id"), "endpoint_do_tronco_derivado");
    medir("tronco (a): pela REST a dona grava endpoint com outro nome e o banco recusa (42501 endpoint_do_tronco_derivado); nada é gravado", ["42501 com o nome da recusa", 0], [livre, await contar("voip_trunk_settings", { organization_id: orgs.a }, "organization_id")], (m) => m[0].code === "42501" && m[0].recusa && m[1] === 0);
    const certo = await escrita(restDona.from("voip_trunk_settings").insert(linha(DERIVADO)).select("organization_id"));
    medir("tronco (a, controle): com o nome derivado a mesma sessão grava", { code: null, linhas: 1 }, { code: certo.code, linhas: certo.linhas });
    const troca = await escrita(restDona.from("voip_trunk_settings").update({ endpoint_name: `outro-nome-p46-${SUFIXO}` }).eq("organization_id", orgs.a).select("organization_id"), "endpoint_do_tronco_derivado");
    medir("tronco (a): trocar o nome depois também é recusado", "42501 com o nome da recusa", troca, recusado());
    await restDona.auth.signOut({ scope: "local" }).catch(() => {});
    const gravado = await exigir(svc.from("voip_trunk_settings").select("endpoint_name").eq("organization_id", orgs.a).single(), "tronco gravado");
    medir("tronco (a): o gravado é o derivado org-<uuid>-trunk-endpoint", DERIVADO, gravado.endpoint_name);
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/settings/voip-trunk");
    // O bloco do pjsip.conf só aparece logo depois de salvar pela tela. A rota só grava no banco
    // (guardarTrunk), nada fala com o Asterisk; Ativo segue desligado.
    const salvar = async () => {
      const [r] = await Promise.all([
        p.waitForResponse((x) => x.url().includes("/api/v1/voip/trunk") && x.request().method() === "PUT", { timeout: 30000 }).catch(() => null),
        p.getByRole("button", { name: "Salvar", exact: true }).first().click(),
      ]);
      return { status: r?.status() ?? null, detalhe: r ? String((await r.json().catch(() => null))?.error?.details ?? "") : "" };
    };
    // Defeito fora do lote, medido de passagem: "Deixe em branco para manter a atual".
    const semSenha = await salvar();
    medir("tronco (a, defeito fora do lote): salvar a tela sem senha nova deveria manter a senha gravada e responder 200", 200, semSenha.status);
    if (semSenha.status !== 200) {
      console.log("detalhe da recusa ao salvar sem senha nova:", semSenha.detalhe.slice(0, 200));
      await print(p, "4a-0-trunk-salvar-sem-senha-nova-erro-500");
      await p.locator("[data-sonner-toast]").first().waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
    }
    // Com senha nova (fictícia, gerada aqui e nunca impressa), o salvamento passa.
    await p.locator("#password").fill(`ficticia-${randomBytes(8).toString("hex")}`);
    const comSenha = await salvar();
    await p.locator("pre").first().waitFor({ timeout: 15000 }).catch(() => {});
    medir("tronco (a): salvar pela tela com senha nova responde 200 e o tronco segue desligado", [200, false], [comSenha.status, (await exigir(svc.from("voip_trunk_settings").select("is_active").eq("organization_id", orgs.a).single(), "ativo")).is_active]);
    const bloco = ((await p.locator("pre").first().innerText().catch(() => "")) ?? "").trim();
    const gravadoDepois = (await exigir(svc.from("voip_trunk_settings").select("endpoint_name").eq("organization_id", orgs.a).single(), "tronco depois")).endpoint_name;
    medir("tronco (a): a tela de Trunk SIP mostra no bloco do pjsip.conf o mesmo nome gravado (o derivado)", [true, true, true], [bloco.startsWith(`[${gravadoDepois}]`), bloco.includes(`outbound_auth=${gravadoDepois}-auth`), gravadoDepois === DERIVADO]);
    // A senha fictícia aparece no bloco: some da imagem antes do print.
    await p.locator("pre").first().evaluate((el) => { el.textContent = el.textContent.replace(/^(password=).*$/gm, "$1(oculta na prova)"); });
    await p.locator("pre").first().scrollIntoViewIfNeeded().catch(() => {});
    await print(p, "4a-trunk-sip-nome-derivado");
    await ctx.close();
    naoProvado.push("tronco (a): o roteiro esperava que o banco gravasse o derivado no lugar do nome enviado; o gatilho da 9957 RECUSA (42501) o nome diferente, e só a correção dos dados antigos (update da migration) troca para o derivado. Medido o comportamento do código");
  }

  // ───────────────────────── 4b. Batida manual do relógio ─────────────────────────
  if (rodar("4b")) {
    const { ctx, p } = await logado("dona");
    const r = await api(p, "POST", "/api/v1/system/relogio/tick");
    medir("relógio (b): a batida manual com a sessão da admin de A (sem o segredo interno) é recusada com 403", [403, "forbidden"], [r.status, r.code]);
    await ctx.close();
    const aud = await svc.from("api_audit_log").select("id", { count: "exact", head: true }).eq("actor_user_id", ids.dona).like("action", "%relogio%");
    medir("relógio (b): nenhuma linha de auditoria de batida da dona", 0, aud.error ? `erro: ${aud.error.message}` : aud.count);
  }

  // Rastros de IA e envio nas empresas de prova, antes de apagar.
  const llm = await svc.from("llm_calls").select("id", { count: "exact", head: true }).eq("organization_id", orgs.a);
  resumo = {
    ...(resumo ?? {}),
    mensagens: await contar("messages", { organization_id: orgs.a }),
    saida: await contar("messages", { organization_id: orgs.a, direction: "outbound" }),
    chamadasDeIa: llm.error ? `erro: ${llm.error.message}` : llm.count,
    automacoesA: await contar("automation_rules", { organization_id: orgs.a }),
  };
  medir("envio e IA: nenhuma mensagem de saída e nenhuma chamada de IA na empresa A", [0, 0], [resumo.saida, resumo.chamadasDeIa]);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const devolucao = await devolverInstalacao();
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p46.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p46-%")).data?.length ?? null;
  const restamTokens = (await svc.from("api_tokens").select("id").like("prefix", "dsk_p46_%")).data?.length ?? null;
  const restamAdmins = ids.plataforma ? (await svc.from("platform_admins").select("user_id").eq("user_id", ids.plataforma)).data?.length ?? null : 0;
  const redeFim = await svc.from("platform_config").select("chave").eq("chave", CHAVE_REDE).maybeSingle();
  const moduloFim = await svc.from("platform_config").select("valor").eq("chave", CHAVE_MODULO).maybeSingle();
  const restamObjetos = orgs.a ? ((await svc.storage.from(BUCKET).list(`${orgs.a}/avatars`)).data?.length ?? 0) + ((await svc.storage.from(BUCKET).list(`${orgs.b}/avatars`)).data?.length ?? 0) : 0;
  const restam = restamContas + (restamOrgs ?? 0) + (restamTokens ?? 0) + (restamAdmins ?? 0) + (redeFim.data ? 1 : 0) + restamObjetos;
  const saidaNoFim = await contarSaidaTotal();
  const ligacoesNoFim = await contarLigacoesTotal();
  const { count: saidaNaJanela } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio).eq("direction", "outbound");
  const { count: ligacoesNaJanela } = await svc.from("voice_calls").select("id", { count: "exact", head: true }).gte("created_at", inicio);
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, imagem: "5422d03", passos, naoProvado, prints, errosJs, respostas5xx, falhaGeral, resumoDaEmpresaA: resumo, saidaNoBancoNoComeco: saidaNoComeco, saidaNoBancoNoFim: saidaNoFim, saidaNaJanela: saidaNaJanela ?? null, ligacoesNoComeco, ligacoesNoFim, ligacoesNaJanela: ligacoesNaJanela ?? null, moduloBancoExternoNoFim: moduloFim.data?.valor ?? null, chaveRedePrivadaNoFim: redeFim.data ? "presente" : "ausente", restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs}, tokens ${restamTokens}, admins ${restamAdmins}, chave da rede ${redeFim.data ? 1 : 0}, objetos ${restamObjetos})`);
  console.log("empresa A (apagada na limpeza):", JSON.stringify(resumo));
  console.log("mensagens de saída no banco inteiro: começo", saidaNoComeco, "fim", saidaNoFim, "| criadas na janela:", saidaNaJanela ?? null);
  console.log("ligações no banco inteiro: começo", JSON.stringify(ligacoesNoComeco), "fim", JSON.stringify(ligacoesNoFim), "| criadas na janela:", ligacoesNaJanela ?? null);
  console.log("instalação no fim: módulo de banco externo", moduloFim.data?.valor ?? null, "| chave da rede privada", redeFim.data ? "presente" : "ausente", "| devolução:", JSON.stringify(devolucao));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 600));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("não provado:", JSON.stringify(naoProvado));
}
