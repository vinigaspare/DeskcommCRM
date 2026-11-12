#!/usr/bin/env node
// Prova no ar do lote 4 de segurança no crm-teste (imagem ddbe6bf, migrations 9958 a 9961):
// credenciais da sessão, trabalho do servidor, contato pessoal e LGPD, portões.
// Empresas p48-* e contas p48.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem sai,
// nenhuma ligação, nenhuma campanha, nenhuma sessão WAHA, nenhum e-mail, nenhum provedor externo.
// Segredos só em memória: nada aqui imprime chave, senha, token, segredo ou cookie.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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

function doServidor(arquivo) {
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo cat /opt/stack/crm-teste/${arquivo}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return Object.fromEntries(
    txt
      .split("\n")
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
  );
}
const maestro = doServidor(".env.maestro");
const segredos = doServidor(".env.segredos");
const URL_SB = maestro.NEXT_PUBLIC_SUPABASE_URL;
const ANON = maestro.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? segredos.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) throw new Error("chave anon não encontrada pelo nome");
const svc = createClient(URL_SB, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = {
  dona: "p48.dona@exemplo.test",
  gerente: "p48.gerente@exemplo.test",
  atendente: "p48.atendente@exemplo.test",
  leitor: "p48.leitor@exemplo.test",
  fora: "p48.fora@exemplo.test",
  donob: "p48.donob@exemplo.test",
  donoc: "p48.donoc@exemplo.test",
};
const NOMES = {
  dona: "Dona de Prova p48",
  gerente: "Gerente de Prova p48",
  atendente: "Atendente de Prova p48",
  leitor: "Leitor de Prova p48",
  fora: "Pessoa de Fora de Prova p48",
  donob: "Dona da Empresa B p48",
  donoc: "Dona da Empresa C p48",
};

const passos = [];
const naoProvado = [];
const prints = [];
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

// Objetos que esta prova sobe no Storage, para remover no fim.
const objetos = []; // { bucket, path }
const SLUG = "p48-";

async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const minhas = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const { data: marcadas } = await svc.from("organizations").select("id, slug").like("slug", `${SLUG}%`);
  const idsOrgs = (marcadas ?? []).map((o) => o.id);
  // Storage: o que esta rodada subiu, e o que uma rodada anterior deixou nas pastas das p48.
  for (const { bucket, path } of objetos.splice(0)) {
    const x = await svc.storage.from(bucket).remove([path]);
    r[`obj:${bucket}`] = (r[`obj:${bucket}`] ?? 0) + (x.error ? 0 : 1);
  }
  for (const org of idsOrgs) {
    for (const [bucket, pasta] of [["whatsapp-media", `${org}/avatars`], ["lgpd-exports", org], ["internal-media", `${org}/leads`]]) {
      const listaObj = await listarFundo(bucket, pasta);
      if (listaObj.length) r[`sobra:${bucket}`] = (await svc.storage.from(bucket).remove(listaObj)).error?.message ?? listaObj.length;
    }
    const q = await svc.from("storage_redaction_queue").delete().eq("organization_id", org).select("id");
    if (q.data?.length) r[`fila:${org.slice(0, 6)}`] = q.data.length;
    const tk = await svc.from("api_tokens").delete().eq("organization_id", org).select("id");
    if (tk.data?.length) r[`tokens:${org.slice(0, 6)}`] = tk.data.length;
  }
  for (const o of marcadas ?? []) r[`org:${o.slug.slice(0, 14)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  for (const u of minhas) {
    await svc.from("platform_admins").delete().eq("user_id", u.id);
    await svc.from("api_tokens").delete().eq("created_by", u.id);
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}
// Lista recursiva (dois níveis bastam: org/leads/<lead>/arquivo).
async function listarFundo(bucket, pasta) {
  const out = [];
  const { data } = await svc.storage.from(bucket).list(pasta, { limit: 100 });
  for (const it of data ?? []) {
    if (it.id) out.push(`${pasta}/${it.name}`);
    else out.push(...(await listarFundo(bucket, `${pasta}/${it.name}`)));
  }
  return out;
}

async function contagens() {
  const c = async (tabela, filtro) => {
    let q = svc.from(tabela).select("id", { count: "exact", head: true });
    if (filtro) q = filtro(q);
    const { count, error } = await q;
    return error ? `erro: ${error.message}` : count;
  };
  return {
    mensagensDeSaida: await c("messages", (q) => q.eq("direction", "outbound")),
    voice_calls: await c("voice_calls"),
    job_queue: await c("job_queue"),
    cron_jobs: await c("cron_jobs"),
  };
}
async function naJanela(desde) {
  const c = async (tabela, filtro) => {
    let q = svc.from(tabela).select("id", { count: "exact", head: true }).gte("created_at", desde);
    if (filtro) q = filtro(q);
    const { count, error } = await q;
    return error ? `erro: ${error.message}` : count;
  };
  return {
    mensagensDeSaida: await c("messages", (q) => q.eq("direction", "outbound")),
    voice_calls: await c("voice_calls"),
    job_queue: await c("job_queue"),
    cron_jobs: await c("cron_jobs"),
  };
}

const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));
const noComeco = await contagens();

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
const api = (p, metodo, rota, corpo) =>
  p.evaluate(async ([m, r, c]) => {
    const res = await fetch(r, { method: m, redirect: "manual", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: c ? JSON.stringify(c) : undefined });
    let j = null;
    try { j = await res.json(); } catch {}
    return { status: res.status, code: j?.error?.code ?? null, message: j?.error?.message ?? null, details: j?.error?.details ?? null, data: j?.data ?? null };
  }, [metodo, rota, corpo]);
async function comBearer(metodo, rota, token, corpo, extra = {}) {
  const res = await fetch(`${BASE}${rota}`, { method: metodo, redirect: "manual", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...extra }, body: corpo ? JSON.stringify(corpo) : undefined });
  if (res.status >= 500) respostas5xx.push(`${res.status} ${rota.split("?")[0]} (bearer)`);
  const txt = await res.text();
  let j = null;
  try { j = JSON.parse(txt); } catch {}
  return { status: res.status, code: j?.error?.code ?? null, mensagem: (j?.error?.message ?? "").slice(0, 120), data: j?.data ?? null, corpo: txt.slice(0, 200) };
}
async function sessaoRest(chave) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await exigir(c.auth.signInWithPassword({ email: CONTAS[chave], password: SENHA }), `sessão REST ${chave}`);
  return c;
}
async function escrita(p, recusa) {
  const { data, error } = await p;
  return { code: error?.code ?? null, recusa: recusa ? (error?.message ?? "").includes(recusa) : null, linhas: Array.isArray(data) ? data.length : data ? 1 : 0, msg: error ? String(error.message).slice(0, 90) : null };
}
const recusou = (m) => m.code === "42501" && m.linhas === 0;
const recusouComNome = (m) => m.code === "42501" && m.recusa === true;
const contar = async (tabela, filtro, sel = "id") => {
  let q = svc.from(tabela).select(sel, { count: "exact", head: true });
  for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`contar ${tabela}: ${error.message}`);
  return count;
};
const toast = async (p) => {
  await p.locator("[data-sonner-toast]").first().waitFor({ timeout: 15000 }).catch(() => {});
  return ((await p.locator("[data-sonner-toast]").first().innerText().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
};
const textoDaTela = async (p) => ((await p.locator("body").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
const hashDe = (v) => `\\x${createHash("sha256").update(v).digest("hex")}`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

const SO = (process.env.SO ?? "1a,1b,1c,1d,1e,2a,2b,3a,3b,3c,4c,4d,4e,4b,4a").split(",").map((s) => s.trim());
const rodar = (k) => SO.includes(k);
let falhaGeral = null;
const ids = {};
const orgs = {};
let resumo = null;
let tokIntegracao = null; // plaintext em memória, nunca impresso
let settingsAOriginal = null;
let politicaLigada = false;
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  const semPolitica = { ...(molde.settings ?? {}) };
  delete semPolitica.security;
  const novaOrg = async (letra, extra = {}) =>
    (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova p48 ${letra} ${SUFIXO}`, legal_name: `Empresa de prova p48 ${letra} ${SUFIXO}`, slug: `p48-${letra}-${SUFIXO}`, ...molde, settings: semPolitica, ...extra }).select("id").single(), `org ${letra}`)).id;
  orgs.a = await novaOrg("a");
  settingsAOriginal = (await exigir(svc.from("organizations").select("settings").eq("id", orgs.a).single(), "settings A")).settings;
  for (const [k, email] of Object.entries(CONTAS)) {
    ids[k] = (await exigir(svc.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: NOMES[k] } }), `conta ${k}`)).user.id;
  }
  const aceito = new Date(Date.now() - 3 * 3600e3).toISOString();
  const vinculo = (org, k, role) => exigir(svc.from("user_organizations").insert({ organization_id: org, user_id: ids[k], role, accepted_at: aceito, via_agencia: false }).select("id").single(), `vínculo ${k}`);
  await vinculo(orgs.a, "dona", "admin");
  await vinculo(orgs.a, "gerente", "manager");
  await vinculo(orgs.a, "atendente", "agent");
  ids.vinculoLeitor = (await vinculo(orgs.a, "leitor", "viewer")).id;

  medir(
    "preparo: a empresa A nasce sem agente de IA, sem automação, sem canal e sem política de MFA",
    [0, 0, 0, false],
    [await contar("ai_agents", { organization_id: orgs.a }), await contar("automation_rules", { organization_id: orgs.a }), await contar("channel_sessions", { organization_id: orgs.a }), Boolean(settingsAOriginal?.security?.mfa_required)],
  );

  // Canal do chat do site PARADO em A (não envia nada, não tem sessão no WAHA), como no lote 3.
  ids.canal1 = (await exigir(svc.from("channel_sessions").insert({
    organization_id: orgs.a, provider: "site", display_name: "Chat do site de prova p48", status: "STOPPED",
    webhook_secret_encrypted: await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: randomBytes(32).toString("hex") }), "cifra"),
    metadata: { ai_gate: "allowlist", ai_gate_mode: "pre_go_live", ai_test_phone_numbers: [] }, created_by: ids.dona,
  }).select("id").single(), "canal")).id;
  let pipe = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", orgs.a).limit(1), "funil"))[0]?.id;
  if (!pipe) pipe = (await exigir(svc.from("crm_pipelines").insert({ organization_id: orgs.a, name: "Funil de prova", slug: "prova" }).select("id").single(), "funil novo")).id;
  let etapa = (await exigir(svc.from("crm_stages").select("id").eq("pipeline_id", pipe).limit(1), "etapa"))[0]?.id;
  if (!etapa) etapa = (await exigir(svc.from("crm_stages").insert({ organization_id: orgs.a, pipeline_id: pipe, name: "Novo", slug: "novo", position: 1000 }).select("id").single(), "etapa nova")).id;
  ids.pipe = pipe;
  ids.etapa = etapa;
  // Contato comum de controle, com conversa e uma mensagem recebida.
  ids.contatoComum = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Contato comum de prova p48", phone_number: "+5511900004801", source: "manual" }).select("id").single(), "contato comum")).id;
  ids.convComum = String(await exigir(svc.rpc("fn_upsert_wa_conversation", { p_org: orgs.a, p_contact: ids.contatoComum, p_session: ids.canal1 }), "conversa comum"));
  await exigir(svc.from("conversations").update({ assigned_to_user_id: ids.dona, assigned_at: new Date().toISOString() }).eq("organization_id", orgs.a).eq("id", ids.convComum), "atribuição comum");
  await exigir(svc.from("messages").insert({ organization_id: orgs.a, conversation_id: ids.convComum, channel_session_id: ids.canal1, contact_id: ids.contatoComum, external_id: `p48-${randomBytes(6).toString("hex")}`, type: "text", direction: "inbound", status: "received", body: "Mensagem comum de prova p48" }), "mensagem comum");

  // ───────────────────────── 1a. Token de API ─────────────────────────
  if (rodar("1a")) {
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/settings/api-tokens");
    await p.getByRole("button", { name: "Criar token" }).click();
    await p.locator("#t-name").fill(`Token de prova p48 ${SUFIXO}`);
    for (const s of ["mcp:read", "mcp:write", "contacts:read"]) await p.locator(`button[aria-label^="${s} "]`).first().click();
    const [resp] = await Promise.all([
      p.waitForResponse((r) => r.url().includes("/api/v1/settings/api-tokens") && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
      p.getByRole("button", { name: "Criar", exact: true }).click(),
    ]);
    const j = resp ? await resp.json().catch(() => null) : null;
    tokIntegracao = j?.data?.plaintext ?? null;
    await p.locator("code").first().waitFor({ timeout: 15000 }).catch(() => {});
    // O valor some da imagem antes do print.
    await p.locator("code").first().evaluate((el) => { el.textContent = "dsk_•••••••• (valor oculto na prova)"; }).catch(() => {});
    const linha = await exigir(svc.from("api_tokens").select("id, tipo, user_id, created_by").eq("organization_id", orgs.a).eq("name", `Token de prova p48 ${SUFIXO}`).maybeSingle(), "token da tela");
    ids.tokenTela = linha?.id ?? null;
    medir("credenciais (1a, controle): pela tela de Tokens de API a dona cria um token de integração em nome próprio (201)", [201, true, "integracao", null, true], [resp?.status() ?? null, Boolean(tokIntegracao), linha?.tipo ?? null, linha?.user_id ?? null, linha?.created_by === ids.dona]);
    const naImagem = ((await p.locator("code").first().innerText().catch(() => "")) ?? "");
    const cods = await p.locator("code").allInnerTexts().catch(() => []);
    if (naImagem.startsWith("dsk_••") && !cods.some((x) => /dsk_[0-9a-f]{8}_/.test(x)) && !(await textoDaTela(p)).includes(tokIntegracao ?? "§§")) await print(p, "1a-token-de-integracao-criado-pela-tela-valor-oculto");
    else naoProvado.push("credenciais (1a): o print do token criado foi pulado porque o valor não pôde ser ocultado da imagem com certeza");
    await p.getByRole("button", { name: "Fechar" }).first().click().catch(() => {});
    await ctx.close();

    const rest = await sessaoRest("dona");
    const tokenRest = (extra) => ({ organization_id: orgs.a, created_by: ids.dona, name: `Token REST p48 ${randomBytes(2).toString("hex")}`, prefix: `dsk_p48_${randomBytes(3).toString("hex")}`, token_hash: hashDe(randomBytes(24).toString("hex")), scopes: ["contacts:read"], tipo: "integracao", ...extra });
    const alheioUso = await escrita(rest.from("api_tokens").insert(tokenRest({ tipo: "uso", user_id: ids.gerente, scopes: ["mcp:read", "mcp:write"] })).select("id"));
    medir("credenciais (1a): pela REST a dona não cria token de uso com user_id da gerente (42501)", "42501, nada gravado", alheioUso, recusou);
    const alheioInteg = await escrita(rest.from("api_tokens").insert(tokenRest({ user_id: ids.gerente })).select("id"));
    medir("credenciais (1a): nem token de integração com user_id de outra pessoa (42501)", "42501, nada gravado", alheioInteg, recusou);
    const emNomeDeOutra = await escrita(rest.from("api_tokens").insert(tokenRest({ created_by: ids.gerente })).select("id"));
    medir("credenciais (1a): nem token com created_by de outra pessoa (42501)", "42501, nada gravado", emNomeDeOutra, recusou);
    const proprio = await escrita(rest.from("api_tokens").insert(tokenRest({})).select("id"));
    medir("credenciais (1a, controle): pela REST a dona cria token de integração em nome próprio", { code: null, linhas: 1 }, { code: proprio.code, linhas: proprio.linhas });
    const doControle = (await exigir(svc.from("api_tokens").select("id, token_hash, user_id, tipo").eq("organization_id", orgs.a).like("prefix", "dsk_p48_%").limit(1).single(), "token de controle"));
    for (const [col, val] of [["token_hash", hashDe("outro valor p48")], ["user_id", ids.dona], ["tipo", "uso"]]) {
      const r = await escrita(rest.from("api_tokens").update({ [col]: val }).eq("id", doControle.id).select("id"));
      medir(`credenciais (1a): a sessão não troca ${col} de um token (42501)`, "42501", r, recusou);
    }
    const revoga = await escrita(rest.from("api_tokens").update({ revoked_at: new Date().toISOString(), revoked_by: ids.dona }).eq("id", doControle.id).select("id"));
    medir("credenciais (1a, controle): a sessão revoga o token (revoked_at e revoked_by)", { code: null, linhas: 1 }, { code: revoga.code, linhas: revoga.linhas });
    const desfaz = await escrita(rest.from("api_tokens").update({ revoked_at: null, revoked_by: null }).eq("id", doControle.id).select("id"));
    medir("credenciais (1a): desfazer a revogação é recusado (42501)", "42501", desfaz, recusou);
    const depois = await exigir(svc.from("api_tokens").select("token_hash, user_id, tipo, revoked_at").eq("id", doControle.id).single(), "token depois");
    medir("credenciais (1a): o token segue revogado, com o mesmo hash, sem dono de uso e como integração", [true, true, null, "integracao"], [depois.revoked_at !== null, depois.token_hash === doControle.token_hash, depois.user_id, depois.tipo]);
    medir("credenciais (1a): nenhum token com user_id da gerente nem created_by da gerente nasceu em A", [0, 0], [await contar("api_tokens", { organization_id: orgs.a, user_id: ids.gerente }), await contar("api_tokens", { organization_id: orgs.a, created_by: ids.gerente })]);
    await rest.auth.signOut({ scope: "local" }).catch(() => {});
  }

  // ───────────────────────── 1b. Token de uso com dono trocado ─────────────────────────
  if (rodar("1b")) {
    const plantar = async (userId) => {
      const prefix = `dsk_p48_${randomBytes(3).toString("hex")}`;
      const valor = `${prefix}_${randomBytes(32).toString("base64url")}`;
      await exigir(svc.from("api_tokens").insert({ organization_id: orgs.a, created_by: ids.dona, user_id: userId, tipo: "uso", name: `Uso p48 ${randomBytes(2).toString("hex")}`, prefix, token_hash: hashDe(valor), scopes: ["mcp:read", "mcp:write"], expires_at: new Date(Date.now() + 3600e3).toISOString() }), "token de uso");
      return valor;
    };
    const alheio = await plantar(ids.gerente);
    const legitimo = await plantar(ids.dona);
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "prova-p48", version: "1" } } };
    const acc = { Accept: "application/json, text/event-stream" };
    const rA = await comBearer("POST", "/api/mcp", alheio, init, acc);
    const msgA = (() => { try { return JSON.parse(rA.corpo).error?.message ?? ""; } catch { return ""; } })();
    medir("credenciais (1b): o MCP responde 401 ao token de uso cujo user_id (gerente) não é o created_by (dona), na inicialização", [401, true], [rA.status, /not issued by the person/i.test(msgA)]);
    const rL = await comBearer("POST", "/api/mcp", legitimo, init, acc);
    medir("credenciais (1b, controle): o token de uso legítimo da mesma dona passa da autenticação (200 na inicialização)", 200, rL.status);
  }

  // ───────────────────────── 1c. Vínculo com a empresa ─────────────────────────
  if (rodar("1c")) {
    const rest = await sessaoRest("dona");
    const ins = await escrita(rest.from("user_organizations").insert({ organization_id: orgs.a, user_id: ids.fora, role: "agent", accepted_at: new Date().toISOString() }).select("id"));
    medir("equipe (1c): pela REST a admin de A não inclui uma pessoa direto em user_organizations (42501)", "42501", ins, recusou);
    const outraOrg = (await exigir(svc.from("organizations").select("id").eq("id", BETA).single(), "outra org")).id;
    const trocaUser = await escrita(rest.from("user_organizations").update({ user_id: ids.fora }).eq("id", ids.vinculoLeitor).select("id"));
    medir("equipe (1c): a sessão não troca user_id de um vínculo (42501)", "42501", trocaUser, recusou);
    const trocaOrg = await escrita(rest.from("user_organizations").update({ organization_id: outraOrg }).eq("id", ids.vinculoLeitor).select("id"));
    medir("equipe (1c): a sessão não troca organization_id de um vínculo (42501)", "42501", trocaOrg, recusou);
    await rest.auth.signOut({ scope: "local" }).catch(() => {});
    const v = await exigir(svc.from("user_organizations").select("user_id, organization_id, role").eq("id", ids.vinculoLeitor).single(), "vínculo depois");
    medir("equipe (1c): o vínculo do leitor segue com a mesma pessoa e a mesma empresa; a pessoa de fora não entrou em A", [true, true, 0], [v.user_id === ids.leitor, v.organization_id === orgs.a, await contar("user_organizations", { organization_id: orgs.a, user_id: ids.fora })]);

    const { ctx, p } = await logado("dona");
    const [lista] = await Promise.all([
      p.waitForResponse((r) => r.url().includes("/api/v1/team") && r.request().method() === "GET", { timeout: 30000 }).catch(() => null),
      abrir(p, "/app/team"),
    ]);
    const gatilho = p.getByRole("combobox", { name: new RegExp(`Papel de ${NOMES.leitor}`) });
    await gatilho.waitFor({ timeout: 20000 }).catch(() => {});
    medir("equipe (1c, controle): a tela de Equipe carrega a lista com os membros p48", [true, true], [lista ? lista.status() < 400 : false, (await textoDaTela(p)).includes(NOMES.atendente)], (m) => m[0] && m[1]);
    await gatilho.click();
    const [patch] = await Promise.all([
      p.waitForResponse((r) => r.url().includes(`/api/v1/team/${ids.leitor}`) && r.request().method() === "PATCH", { timeout: 30000 }).catch(() => null),
      p.getByRole("option", { name: "Atendente", exact: true }).click(),
    ]);
    await p.waitForTimeout(1500);
    const papel = (await exigir(svc.from("user_organizations").select("role").eq("id", ids.vinculoLeitor).single(), "papel")).role;
    medir("equipe (1c, controle): pela tela a dona troca o papel do leitor para Atendente (200 e gravado)", [200, "agent"], [patch?.status() ?? null, papel]);
    await print(p, "1c-equipe-troca-de-papel-pela-tela");
    await ctx.close();
  }

  // ───────────────────────── 1d. Exportação do titular no Storage ─────────────────────────
  if (rodar("1d")) {
    const caminho = `${orgs.a}/p48-exportacao-${SUFIXO}.json`;
    const up = await svc.storage.from("lgpd-exports").upload(caminho, Buffer.from(JSON.stringify({ prova: "p48", ficticio: true })), { contentType: "application/json", upsert: true });
    if (!up.error) objetos.push({ bucket: "lgpd-exports", path: caminho });
    medir("lgpd-exports (1d, preparo): o service role sobe a exportação fictícia na pasta de A", null, up.error?.message ?? null);
    const restAt = await sessaoRest("atendente");
    const at = await restAt.storage.from("lgpd-exports").download(caminho);
    medir("lgpd-exports (1d): a atendente de A não lê a exportação pela sessão", "erro, sem conteúdo", { erro: Boolean(at.error), bytes: at.data ? at.data.size : 0 }, (m) => m.erro && m.bytes === 0);
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});
    const restDona = await sessaoRest("dona");
    const dn = await restDona.storage.from("lgpd-exports").download(caminho);
    medir("lgpd-exports (1d, controle): a admin de A lê a mesma exportação", { erro: false, temConteudo: true }, { erro: Boolean(dn.error), temConteudo: (dn.data?.size ?? 0) > 0 });
    await restDona.auth.signOut({ scope: "local" }).catch(() => {});
  }

  // ───────────────────────── 1e. Segredos do canal fora da leitura da sessão ─────────────────────────
  if (rodar("1e")) {
    const rest = await sessaoRest("dona");
    for (const col of ["webhook_path_token", "meta_webhook_override_uri", "webhook_secret_encrypted", "meta_token_encrypted", "zernio_token_encrypted", "datafy_token_encrypted", "email_password_encrypted", "instagram_token_encrypted"]) {
      const r = await rest.from("channel_sessions").select(col).eq("id", ids.canal1);
      medir(`canal (1e): a sessão da admin não lê ${col} (42501)`, "42501", { code: r.error?.code ?? null, linhas: r.data?.length ?? 0 }, (m) => m.code === "42501");
    }
    const todas = await rest.from("channel_sessions").select("*").eq("id", ids.canal1);
    medir("canal (1e): select=* em channel_sessions falha para a sessão (42501)", "42501", { code: todas.error?.code ?? null, linhas: todas.data?.length ?? 0 }, (m) => m.code === "42501");
    const doGancho = "id, provider, waha_session_name, display_name, phone_number, status, status_reason, last_health_check_at, last_status_change_at, daily_message_limit, is_warmup_complete, created_at, metadata";
    const ctl = await rest.from("channel_sessions").select(doGancho).eq("id", ids.canal1);
    medir("canal (1e, controle): as colunas que a rota da lista de canais lê seguem legíveis pela sessão", { erro: null, linhas: 1 }, { erro: ctl.error?.message ?? null, linhas: ctl.data?.length ?? 0 });
    await rest.auth.signOut({ scope: "local" }).catch(() => {});

    const { ctx, p } = await logado("dona");
    const [lista] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/channel-sessions" && r.request().method() === "GET", { timeout: 30000 }).catch(() => null),
      abrir(p, "/app/connections"),
    ]);
    const jl = lista ? await lista.json().catch(() => null) : null;
    const erroNaTela = await p.getByText("Não foi possível carregar seus números").count();
    const errosAntes = errosJs.length;
    medir("canal (1e): a tela de Conexões de A carrega a lista (200, com o canal de A) e não mostra o aviso de lista que falhou", [200, true, 0], [lista?.status() ?? null, (jl?.data ?? []).some((c) => c.id === ids.canal1), erroNaTela]);
    medir("canal (1e): nenhum erro de JS na tela de Conexões", 0, errosJs.filter((e) => e.includes("/app/connections")).length);
    await print(p, "1e-conexoes-carrega-sem-erro");
    void errosAntes;
    await ctx.close();
    naoProvado.push("canal (1e): a tela de Conexões não desenha o canal do chat do site (ele tem tela própria); um canal WhatsApp desenhado exigiria linha waha, meta_cloud, zernio ou datafy, e a verificação de saúde da tela e o cron channel-health chamariam o WAHA ou a Meta por ela. A lista foi provada pela resposta da rota que a tela chama (200 com o canal de A) e pelo select das colunas da rota na REST");
  }

  // ───────────────────────── 2a. emit_event com lista de permissão ─────────────────────────
  if (rodar("2a")) {
    const restAt = await sessaoRest("atendente");
    const ev = (tipo, kind, id) => restAt.rpc("emit_event", { p_event_type: tipo, p_entity_kind: kind, p_entity_id: id, p_payload: {}, p_metadata: {}, p_organization_id: orgs.a });
    const fora = await ev("lead.created", "lead", randomUUID());
    medir("trabalho (2a): pela REST a atendente emite lead.created (fora da lista) e recebe 42501 session_event_not_allowed", ["42501", true], [fora.error?.code ?? null, (fora.error?.message ?? "").includes("session_event_not_allowed")]);
    const abaixo = await ev("contact.tag_added", "contact", ids.contatoComum);
    medir("trabalho (2a): contact.tag_added (mínimo admin) emitido pela atendente também recusa com session_event_not_allowed", ["42501", true], [abaixo.error?.code ?? null, (abaixo.error?.message ?? "").includes("session_event_not_allowed")]);
    const ctl = await ev("user.profile_updated", "user", ids.atendente);
    const linha = ctl.data ? (await svc.from("event_log").select("event_type, status").eq("id", ctl.data).maybeSingle()).data : null;
    medir("trabalho (2a, controle): user.profile_updated (na lista, sem consumidor) passa e nasce como registro", [null, "user.profile_updated", "done"], [ctl.error?.code ?? null, linha?.event_type ?? null, linha?.status ?? null]);
    medir("trabalho (2a): nenhum lead.created nem contact.tag_added nasceu em A", 0, (await svc.from("event_log").select("id", { count: "exact", head: true }).eq("organization_id", orgs.a).in("event_type", ["lead.created", "contact.tag_added"])).count);
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});
  }

  // ───────────────────────── 2b. cron_jobs só pelo servidor ─────────────────────────
  if (rodar("2b")) {
    const rest = await sessaoRest("dona");
    const le = await rest.from("cron_jobs").select("id").eq("organization_id", orgs.a);
    medir("trabalho (2b, controle): a sessão da admin lê cron_jobs de A", { erro: null, linhas: 0 }, { erro: le.error?.message ?? null, linhas: le.data?.length ?? -1 });
    const ins = await escrita(rest.from("cron_jobs").insert({ organization_id: orgs.a, contact_id: ids.contatoComum, kind: "at", next_run_at: new Date(Date.now() + 30 * 86400e3).toISOString(), enabled: false, job_kind: "followup", payload: { prova: "p48" } }).select("id"));
    if (ins.linhas) await svc.from("cron_jobs").delete().eq("organization_id", orgs.a);
    medir("trabalho (2b): a sessão não grava em cron_jobs (42501)", "42501", ins, recusou);
    const upd = await escrita(rest.from("cron_jobs").update({ enabled: false }).eq("organization_id", orgs.a).select("id"));
    medir("trabalho (2b): a sessão não altera cron_jobs (42501)", "42501", upd, (m) => m.code === "42501");
    const del = await escrita(rest.from("cron_jobs").delete().eq("id", randomUUID()).select("id"));
    medir("trabalho (2b): a sessão não apaga cron_jobs (42501)", "42501", del, (m) => m.code === "42501");
    medir("trabalho (2b): nenhuma linha de cron_jobs em A", 0, await contar("cron_jobs", { organization_id: orgs.a }));
    await rest.auth.signOut({ scope: "local" }).catch(() => {});
    naoProvado.push("trabalho (2c): regras de conversão (fato_nao_confere) ficaram só na bancada: provar no ar exigiria uma regra de conversão ligada a uma conta de anúncio, e o consumidor mandaria o evento para a Meta");
  }

  // ───────────────────────── 3a. Contato pessoal fora da operação ─────────────────────────
  if (rodar("3a")) {
    ids.pessoal = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Contato pessoal de prova p48", phone_number: "+5511900004802", source: "manual", is_personal: true }).select("id").single(), "contato pessoal")).id;
    ids.convPessoal = String(await exigir(svc.rpc("fn_upsert_wa_conversation", { p_org: orgs.a, p_contact: ids.pessoal, p_session: ids.canal1 }), "conversa pessoal"));
    await exigir(svc.from("conversations").update({ assigned_to_user_id: ids.dona, assigned_at: new Date().toISOString() }).eq("organization_id", orgs.a).eq("id", ids.convPessoal), "atribuição pessoal");
    const CORPOS = ["Conteudo pessoal p48 numero um", "Conteudo pessoal p48 numero dois"];
    ids.msgsPessoal = [];
    for (const body of CORPOS) {
      ids.msgsPessoal.push((await exigir(svc.from("messages").insert({ organization_id: orgs.a, conversation_id: ids.convPessoal, channel_session_id: ids.canal1, contact_id: ids.pessoal, external_id: `p48-${randomBytes(6).toString("hex")}`, type: "text", direction: "inbound", status: "received", body }).select("id").single(), "mensagem pessoal")).id);
    }
    const NOTA = "Nota interna pessoal p48";
    await exigir(svc.from("conversation_notes").insert({ organization_id: orgs.a, conversation_id: ids.convPessoal, body: NOTA, created_by_user_id: ids.dona, created_by_name: NOMES.dona }), "nota");

    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/inbox");
    const abas = (await textoDaTela(p)).match(/Todas \d+|Minhas \d+/g);
    console.log("  (contadores das abas:", JSON.stringify(abas), ")");
    await p.getByRole("tab", { name: /^Todas/ }).first().click().catch(() => {});
    await p.getByText("Contato comum de prova p48").first().waitFor({ timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(3000);
    const tLista = await textoDaTela(p);
    medir("pessoal (3a): na caixa de entrada (aba Todas) a admin vê a conversa comum e não vê a do contato pessoal nem o conteúdo dela", [true, false, false], [tLista.includes("Contato comum de prova p48"), tLista.includes("Contato pessoal de prova p48"), CORPOS.some((c) => tLista.includes(c))]);
    await print(p, "3a-1-inbox-sem-a-conversa-do-contato-pessoal");
    await abrir(p, `/app/inbox/${ids.convPessoal}`);
    await p.waitForTimeout(2500);
    const tConv = await textoDaTela(p);
    medir("pessoal (3a): abrindo a conversa pessoal pela URL, o histórico não mostra mensagem nem nota", [false, false], [CORPOS.some((c) => tConv.includes(c)), tConv.includes(NOTA)]);
    medir("pessoal (3a): a tela diz que a conversa não foi encontrada (como hoje)", true, /Conversa não encontrada/.test(tConv));
    await print(p, "3a-2-conversa-pessoal-pela-url-sem-conteudo");
    const rotas = [
      ["GET", `/api/v1/conversations/${ids.convPessoal}/export?formato=pdf`, "export"],
      ["GET", `/api/v1/conversations/${ids.convPessoal}/notes`, "notas"],
      ["POST", `/api/v1/conversations/${ids.convPessoal}/drafts`, "rascunho (sessão)", { texto: "Rascunho de prova p48" }],
      ["GET", `/api/v1/messages/${ids.msgsPessoal[0]}/media`, "mídia da mensagem"],
      ["GET", `/api/v1/conversations/${ids.convPessoal}/copiloto`, "copiloto"],
      ["GET", `/api/v1/conversations/${ids.convPessoal}/draft-reply`, "sugestão de resposta (lista)"],
    ];
    for (const [m, r, nome, corpo] of rotas) {
      const x = await api(p, m, r, corpo);
      medir(`pessoal (3a): a rota de ${nome} responde 404 para a conversa do contato pessoal`, 404, x.status);
    }
    const notasComum = await api(p, "GET", `/api/v1/conversations/${ids.convComum}/notes`);
    const exportComum = await p.request.get(`${BASE}/api/v1/conversations/${ids.convComum}/export?formato=pdf`, { maxRedirects: 0 });
    medir("pessoal (3a, controle): para a conversa comum, notas e exportação respondem 200", [200, 200], [notasComum.status, exportComum.status()]);
    await ctx.close();
    if (tokIntegracao) {
      const rb = await comBearer("POST", `/api/v1/conversations/${ids.convPessoal}/drafts`, tokIntegracao, { texto: "Rascunho por integracao p48" }, { "Idempotency-Key": randomUUID() });
      medir("pessoal (3a): o rascunho por integração (Bearer dsk_, chave de serviço por trás) responde 404 para a conversa pessoal", 404, rb.status);
    } else naoProvado.push("pessoal (3a): sem o token de integração da 1a, o rascunho por Bearer não foi chamado");
    medir("pessoal (3a): nenhum rascunho sugerido nasceu na conversa pessoal", 0, (await svc.from("conversation_drafts").select("id", { count: "exact", head: true }).eq("conversation_id", ids.convPessoal)).count ?? "erro");
    const rest = await sessaoRest("dona");
    const m = await rest.from("messages").select("id").eq("conversation_id", ids.convPessoal);
    const n = await rest.from("conversation_notes").select("id").eq("conversation_id", ids.convPessoal);
    const c = await rest.from("conversations").select("id").eq("id", ids.convPessoal);
    const mc = await rest.from("messages").select("id").eq("conversation_id", ids.convComum);
    medir("pessoal (3a): pela REST, messages, conversation_notes e a conversa pessoal voltam vazias para a admin de A", [0, 0, 0], [m.data?.length ?? `erro ${m.error?.code}`, n.data?.length ?? `erro ${n.error?.code}`, c.data?.length ?? `erro ${c.error?.code}`]);
    medir("pessoal (3a, controle): a mesma sessão lê a mensagem da conversa comum", 1, mc.data?.length ?? `erro ${mc.error?.code}`);
    await rest.auth.signOut({ scope: "local" }).catch(() => {});
    medir("pessoal (3a): as duas mensagens e a nota seguem no banco (nada apagado)", [2, 1], [await contar("messages", { conversation_id: ids.convPessoal }), await contar("conversation_notes", { conversation_id: ids.convPessoal })]);
  }

  // ───────────────────────── 3b. Anonimizar pela ficha leva os arquivos ─────────────────────────
  if (rodar("3b") || rodar("3c")) {
    ids.titular = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Titular de prova p48", phone_number: "+5511900004803", source: "manual" }).select("id").single(), "titular")).id;
    const fotoPath = `${orgs.a}/avatars/${ids.titular}.jpg`;
    await exigir(svc.storage.from("whatsapp-media").upload(fotoPath, PNG, { contentType: "image/png", upsert: true }), "foto");
    objetos.push({ bucket: "whatsapp-media", path: fotoPath });
    await exigir(svc.from("contacts").update({ avatar_storage_path: fotoPath }).eq("id", ids.titular), "foto no contato");
    ids.leadTitular = (await exigir(svc.from("crm_leads").insert({ organization_id: orgs.a, pipeline_id: ids.pipe, stage_id: ids.etapa, title: "Negocio do titular p48", contact_id: ids.titular, owner_user_id: ids.dona }).select("id").single(), "negócio")).id;
    const anexoPath = `${orgs.a}/leads/${ids.leadTitular}/documento/p48-anexo-${SUFIXO}.pdf`;
    await exigir(svc.storage.from("internal-media").upload(anexoPath, PDF, { contentType: "application/pdf", upsert: true }), "anexo");
    objetos.push({ bucket: "internal-media", path: anexoPath });
    ids.anexo = (await exigir(svc.from("crm_lead_attachments").insert({ organization_id: orgs.a, lead_id: ids.leadTitular, field_key: "documento", file_name: `p48-anexo-${SUFIXO}.pdf`, file_size: PDF.length, mime_type: "application/pdf", storage_path: anexoPath, created_by: ids.dona }).select("id").single(), "linha do anexo")).id;
    ids.fotoPath = fotoPath;
    ids.anexoPath = anexoPath;
  }
  if (rodar("3b")) {
    const { ctx, p } = await logado("dona");
    const midiaDoAnexo = async () => (await p.request.get(`${BASE}/api/v1/leads/${ids.leadTitular}/attachments/${ids.anexo}/media`, { maxRedirects: 0 })).status();
    medir("LGPD (3b, controle): antes, a rota de mídia do anexo assina e redireciona (302)", 302, await midiaDoAnexo(), (s) => s === 302 || s === 307);
    await abrir(p, `/app/contacts/${ids.titular}`);
    await print(p, "3b-1-ficha-antes-de-anonimizar");
    await p.getByRole("button", { name: "Anonimizar contato" }).click();
    await p.locator("#anon-justif").fill("Prova p48 do lote 4: pedido ficticio de teste");
    await p.getByRole("button", { name: "Continuar" }).click();
    await p.locator("#anon-confirm").fill("ANONIMIZAR");
    const [resp] = await Promise.all([
      p.waitForResponse((r) => r.url().includes("/api/v1/lgpd/anonymize") && r.request().method() === "POST", { timeout: 60000 }).catch(() => null),
      p.getByRole("button", { name: "Anonimizar permanentemente" }).click(),
    ]);
    const j = resp ? await resp.json().catch(() => null) : null;
    const aviso = await toast(p);
    medir("LGPD (3b): a ficha anonimiza (200) e a tela confirma", [200, true], [resp?.status() ?? null, /anonimizado/i.test(aviso)]);
    await p.waitForTimeout(1500);
    await print(p, "3b-2-ficha-depois-de-anonimizar");
    const c = await exigir(svc.from("contacts").select("is_anonymized, avatar_storage_path, phone_number").eq("id", ids.titular).single(), "titular depois");
    const fila = await exigir(svc.from("storage_redaction_queue").select("bucket, object_path, status").eq("organization_id", orgs.a), "fila");
    const naFila = (b, path) => fila.find((f) => f.bucket === b && f.object_path === path) ?? null;
    medir("LGPD (3b): o contato ficou anonimizado, sem foto e sem telefone", [true, null, null], [c.is_anonymized, c.avatar_storage_path, c.phone_number]);
    medir("LGPD (3b): a foto está na storage_redaction_queue (whatsapp-media)", true, Boolean(naFila("whatsapp-media", ids.fotoPath)));
    medir("LGPD (3b): o anexo saiu do banco e está na fila de remoção do Storage (internal-media)", [0, true], [await contar("crm_lead_attachments", { lead_id: ids.leadTitular }), Boolean(naFila("internal-media", ids.anexoPath))]);
    console.log("  (resposta da anonimização, chaves:", JSON.stringify(Object.keys(j?.data ?? {})), "desfecho:", JSON.stringify(j?.data?.outcome ?? j?.data?.status ?? null), ")");
    medir("LGPD (3b): a rota de mídia do anexo responde 404 depois", 404, await midiaDoAnexo());
    const restante = (await listarFundo("internal-media", `${orgs.a}/leads`)).includes(ids.anexoPath);
    const fotoRestante = (await listarFundo("whatsapp-media", `${orgs.a}/avatars`)).includes(ids.fotoPath);
    console.log(`  (estado do Storage logo depois: anexo ${restante ? "ainda no bucket, na fila" : "já removido"}; foto ${fotoRestante ? "ainda no bucket, na fila" : "já removida"}; status na fila: ${JSON.stringify(fila.map((f) => f.status))})`);
    if (restante || fotoRestante) naoProvado.push("LGPD (3b): a remoção física da foto e do anexo é do dreno da storage_redaction_queue (cron diário, varre todas as empresas); não o acionei para não tocar na fila de outras empresas. Medido: as duas linhas estão na fila e os arquivos saíram do alcance do banco e da rota; os objetos foram removidos pela limpeza da prova");
    await ctx.close();
  }

  // ───────────────────────── 3c. Marca de apagamento barra a volta pela planilha ─────────────────────────
  if (rodar("3c")) {
    const anonimizado = (await exigir(svc.from("contacts").select("is_anonymized").eq("id", ids.titular).single(), "titular")).is_anonymized;
    if (!anonimizado) {
      // Sem a 3b, anonimiza pela RPC do servidor só para gravar a marca (o gatilho da 0750).
      await exigir(svc.from("contacts").update({ is_anonymized: true, phone_number: null, name: "Cliente Anonimizado p48", anonymized_at: new Date().toISOString() }).eq("id", ids.titular), "anonimização direta");
      naoProvado.push("LGPD (3c): sem a 3b nesta rodada, a marca nasceu de um update direto em is_anonymized pelo service role (o mesmo gatilho grava)");
    }
    const marcas = (await svc.from("lgpd_marcas_de_apagamento").select("id", { count: "exact", head: true }).eq("organization_id", orgs.a)).count;
    const apagado = await svc.rpc("fn_titular_apagado_a_pedido", { p_org: orgs.a, p_telefone: "+5511900004803", p_lid: null });
    medir("LGPD (3c, preparo): a anonimização pela ficha gravou a marca (gatilho trg_lgpd_guardar_marca_de_apagamento) e a pergunta do servidor reconhece o telefone", [1, true], [marcas, apagado.data]);
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/contacts");
    await p.getByRole("button", { name: "Importar CSV" }).click();
    const csv = "nome,telefone\nTitular de volta p48,+5511900004803\nContato novo da planilha p48,+5511900004804\n";
    await p.locator("#csv-file").setInputFiles({ name: "p48-contatos.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    const [resp] = await Promise.all([
      p.waitForResponse((r) => r.url().includes("/api/v1/contacts/import") && r.request().method() === "POST", { timeout: 60000 }).catch(() => null),
      p.getByRole("button", { name: "Importar", exact: true }).click(),
    ]);
    const j = resp ? await resp.json().catch(() => null) : null;
    await p.waitForTimeout(2000);
    await print(p, "3c-importacao-csv-titular-nao-volta");
    await ctx.close();
    const d = j?.data ?? {};
    medir("LGPD (3c): a importação lê 2 linhas, grava 1 e pula 1 pela marca de apagamento", [200, 2, 1, 1], [resp?.status() ?? null, d.total_linhas ?? null, d.imported ?? null, d.skipped_erased ?? 0]);
    const volta = await exigir(svc.from("contacts").select("id").eq("organization_id", orgs.a).like("phone_number", "%900004803"), "titular de volta");
    const novo = await exigir(svc.from("contacts").select("id").eq("organization_id", orgs.a).like("phone_number", "%900004804"), "contato novo");
    medir("LGPD (3c): o titular apagado não voltou e o contato novo entrou", [0, 1], [volta.length, novo.length]);
  }

  // ───────────────────────── 4c. QR do canal só para admin ─────────────────────────
  if (rodar("4c")) {
    const { ctx, p } = await logado("gerente");
    const qr = await p.request.get(`${BASE}/api/v1/channel-sessions/${ids.canal1}/qr`, { maxRedirects: 0 });
    const qrOnb = await p.request.get(`${BASE}/api/v1/onboarding/whatsapp/qr`, { maxRedirects: 0 });
    medir("portões (4c): a gerente de A pede o QR de um canal p48 e recebe 403 (requireRole admin antes de qualquer chamada ao WAHA)", 403, qr.status());
    medir("portões (4c): o QR do onboarding também responde 403 à gerente", 403, qrOnb.status());
    await ctx.close();
  }

  // ───────────────────────── 4d. Proposta do flywheel ─────────────────────────
  if (rodar("4d")) {
    ids.agente = (await exigir(svc.from("ai_agents").insert({ organization_id: orgs.a, name: "Agente de prova p48", system_prompt: "Prompt de prova p48, agente desligado.", is_active: false }).select("id").single(), "agente")).id;
    const ORIGINAL = "Texto original da proposta de prova p48";
    const TROCADO = "Texto trocado pelo servidor na prova p48";
    ids.proposta = (await exigir(svc.from("flywheel_distiller_proposals").insert({ organization_id: orgs.a, run_id: randomUUID(), dataset: "prova-p48", type: "org_memory_entry", target: "org_memory", content: ORIGINAL, evidence: { prova: "p48" } }).select("id").single(), "proposta")).id;
    for (const k of ["dona", "atendente"]) {
      const rest = await sessaoRest(k);
      const r = await escrita(rest.from("flywheel_distiller_proposals").update({ content: `alterado pela sessao ${k}` }).eq("id", ids.proposta).select("id"));
      medir(`portões (4d): pela REST a sessão de ${k} não altera o texto da proposta (42501)`, "42501", r, recusou);
      const le = await rest.from("flywheel_distiller_proposals").select("id").eq("id", ids.proposta);
      medir(`portões (4d, controle): a sessão de ${k} lê a proposta`, 1, le.data?.length ?? `erro ${le.error?.code}`);
      await rest.auth.signOut({ scope: "local" }).catch(() => {});
    }
    medir("portões (4d): o texto da proposta segue o original", ORIGINAL, (await exigir(svc.from("flywheel_distiller_proposals").select("content").eq("id", ids.proposta).single(), "proposta")).content);
    const { ctx, p } = await logado("dona");
    await abrir(p, `/app/ai/agents/${ids.agente}`);
    await p.getByRole("tab", { name: "Propostas" }).click();
    await p.getByText(ORIGINAL).first().waitFor({ timeout: 20000 }).catch(() => {});
    const naTela = await p.getByText(ORIGINAL).first().isVisible().catch(() => false);
    medir("portões (4d): a aba Propostas do agente mostra o texto original", true, naTela);
    await print(p, "4d-1-proposta-na-tela");
    await exigir(svc.from("flywheel_distiller_proposals").update({ content: TROCADO }).eq("id", ids.proposta), "troca pelo servidor");
    const botao = p.getByRole("button", { name: "Aplicar como memória da org" }).first();
    const [r409] = await Promise.all([
      p.waitForResponse((r) => r.url().includes(`/proposals/${ids.proposta}/apply`) && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
      botao.click(),
    ]);
    const j409 = r409 ? await r409.json().catch(() => null) : null;
    const aviso = await toast(p);
    medir("portões (4d): aplicar com o texto que a tela mostrou, depois da troca pelo servidor, responde 409 proposal_changed", [409, "proposal_changed"], [r409?.status() ?? null, j409?.error?.code ?? null]);
    medir("portões (4d): a tela mostra o motivo", "frase de texto mudou", aviso, (t) => /mudou/i.test(t));
    await print(p, "4d-2-aplicar-recusado-texto-mudou");
    medir("portões (4d): nada foi aplicado (sem memória e proposta pendente)", [0, null], [await contar("org_memory_entries", { organization_id: orgs.a }), (await exigir(svc.from("flywheel_distiller_proposals").select("applied_at").eq("id", ids.proposta).single(), "p")).applied_at]);
    await p.locator("[data-sonner-toast]").first().waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
    await abrir(p, `/app/ai/agents/${ids.agente}`);
    await p.getByRole("tab", { name: "Propostas" }).click();
    await p.getByText(TROCADO).first().waitFor({ timeout: 20000 }).catch(() => {});
    const [r200] = await Promise.all([
      p.waitForResponse((r) => r.url().includes(`/proposals/${ids.proposta}/apply`) && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
      p.getByRole("button", { name: "Aplicar como memória da org" }).first().click(),
    ]);
    await toast(p);
    const mem = await exigir(svc.from("org_memory_entries").select("body").eq("organization_id", orgs.a), "memória");
    medir("portões (4d, controle): com o texto atual a tela aplica (200) e a memória nasce com o texto atual", [200, 1, TROCADO], [r200?.status() ?? null, mem.length, mem[0]?.body ?? null]);
    await print(p, "4d-3-aplicada-com-o-texto-atual");
    await ctx.close();
  }

  // ───────────────────────── 4e. Canal da voz em UUID ─────────────────────────
  if (rodar("4e")) {
    const linha = (canal) => ({ organization_id: orgs.a, direction: "outbound", peer_phone: "+5511900004899", status: "ended", end_reason: "failed", ended_at: new Date().toISOString(), asterisk_channel_id: canal });
    const ruim = await svc.from("voice_calls").insert(linha("nao-e-uuid,System(prova)")).select("id");
    medir("voz (4e): gravar asterisk_channel_id que não é UUID é recusado pelo CHECK (23514 voice_calls_asterisk_channel_id_formato)", ["23514", true, 0], [ruim.error?.code ?? null, (ruim.error?.message ?? "").includes("voice_calls_asterisk_channel_id_formato"), ruim.data?.length ?? 0]);
    if (ruim.data?.length) await svc.from("voice_calls").delete().in("id", ruim.data.map((x) => x.id));
    const bom = await svc.from("voice_calls").insert(linha(randomUUID())).select("id");
    medir("voz (4e, controle): com UUID a linha (encerrada, nunca discada) grava", [null, 1], [bom.error?.message ?? null, bom.data?.length ?? 0]);
    if (bom.data?.length) {
      const apagou = await svc.from("voice_calls").delete().in("id", bom.data.map((x) => x.id)).select("id");
      medir("voz (4e): a linha de controle foi apagada na hora", 1, apagou.data?.length ?? 0);
    }
    let filtro = "";
    try {
      filtro = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "grep -n 'FILTER' /opt/stack/crm-teste/asterisk/extensions.conf || sudo grep -n 'FILTER' /opt/stack/crm-teste/asterisk/extensions.conf"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch (e) { filtro = ""; }
    const linhasFiltro = filtro.split("\n").filter(Boolean);
    medir("voz (4e): o asterisk/extensions.conf do checkout no servidor tem o FILTER no AudioSocket (só leitura)", true, linhasFiltro.length > 0);
    console.log("  extensions.conf:", JSON.stringify(linhasFiltro.map((l) => l.trim().slice(0, 140))));
  }

  // ───────────────────────── 4b. Onboarding com política que obriga ─────────────────────────
  if (rodar("4b")) {
    const politicaAdmin = { mfa_required: true, mfa_required_min_role: "admin", mfa_grace_days: 0, mfa_policy_changed_at: new Date(Date.now() - 2 * 86400e3).toISOString() };
    orgs.b = await novaOrg("b", { onboarded_at: null, settings: { ...semPolitica, security: politicaAdmin } });
    orgs.c = await novaOrg("c", { onboarded_at: null });
    await vinculo(orgs.b, "donob", "admin");
    await vinculo(orgs.c, "donoc", "admin");
    for (const [k, org, comPolitica] of [["donob", orgs.b, true], ["donoc", orgs.c, false]]) {
      const { ctx, p } = await logado(k);
      await abrir(p, "/onboarding");
      await p.getByText("Configure a verificação em duas etapas").first().waitFor({ timeout: comPolitica ? 20000 : 4000 }).catch(() => {});
      const gate = await p.getByText("Configure a verificação em duas etapas").first().isVisible().catch(() => false);
      const caminho = new URL(p.url()).pathname;
      if (comPolitica) {
        medir("portões (4b): a admin da empresa B (no onboarding, política obriga admin) abre /onboarding e vê primeiro o cadastro do fator", ["/onboarding", true], [caminho.startsWith("/onboarding") ? "/onboarding" : caminho, gate]);
        await print(p, "4b-1-onboarding-com-politica-mostra-o-cadastro-do-fator");
      } else {
        const wizard = (await textoDaTela(p)).includes(`Empresa de prova p48 c ${SUFIXO}`);
        medir("portões (4b, controle): a admin da empresa C (sem política) vê a primeira tela de sempre do onboarding, sem o cadastro", ["/onboarding", false, true], [caminho.startsWith("/onboarding") ? "/onboarding" : caminho, gate, wizard]);
        await print(p, "4b-2-onboarding-sem-politica-tela-de-sempre");
      }
      await ctx.close();
    }
    const fatores = [];
    for (const k of ["donob", "donoc"]) {
      const f = await svc.auth.admin.mfa.listFactors({ userId: ids[k] }).catch(() => null);
      fatores.push(f?.data?.factors?.length ?? 0);
    }
    medir("portões (4b): nenhum fator foi cadastrado", [0, 0], fatores);
  }

  // ───────────────────────── 4a. Política de cadastro nas rotas ─────────────────────────
  if (rodar("4a")) {
    const politica = { mfa_required: true, mfa_required_min_role: "agent", mfa_grace_days: 0, mfa_policy_changed_at: new Date(Date.now() - 2 * 86400e3).toISOString() };
    await exigir(svc.from("organizations").update({ settings: { ...(settingsAOriginal ?? {}), security: politica } }).eq("id", orgs.a), "liga política");
    politicaLigada = true;
    // O cache curto da resposta (lib/auth/cache-curto.ts) dura 30 s; o service role não o derruba.
    await new Promise((r) => setTimeout(r, 33000));
    const { ctx, p } = await logado("atendente");
    const r = await api(p, "GET", "/api/v1/conversations?limit=1");
    medir("portões (4a): com a política ligada (atendente, carência vencida), a rota de API com sessão responde 403 mfa_enrollment_required", [403, "mfa_enrollment_required"], [r.status, r.code]);
    medir("portões (4a): a resposta leva à tela de cadastro do fator", [true, "/app/settings/security"], [/Configurações › Segurança/.test(r.message ?? ""), r.details?.caminho ?? null]);
    await abrir(p, "/app");
    await p.getByText("Configure a verificação em duas etapas").first().waitFor({ timeout: 20000 }).catch(() => {});
    medir("portões (4a): na tela, a atendente vê o cadastro do fator", true, await p.getByText("Configure a verificação em duas etapas").first().isVisible().catch(() => false));
    await print(p, "4a-atendente-sem-fator-ve-o-cadastro");
    await ctx.close();
    if (tokIntegracao) {
      const b = await comBearer("GET", "/api/v1/contacts?limit=1", tokIntegracao);
      medir("portões (4a, controle): o token dsk_ de integração da empresa A segue funcionando numa rota de leitura com Bearer (200)", 200, b.status);
      if (b.status !== 200) console.log("  (recusa do Bearer:", b.status, b.code, b.mensagem, ")");
    } else naoProvado.push("portões (4a): sem o token de integração da 1a, o controle por Bearer não foi feito");
    await exigir(svc.from("organizations").update({ settings: settingsAOriginal }).eq("id", orgs.a), "desliga política");
    politicaLigada = false;
    const s = (await exigir(svc.from("organizations").select("settings").eq("id", orgs.a).single(), "settings depois")).settings;
    medir("portões (4a): a política de A foi desligada no fim (settings de volta ao original)", true, JSON.stringify(s) === JSON.stringify(settingsAOriginal));
  }

  // Rastros nas empresas de prova, antes de apagar.
  const emP48 = async (tabela, filtro) => {
    let total = 0;
    for (const org of Object.values(orgs).filter(Boolean)) {
      let q = svc.from(tabela).select("id", { count: "exact", head: true }).eq("organization_id", org);
      if (filtro) q = filtro(q);
      const { count, error } = await q;
      if (error) return `erro: ${error.message}`;
      total += count ?? 0;
    }
    return total;
  };
  resumo = {
    mensagensDeSaida: await emP48("messages", (q) => q.eq("direction", "outbound")),
    voice_calls: await emP48("voice_calls"),
    job_queue: await emP48("job_queue"),
    cron_jobs: await emP48("cron_jobs"),
    chamadasDeIa: await emP48("llm_calls"),
  };
  medir("envio e IA: nas empresas p48, nenhuma mensagem de saída, nenhuma ligação, nenhuma linha de cron_jobs e nenhuma chamada de IA", [0, 0, 0, 0], [resumo.mensagensDeSaida, resumo.voice_calls, resumo.cron_jobs, resumo.chamadasDeIa]);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  if (politicaLigada && orgs.a) await svc.from("organizations").update({ settings: settingsAOriginal }).eq("id", orgs.a);
  const idsOrgs = Object.values(orgs).filter(Boolean);
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p48.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p48-%")).data?.length ?? null;
  const restamTokens = (await svc.from("api_tokens").select("id").like("prefix", "dsk_p48_%")).data?.length ?? null;
  let restamObjetos = 0;
  let restamFila = 0;
  for (const org of idsOrgs) {
    for (const [bucket, pasta] of [["whatsapp-media", `${org}/avatars`], ["lgpd-exports", org], ["internal-media", `${org}/leads`]]) restamObjetos += (await listarFundo(bucket, pasta)).length;
    restamFila += (await svc.from("storage_redaction_queue").select("id", { count: "exact", head: true }).eq("organization_id", org)).count ?? 0;
  }
  const restam = restamContas + (restamOrgs ?? 0) + (restamTokens ?? 0) + restamObjetos + restamFila;
  const noFim = await contagens();
  const janela = await naJanela(inicio);
  const dif = Object.fromEntries(Object.keys(noComeco).map((k) => [k, typeof noFim[k] === "number" && typeof noComeco[k] === "number" ? noFim[k] - noComeco[k] : null]));
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, imagem: "ddbe6bf", passos, naoProvado, prints, errosJs, respostas5xx, falhaGeral, rastrosNasP48: resumo, contagensNoComeco: noComeco, contagensNoFim: noFim, diferenca: dif, criadasNaJanela: janela, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs}, tokens ${restamTokens}, objetos ${restamObjetos}, fila ${restamFila})`);
  console.log("rastros nas p48 (antes de apagar):", JSON.stringify(resumo));
  console.log("banco inteiro, começo:", JSON.stringify(noComeco), "| fim:", JSON.stringify(noFim), "| diferença:", JSON.stringify(dif), "| criadas na janela:", JSON.stringify(janela));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 700));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("não provado:", JSON.stringify(naoProvado));
}
