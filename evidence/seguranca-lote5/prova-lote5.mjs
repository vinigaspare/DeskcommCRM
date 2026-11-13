#!/usr/bin/env node
// Prova no ar do lote 5 de segurança no crm-teste (imagem e92fca2, migrations 9966, 9967 e 9969):
// autenticação, entrada pública, IA/MCP/tempo real, recursos compartilhados.
// Empresas p49-* e contas p49.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem sai,
// nenhuma ligação, nenhuma campanha nem prospecção, nenhuma sessão WAHA, nenhum e-mail, nenhum
// provedor externo. Segredos só em memória: nada aqui imprime chave, senha, token, segredo, cookie
// nem link de recuperação.
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// O ZIP grava a hora em horário local: com TZ fixo, o arquivo daqui sai igual ao do contêiner (UTC).
process.env.TZ = "UTC";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium, request: pwRequest } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");
const fflate = require("fflate");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });
const RASCUNHO = "/private/tmp/claude-501/-Users-viniciusgasparetto-Sites-crm-whatsapp-saas/83187c51-77c4-4e93-b3d0-8f5511843a95/scratchpad";
const SCRIPT_CONTEINER = join(RASCUNHO, "prova-lote5-conteiner.ts");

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

// Roda o script de prova dentro do contêiner do worker (código e ambiente da imagem no ar).
function noConteiner(modo, entrada) {
  const b64 = Buffer.from(JSON.stringify(entrada ?? {})).toString("base64");
  const remoto = `sudo docker exec -i -e P49_MODO=${modo} -e P49_ENTRADA=${b64} crm-teste-worker-1 sh -c 'cat > /app/.p49-prova.ts && cd /app && timeout 180 node --import tsx /app/.p49-prova.ts; rm -f /app/.p49-prova.ts'`;
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", remoto], { input: readFileSync(SCRIPT_CONTEINER), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 10 * 1024 * 1024 });
  const linha = saida.split("\n").find((l) => l.startsWith("P49JSON:"));
  return linha ? JSON.parse(linha.slice(8)) : { falha: "sem saída do contêiner" };
}

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SENHA_NOVA = `N${randomBytes(18).toString("base64url")}!7`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = {
  dona: "p49.dona@exemplo.test",
  atendente: "p49.atendente@exemplo.test",
  donob: "p49.donob@exemplo.test",
  alvo: "p49.alvo@exemplo.test",
  outro: "p49.outro@exemplo.test",
  senha: `p49.senha.${SUFIXO}@exemplo.test`,
  plataforma: "p49.plataforma@exemplo.test",
};
const NOMES = {
  dona: "Dona de Prova p49",
  atendente: "Atendente de Prova p49",
  donob: "Dona da Empresa B p49",
  alvo: "Conta Alvo de Prova p49",
  outro: "Outra Conta de Prova p49",
  senha: "Conta da Senha Errada p49",
  plataforma: "Admin da Plataforma de Prova p49",
};

const passos = [];
const naoProvado = [];
const prints = [];
const observacoes = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: esperado ${JSON.stringify(esperado)} | medido ${JSON.stringify(medido)}`);
}
async function exigir(p, onde) {
  const { data, error } = await p;
  if (error) throw new Error(`${onde}: ${error.message}`);
  return data;
}

const SLUG = "p49-";
async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const minhas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p49.") && u.email.endsWith("@exemplo.test"));
  const { data: marcadas } = await svc.from("organizations").select("id, slug").like("slug", `${SLUG}%`);
  for (const o of marcadas ?? []) {
    for (const t of ["scheduled_messages", "automation_rule_waits", "cron_jobs", "job_queue", "event_log", "api_tokens", "push_subscriptions", "email_dominios", "webhook_sources"]) {
      const x = await svc.from(t).delete().eq("organization_id", o.id).select("id");
      if (x.error) r[`${t}:${o.slug.slice(0, 10)}`] = x.error.message.slice(0, 60);
      else if (x.data?.length) r[`${t}:${o.slug.slice(0, 10)}`] = x.data.length;
    }
    r[`org:${o.slug.slice(0, 14)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  }
  for (const u of minhas) {
    await svc.from("push_subscriptions").delete().eq("user_id", u.id);
    await svc.from("platform_admins").delete().eq("user_id", u.id);
    await svc.from("api_tokens").delete().eq("created_by", u.id);
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}

const TABELAS_CONTADAS = ["voice_calls", "job_queue", "cron_jobs", "scheduled_messages"];
async function contagens(desde) {
  const c = async (tabela, filtro) => {
    let q = svc.from(tabela).select("id", { count: "exact", head: true });
    if (desde) q = q.gte("created_at", desde);
    if (filtro) q = filtro(q);
    const { count, error } = await q;
    return error ? `erro: ${error.message}` : count;
  };
  const r = { mensagensDeSaida: await c("messages", (q) => q.eq("direction", "outbound")) };
  for (const t of TABELAS_CONTADAS) r[t] = await c(t);
  return r;
}

const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));
const noComeco = await contagens();

const navegador = await chromium.launch();
const errosJs = [];
const respostas5xx = [];
async function contexto(chave) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo", acceptDownloads: true });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave} ${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
  p.on("response", (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 500 && !r.url().includes("/revalidate")) respostas5xx.push(`${r.status()} ${r.url().replace(BASE, "").split("?")[0]}`);
  });
  return { ctx, p };
}
async function logado(chave, senha = SENHA) {
  const { ctx, p } = await contexto(chave);
  await p.goto(`${BASE}/login`);
  await p.locator("#email").fill(CONTAS[chave]);
  await p.locator("#password").fill(senha);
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
async function sessaoRest(chave, senha = SENHA) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await exigir(c.auth.signInWithPassword({ email: CONTAS[chave], password: senha }), `sessão REST ${chave}`);
  return c;
}
const anonimo = () => createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const contar = async (tabela, filtro, sel = "id") => {
  let q = svc.from(tabela).select(sel, { count: "exact", head: true });
  for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`contar ${tabela}: ${error.message}`);
  return count;
};
const textoDaTela = async (p) => ((await p.locator("body").innerText().catch(() => "")) ?? "").replace(/\s+/g, " ");
const hashDe = (v) => `\\x${createHash("sha256").update(v).digest("hex")}`;
const hashEmail = (e) => createHash("sha256").update(e.trim().toLowerCase()).digest("hex");
const auditorias = async (acao, filtro = (q) => q) => {
  const { data, error } = await filtro(svc.from("api_audit_log").select("id, organization_id, actor_user_id, metadata").eq("action", acao).gte("created_at", inicio));
  if (error) throw new Error(`auditoria ${acao}: ${error.message}`);
  return data ?? [];
};
// A conta da sessão do navegador, lida do cookie em memória (só o e-mail sai daqui).
async function emailDaSessao(ctx) {
  const cs = (await ctx.cookies(BASE))
    .filter((c) => /^sb-[a-z0-9-]*auth(-token)?(\.\d+)?$/.test(c.name) && !/code-verifier/.test(c.name))
    .sort((a, b) => (Number(a.name.match(/\.(\d+)$/)?.[1] ?? -1)) - (Number(b.name.match(/\.(\d+)$/)?.[1] ?? -1)));
  if (!cs.length) return null;
  let v = cs.map((c) => c.value).join("");
  try {
    if (v.startsWith("base64-")) v = Buffer.from(v.slice(7), "base64").toString("utf8");
    const s = JSON.parse(decodeURIComponent(v));
    return JSON.parse(Buffer.from(s.access_token.split(".")[1], "base64url").toString("utf8")).email ?? null;
  } catch {
    return "ilegível";
  }
}
async function mcp(token, nome, args) {
  const res = await fetch(`${BASE}/api/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: nome, arguments: args } }),
  });
  if (res.status >= 500) respostas5xx.push(`${res.status} /api/mcp (bearer)`);
  const txt = await res.text();
  let j = null;
  const linha = txt.split("\n").find((l) => l.startsWith("data:"));
  try { j = JSON.parse(linha ? linha.slice(5) : txt); } catch {}
  const conteudo = j?.result?.content?.[0]?.text;
  let dados = null;
  try { dados = JSON.parse(conteudo); } catch { dados = conteudo ?? null; }
  return { status: res.status, erroRpc: j?.error?.message?.slice(0, 160) ?? null, isError: j?.result?.isError ?? null, dados };
}
function gerarXlsx(tipo) {
  const { zipSync, strToU8 } = fflate;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const wb = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Plan1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const wbrels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  const cel = (ref, v) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const linhas = [
    ["Empresa", "Nome", "Telefone", "Email"],
    ["Empresa Ficticia p49 Um", "Pessoa Ficticia Um", "+5511900004931", "p49.um@exemplo.test"],
    ["Empresa Ficticia p49 Dois", "Pessoa Ficticia Dois", "+5511900004932", "p49.dois@exemplo.test"],
  ];
  const rows = linhas.map((l, i) => `<row r="${i + 1}">${l.map((v, j) => cel(String.fromCharCode(65 + j) + (i + 1), v)).join("")}</row>`).join("");
  let sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
  let shared = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1"><si><t>x</t></si></sst>`;
  if (tipo === "bomba") {
    sheet = sheet.replace("</worksheet>", `<!--${"a".repeat(35 * 1024 * 1024)}--></worksheet>`);
    shared = shared.replace("</sst>", `<!--${"b".repeat(30 * 1024 * 1024)}--></sst>`);
  }
  if (tipo === "aberta") shared = shared.replace("</sst>", "<si><t>x</t>".repeat(400000) + "</sst>");
  if (tipo === "coluna") sheet = sheet.replace(`<c r="A2"`, `<c r="ZZZZZZZZZZ2"`);
  return zipSync(
    {
      "[Content_Types].xml": strToU8(ct),
      "_rels/.rels": strToU8(rels),
      "xl/workbook.xml": strToU8(wb),
      "xl/_rels/workbook.xml.rels": strToU8(wbrels),
      "xl/worksheets/sheet1.xml": strToU8(sheet),
      "xl/sharedStrings.xml": strToU8(shared),
    },
    { level: 9, mtime: new Date("2026-11-12T00:00:00Z") },
  );
}
// CSV com `;` e aspas: devolve as células já sem as aspas.
function lerCsv(txt) {
  const linhas = [];
  let linha = [], cel = "", aspas = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (aspas) {
      if (ch === '"' && txt[i + 1] === '"') { cel += '"'; i++; }
      else if (ch === '"') aspas = false;
      else cel += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === ";") { linha.push(cel); cel = ""; }
    else if (ch === "\n") { linha.push(cel); linhas.push(linha); linha = []; cel = ""; }
    else cel += ch;
  }
  linha.push(cel);
  linhas.push(linha);
  return linhas;
}

const SO = (process.env.SO ?? "1ab,1c,1d,1e,2ab,2c,2d,3a,3b,3c,3d,3e,4a,4b,4c,4d").split(",").map((s) => s.trim());
const rodar = (k) => SO.includes(k);
let falhaGeral = null;
const ids = {};
const orgs = {};
let resumo = null;
const tokens = {}; // plaintext em memória, nunca impresso
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  // Configuração VAZIA de propósito: o molde da Beta tem recuperação de lead, ligação pela IA e
  // modelo de IA ligados; nas p49 nada disso existe.
  const novaOrg = async (letra) =>
    (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova p49 ${letra} ${SUFIXO}`, legal_name: `Empresa de prova p49 ${letra} ${SUFIXO}`, slug: `p49-${letra}-${SUFIXO}`, status: molde.status, interface_settings: molde.interface_settings, onboarded_at: molde.onboarded_at ?? new Date().toISOString(), settings: {}, timezone: "America/Sao_Paulo" }).select("id").single(), `org ${letra}`)).id;
  orgs.a = await novaOrg("a");
  orgs.b = await novaOrg("b");
  for (const [k, email] of Object.entries(CONTAS)) {
    ids[k] = (await exigir(svc.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: NOMES[k] } }), `conta ${k}`)).user.id;
  }
  const aceito = new Date(Date.now() - 3 * 3600e3).toISOString();
  const vinculo = (org, k, role) => exigir(svc.from("user_organizations").insert({ organization_id: org, user_id: ids[k], role, accepted_at: aceito, via_agencia: false }).select("id").single(), `vínculo ${k}`);
  await vinculo(orgs.a, "dona", "admin");
  ids.vinculoAtendente = (await vinculo(orgs.a, "atendente", "agent")).id;
  await vinculo(orgs.a, "senha", "agent");
  await vinculo(orgs.b, "donob", "admin");
  await vinculo(orgs.b, "alvo", "agent");
  await vinculo(orgs.b, "outro", "agent");
  await vinculo(orgs.a, "plataforma", "viewer");
  await exigir(svc.from("platform_admins").insert({ user_id: ids.plataforma, scope: "full", mfa_required: false, granted_by: ids.dona, reason: "Prova p49 do lote 5, conta temporaria de teste" }), "admin da plataforma");

  for (const [letra, org] of Object.entries(orgs)) {
    medir(
      `preparo: a empresa ${letra.toUpperCase()} nasce sem agente de IA, sem automação, sem canal e com a configuração só com o modelo padrão da instalação (sem recuperação, ligação pela IA, nota, horário nem menu)`,
      [0, 0, 0, ["llm"]],
      [await contar("ai_agents", { organization_id: org }), await contar("automation_rules", { organization_id: org }), await contar("channel_sessions", { organization_id: org }), Object.keys((await exigir(svc.from("organizations").select("settings").eq("id", org).single(), "settings")).settings ?? {})],
      (m) => m[0] === 0 && m[1] === 0 && m[2] === 0 && m[3].every((k) => k === "llm"),
    );
  }
  // Canal do chat do site PARADO (não envia nada, não tem sessão no WAHA), como nos lotes 3 e 4.
  const canalSite = async (org, dono) => (await exigir(svc.from("channel_sessions").insert({
    organization_id: org, provider: "site", display_name: "Chat do site de prova p49", status: "STOPPED",
    webhook_secret_encrypted: await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: randomBytes(32).toString("hex") }), "cifra"),
    metadata: { ai_gate: "allowlist", ai_gate_mode: "pre_go_live", ai_test_phone_numbers: [] }, created_by: dono,
  }).select("id").single(), "canal")).id;
  ids.canalA = await canalSite(orgs.a, ids.dona);
  ids.canalB = await canalSite(orgs.b, ids.donob);
  let pipe = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", orgs.a).limit(1), "funil"))[0]?.id;
  if (!pipe) pipe = (await exigir(svc.from("crm_pipelines").insert({ organization_id: orgs.a, name: "Funil de prova", slug: "prova" }).select("id").single(), "funil novo")).id;
  let etapa = (await exigir(svc.from("crm_stages").select("id").eq("pipeline_id", pipe).limit(1), "etapa"))[0]?.id;
  if (!etapa) etapa = (await exigir(svc.from("crm_stages").insert({ organization_id: orgs.a, pipeline_id: pipe, name: "Novo", slug: "novo", position: 1000 }).select("id").single(), "etapa nova")).id;
  ids.pipe = pipe;
  ids.etapa = etapa;
  const novoContato = async (org, nome, fone) => (await exigir(svc.from("contacts").insert({ organization_id: org, name: nome, phone_number: fone, source: "manual" }).select("id").single(), `contato ${nome}`)).id;
  const conversaSite = async (org, contato, canal) => String(await exigir(svc.rpc("fn_upsert_wa_conversation", { p_org: org, p_contact: contato, p_session: canal }), "conversa"));
  const entradaPlantada = (org, conv, canal, contato, body) => exigir(svc.from("messages").insert({ organization_id: org, conversation_id: conv, channel_session_id: canal, contact_id: contato, external_id: `p49-${randomBytes(6).toString("hex")}`, type: "text", direction: "inbound", status: "received", body, sent_at: new Date().toISOString() }).select("id").single(), "mensagem de entrada");

  // ───────────────────────── 1a/1b. Link de acesso com o navegador conectado; push sai com a senha nova ─────────────────────────
  if (rodar("1ab")) {
    const endpoint = (k) => `https://push.exemplo.test/p49/${k}/${randomBytes(6).toString("hex")}`;
    for (const k of ["alvo", "outro"]) {
      await exigir(svc.from("push_subscriptions").insert({ organization_id: orgs.b, user_id: ids[k], endpoint: endpoint(k), p256dh: randomBytes(32).toString("base64url"), auth: randomBytes(16).toString("base64url") }), `push ${k}`);
    }
    medir("autenticação (15, preparo): inscrições de push ativas da conta alvo e da conta de controle, na empresa B", [1, 1], [await contar("push_subscriptions", { user_id: ids.alvo }), await contar("push_subscriptions", { user_id: ids.outro })]);
    const link = await exigir(svc.auth.admin.generateLink({ type: "recovery", email: CONTAS.alvo }), "link de recuperação");
    const tokenHash = link?.properties?.hashed_token;
    if (!tokenHash) throw new Error("generateLink não devolveu hashed_token");
    const linkDoApp = `${BASE}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;

    // (a) navegador conectado como a dona abre o link da conta alvo.
    const dona = await logado("dona");
    const antes = await emailDaSessao(dona.ctx);
    await dona.p.goto(linkDoApp, { timeout: 60000 });
    await dona.p.getByText("Você já está conectado").first().waitFor({ timeout: 20000 }).catch(() => {});
    const conta = (await dona.p.locator('[data-testid="conta-conectada"]').innerText().catch(() => "")).trim();
    medir("autenticação (11): com o navegador conectado como a dona, o link de recuperação de outra conta abre a tela que diz a conta conectada", [true, CONTAS.dona, "/login/continuar"], [await dona.p.getByText("Você já está conectado").first().isVisible().catch(() => false), conta, new URL(dona.p.url()).pathname]);
    medir("autenticação (11): a tela oferece Sair e não oferece Continuar", [true, 0], [await dona.p.getByRole("button", { name: "Sair", exact: true }).isVisible().catch(() => false), await dona.p.getByRole("button", { name: "Continuar", exact: true }).count()]);
    await print(dona.p, "1a-1-link-de-outra-conta-com-navegador-conectado");
    // O botão do formulário de mesma origem também não troca (POST direto, como o botão faria).
    const mesmo = await dona.p.request.post(`${BASE}/auth/confirm`, { form: { token_hash: tokenHash, type: "recovery" }, headers: { Origin: BASE, "Sec-Fetch-Site": "same-origin" }, maxRedirects: 0 });
    const destinoMesmo = new URL(mesmo.headers()["location"] ?? "/x", BASE).pathname;
    medir("autenticação (11): o POST de mesma origem com o navegador conectado volta para a confirmação (303) sem gastar o token", [303, "/login/continuar"], [mesmo.status(), destinoMesmo]);
    medir("autenticação (11): a sessão do navegador segue sendo a da dona", [CONTAS.dona, CONTAS.dona], [antes, await emailDaSessao(dona.ctx)]);
    // Formulário de outro site, sem sessão nenhuma.
    const limpo = await pwRequest.newContext();
    const fora = await limpo.post(`${BASE}/auth/confirm`, { form: { token_hash: tokenHash, type: "recovery" }, headers: { Origin: "https://exemplo.test", "Sec-Fetch-Site": "cross-site" }, maxRedirects: 0 });
    const cookiesFora = (fora.headersArray() ?? []).filter((h) => h.name.toLowerCase() === "set-cookie" && /auth-token/.test(h.value) && !/Max-Age=0/i.test(h.value)).length;
    medir("autenticação (11): POST de formulário de outra origem volta para a confirmação (303) e não grava sessão", [303, "/login/continuar", 0], [fora.status(), new URL(fora.headers()["location"] ?? "/x", BASE).pathname, cookiesFora]);
    await limpo.dispose();
    const rejeicoes = await auditorias("auth.email_link_rejected");
    medir("autenticação (11): a auditoria registra as duas recusas (navegador já conectado, com a dona como autora; e outra origem)", [1, 1], [rejeicoes.filter((x) => x.metadata?.reason === "navegador_ja_conectado" && x.actor_user_id === ids.dona).length, rejeicoes.filter((x) => x.metadata?.reason === "outra_origem").length], (m) => m[0] >= 1 && m[1] >= 1);

    // Controle: navegador limpo, o MESMO link (prova também que nada acima gastou o token).
    const limpoNav = await contexto("limpo");
    await limpoNav.p.goto(linkDoApp, { timeout: 60000 });
    await limpoNav.p.getByRole("button", { name: "Continuar", exact: true }).waitFor({ timeout: 20000 }).catch(() => {});
    medir("autenticação (11, controle): no navegador limpo o mesmo link mostra Confirmar acesso com o botão Continuar", [true, true], [await limpoNav.p.getByText("Confirmar acesso").first().isVisible().catch(() => false), await limpoNav.p.getByRole("button", { name: "Continuar", exact: true }).isVisible().catch(() => false)]);
    await print(limpoNav.p, "1a-2-navegador-limpo-confirmar-acesso");
    await Promise.all([limpoNav.p.waitForURL((u) => u.pathname.startsWith("/login/reset"), { timeout: 45000 }).catch(() => {}), limpoNav.p.getByRole("button", { name: "Continuar", exact: true }).click()]);
    medir("autenticação (11, controle): Continuar gasta o token e leva à tela de nova senha da conta alvo", ["/login/reset", CONTAS.alvo], [new URL(limpoNav.p.url()).pathname, await emailDaSessao(limpoNav.ctx)]);
    // (b) a conta alvo define a senha nova pela tela.
    await limpoNav.p.locator("#password").fill(SENHA_NOVA);
    await limpoNav.p.locator("#password_confirm").fill(SENHA_NOVA);
    await print(limpoNav.p, "1b-1-tela-de-nova-senha");
    await Promise.all([
      limpoNav.p.waitForURL((u) => u.pathname === "/login" && u.searchParams.get("reset") === "success", { timeout: 45000 }).catch(() => {}),
      limpoNav.p.getByRole("button", { name: "Definir nova senha" }).click(),
    ]);
    const urlFim = new URL(limpoNav.p.url());
    medir("autenticação (15): a senha nova é gravada pela tela e o navegador volta ao login com reset=success, sem sessão", ["/login", "success", null], [urlFim.pathname, urlFim.searchParams.get("reset"), await emailDaSessao(limpoNav.ctx)]);
    await print(limpoNav.p, "1b-2-senha-redefinida");
    await limpoNav.ctx.close();
    await new Promise((r) => setTimeout(r, 1500));
    medir("autenticação (15): depois da redefinição, a inscrição de push da conta alvo está desligada (apagada); a da conta de controle segue ativa", [0, 1], [await contar("push_subscriptions", { user_id: ids.alvo }), await contar("push_subscriptions", { user_id: ids.outro })]);
    const remocao = await auditorias("notification_prefs.push_subscription_removed", (q) => q.eq("organization_id", orgs.b).eq("actor_user_id", ids.alvo));
    medir("autenticação (15): a remoção ficou na auditoria da empresa B (escopo todos os aparelhos)", [1, "todos_os_aparelhos"], [remocao.length, remocao[0]?.metadata?.escopo ?? null]);
    const conclusao = await auditorias("auth.password_reset_completed", (q) => q.eq("actor_user_id", ids.alvo));
    medir("autenticação (15): auth.password_reset_completed da conta alvo gravado", 1, conclusao.length);
    // A sessão da dona continua de pé depois de tudo.
    await abrir(dona.p, "/app");
    medir("autenticação (11): no fim, o navegador da dona continua conectado como a dona e abre /app", [CONTAS.dona, true], [await emailDaSessao(dona.ctx), new URL(dona.p.url()).pathname.startsWith("/app")]);
    await dona.ctx.close();
  }

  // ───────────────────────── 1c. Senha errada pela tela ─────────────────────────
  if (rodar("1c")) {
    const { ctx, p } = await contexto("senha");
    await p.goto(`${BASE}/login`);
    const tentar = async (senha) => {
      await p.locator("#email").fill(CONTAS.senha);
      await p.locator("#password").fill(senha);
      await p.getByRole("button", { name: "Entrar", exact: true }).click();
      await p.locator('[role="alert"]').first().waitFor({ timeout: 20000 }).catch(() => {});
      await p.waitForTimeout(800);
      const t = ((await p.locator('[role="alert"]').first().innerText().catch(() => "")) ?? "").trim();
      return t;
    };
    const msgs = [];
    for (let i = 0; i < 5; i++) msgs.push(await tentar(`Errada${i}-${randomBytes(4).toString("hex")}`));
    medir("autenticação (22): cada senha errada pela tela mostra 'Email ou senha incorretos.'", Array(5).fill("Email ou senha incorretos."), msgs);
    await print(p, "1c-1-senha-errada");
    const certaBloqueada = await tentar(SENHA);
    const deNovo = await tentar(SENHA);
    medir("autenticação (22): depois de 5 falhas a conta fica barrada nesta origem, mesmo com a senha certa (as falhas contaram para o bloqueio)", ["Muitas tentativas. Aguarde alguns minutos.", "Muitas tentativas. Aguarde alguns minutos."], [certaBloqueada, deNovo]);
    await print(p, "1c-2-bloqueio-depois-das-falhas");
    await ctx.close();
    const h = hashEmail(CONTAS.senha);
    const falhas = (await auditorias("auth.login_failed")).filter((x) => x.metadata?.email_hash === h);
    medir("autenticação (22): 5 linhas auth.login_failed com classe credencial_recusada para a conta", [5, 5], [falhas.length, falhas.filter((x) => x.metadata?.classe === "credencial_recusada").length]);
    const barradas = (await auditorias("auth.login_rate_limited")).filter((x) => x.metadata?.email_hash === h);
    medir("autenticação (1): duas recusas por bloqueio na mesma janela gravam UMA linha de auditoria (a primeira)", 1, barradas.length);
    naoProvado.push("autenticação (22): o caso do provedor fora do ar (5xx ou rede, sem débito e com 'O login está fora do ar') não se provoca no ar sem derrubar o GoTrue da instalação; ficou na bancada (app/actions/auth/signInWithPassword-recusa.test.ts)");
  }

  // ───────────────────────── 1d. Retorno OAuth da Agenda Google ─────────────────────────
  if (rodar("1d")) {
    const { ctx, p } = await logado("atendente");
    const ida = await p.request.get(`${BASE}/api/v1/agenda/google/connect`, { maxRedirects: 0 });
    let estado = null;
    let hostDaIda = null;
    try {
      const u = new URL(ida.headers()["location"] ?? "");
      hostDaIda = u.host;
      estado = u.searchParams.get("state");
    } catch {}
    medir("autenticação (13, preparo): a atendente (agent) inicia a conexão da Agenda; a ida redireciona ao Google com um state assinado (não seguido)", [true, "accounts.google.com", true], [ida.status() >= 300 && ida.status() < 400, hostDaIda, Boolean(estado && estado.length > 20)]);
    const permitido = async () => (await svc.rpc("fn_callback_write_allowed", { p_org: orgs.a, p_actor: ids.atendente, p_session: null, p_papel_minimo: "agent", p_admin_da_plataforma: false })).data;
    medir("autenticação (13, controle): antes de rebaixar, fn_callback_write_allowed (service role) devolve verdadeiro para a atendente com papel mínimo agent", true, await permitido());
    await exigir(svc.from("user_organizations").update({ role: "viewer" }).eq("id", ids.vinculoAtendente), "rebaixa atendente");
    medir("autenticação (13): rebaixada a viewer, a mesma pergunta devolve falso", false, await permitido());
    if (estado) {
      const volta = await p.request.get(`${BASE}/api/v1/agenda/google/callback?state=${encodeURIComponent(estado)}&code=p49-codigo-ficticio`, { maxRedirects: 0 });
      const corpo = await volta.text();
      medir("autenticação (13): o retorno OAuth com o state válido de quem iniciou, agora viewer, é recusado (volta para /app/agenda com erro=retorno_nao_verificavel)", [200, true], [volta.status(), corpo.includes("erro=retorno_nao_verificavel")]);
      medir("autenticação (13): a recusa veio antes de gravar o nonce e antes da troca de código com o Google (nenhum nonce, nenhuma conexão, nenhuma auditoria de falha por vínculo ou state)", [0, 0, 0], [await contar("calendar_oauth_nonces", { organization_id: orgs.a }, "nonce"), await contar("calendar_connections", { organization_id: orgs.a }), (await auditorias("agenda.google.conexao_falhou", (q) => q.eq("organization_id", orgs.a))).length]);
      medir("autenticação (13): a ida ficou na auditoria (agenda.google.conexao_iniciada)", 1, (await auditorias("agenda.google.conexao_iniciada", (q) => q.eq("organization_id", orgs.a))).length);
    }
    await ctx.close();
    naoProvado.push("autenticação (13): o lado positivo do retorno (quem segue com o papel conecta) não foi chamado: passaria da guarda e trocaria o código com o Google, que é serviço externo. Controle feito pela própria função no banco (verdadeiro antes de rebaixar)");
  }

  // ───────────────────────── 1e. Funções da 9966 fora da REST ─────────────────────────
  if (rodar("1e")) {
    const sessao = await sessaoRest("dona");
    for (const [quem, c] of [["anon", anonimo()], ["authenticated", sessao]]) {
      const prov = await c.rpc("fn_provisionar_empresa_do_cadastro", { p_user: ids.dona, p_nome: "Empresa p49 alcance", p_slug_base: "p49-alcance", p_settings: {} });
      medir(`autenticação (14): fn_provisionar_empresa_do_cadastro não é alcançável por ${quem} pela REST (42501)`, "42501", prov.error?.code ?? `sem erro: ${JSON.stringify(prov.data)}`);
      const cb = await c.rpc("fn_callback_write_allowed", { p_org: orgs.a, p_actor: ids.dona, p_session: null, p_papel_minimo: "viewer", p_admin_da_plataforma: false });
      medir(`autenticação (13): fn_callback_write_allowed não é alcançável por ${quem} pela REST (42501)`, "42501", cb.error?.code ?? `sem erro: ${JSON.stringify(cb.data)}`);
    }
    await sessao.auth.signOut({ scope: "local" }).catch(() => {});
    medir("autenticação (14): nenhuma empresa nasceu das chamadas recusadas", 0, ((await svc.from("organizations").select("id").like("slug", "p49-alcance%")).data ?? []).length);
    naoProvado.push("autenticação (14): o cadastro aberto (provisionamento com trava e nome validado) ficou na bancada: a instalação é só por convite (SIGNUP_MODE=so_convite)");
  }

  // ───────────────────────── 2a/2b. Webhook de entrada: external_id por fonte e atribuição ─────────────────────────
  if (rodar("2ab")) {
    medir("entrada (26/27, preparo): a empresa A não tem automação nem agente que reaja a lead novo", [0, 0], [await contar("automation_rules", { organization_id: orgs.a }), await contar("ai_agents", { organization_id: orgs.a })]);
    const fonte = async (nome, comSegredo) => {
      const token = randomBytes(24).toString("hex");
      const segredo = comSegredo ? randomBytes(24).toString("hex") : null;
      const linha = { organization_id: orgs.a, name: nome, path_token: token, default_pipeline_id: ids.pipe, default_stage_id: ids.etapa, is_active: true, update_existing_lead_on_capture: true, created_by_user_id: ids.dona };
      if (segredo) linha.secret_encrypted = await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: segredo }), "cifra do segredo");
      const id = (await exigir(svc.from("webhook_sources").insert(linha).select("id").single(), `fonte ${nome}`)).id;
      return { id, token, segredo };
    };
    const s1 = await fonte("Fonte 1 de prova p49 (sem segredo)", false);
    const s2 = await fonte("Fonte 2 de prova p49 (sem segredo)", false);
    const s3 = await fonte("Fonte 3 de prova p49 (com segredo)", true);
    const enviar = async (f, corpo) => {
      const bruto = JSON.stringify(corpo);
      const headers = { "Content-Type": "application/json" };
      if (f.segredo) headers["x-deskcomm-signature"] = createHmac("sha256", f.segredo).update(bruto).digest("hex");
      const res = await fetch(`${BASE}/api/v1/webhooks/in/${f.token}`, { method: "POST", headers, body: bruto });
      if (res.status >= 500) respostas5xx.push(`${res.status} /api/v1/webhooks/in/[token]`);
      const j = await res.json().catch(() => null);
      return { status: res.status, lead: j?.data?.lead_id ?? null, code: j?.error?.code ?? null };
    };
    // Item 26.
    const EXT = `p49-ext-${SUFIXO}`;
    const r1 = await enviar(s1, { external_id: EXT, nome: "Negocio 26 p49 fonte um" });
    const r2 = await enviar(s2, { external_id: EXT, nome: "Negocio 26 p49 fonte dois" });
    medir("entrada (26): a mesma external_id mandada por duas fontes da mesma empresa cria dois negócios", [200, 200, true], [r1.status, r2.status, Boolean(r1.lead && r2.lead && r1.lead !== r2.lead)]);
    const r3 = await enviar(s1, { external_id: EXT, nome: "Negocio 26 p49 fonte um", cidade: "Campinas p49" });
    const leads26 = await exigir(svc.from("crm_leads").select("id, webhook_source_id, custom_fields").eq("organization_id", orgs.a).eq("external_id", EXT), "leads 26");
    const l1 = leads26.find((l) => l.id === r1.lead);
    const l2 = leads26.find((l) => l.id === r2.lead);
    medir("entrada (26): o segundo envio da fonte 1 atualiza o negócio dela (mesmo id, campo novo gravado) e não toca o da fonte 2", [r1.lead, 2, s1.id, s2.id, true, false], [r3.lead, leads26.length, l1?.webhook_source_id ?? null, l2?.webhook_source_id ?? null, JSON.stringify(l1?.custom_fields ?? {}).includes("Campinas p49"), JSON.stringify(l2?.custom_fields ?? {}).includes("Campinas p49")]);

    // Item 27.
    ids.existente = await novoContato(orgs.a, "Contato existente de prova p49", "+5511900004921");
    const meta = async (id) => (await exigir(svc.from("contacts").select("source, source_metadata").eq("id", id).single(), "contato")).source_metadata ?? {};
    const u1 = await enviar(s1, { nome: "Contato existente de prova p49", telefone: "+5511900004921", fbclid: `p49semassinatura${SUFIXO}` });
    const m1 = await meta(ids.existente);
    medir("entrada (27): envio SEM assinatura com o telefone de um contato que já existe não carimba atribuição de anúncio nele", [200, null, null], [u1.status, m1.ad_platform ?? null, m1.ad_source_id ?? null]);
    const u2 = await enviar(s3, { nome: "Contato existente de prova p49", telefone: "+5511900004921", fbclid: `p49comassinatura${SUFIXO}` });
    const m2 = await meta(ids.existente);
    medir("entrada (27): envio ASSINADO (fonte com segredo) carimba a atribuição no contato existente", [200, "meta_ads", `p49comassinatura${SUFIXO}`], [u2.status, m2.ad_platform ?? null, m2.ad_source_id ?? null]);
    const FORMULA = '=HYPERLINK("http://exemplo.test","x")';
    const u3 = await enviar(s1, { nome: "Contato novo de prova p49", telefone: "+5511900004922", fbclid: `p49contatonovo${SUFIXO}`, utm_source: "p49", utm_campaign: FORMULA });
    const novo = (await exigir(svc.from("contacts").select("id, source_metadata").eq("organization_id", orgs.a).like("phone_number", "%900004922"), "contato novo"))[0];
    ids.contatoNovo27 = novo?.id ?? null;
    medir("entrada (27, controle): contato NOVO criado por envio sem assinatura recebe a atribuição", [200, "meta_ads", `p49contatonovo${SUFIXO}`], [u3.status, novo?.source_metadata?.ad_platform ?? null, novo?.source_metadata?.ad_source_id ?? null]);
    naoProvado.push("entrada (24 e 25): a entrada por ligação (caller id do VoIP, worker de voz, Asterisk) e a reação do WhatsApp (webhook do WAHA com HMAC e linha de canal waha, que o cron de saúde de canal consultaria no WAHA) ficaram na bancada: as duas rotas dependem de serviço externo ou do WAHA");
  }

  // ───────────────────────── 2c. Domínio de e-mail pendente ─────────────────────────
  if (rodar("2c")) {
    const doms = [];
    for (let i = 1; i <= 3; i++) {
      doms.push((await exigir(svc.from("email_dominios").insert({ organization_id: orgs.a, dominio: `p49dom${i}-${SUFIXO}.exemplo.test`, resend_domain_id: `p49-falso-${randomBytes(4).toString("hex")}`, status: "pending", registros: [], created_by: ids.dona }).select("id, created_at").single(), `domínio ${i}`)));
    }
    const { ctx, p } = await logado("dona");
    const [lista] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/email/dominios" && r.request().method() === "GET", { timeout: 30000 }).catch(() => null),
      abrir(p, "/app/campaigns/settings"),
    ]);
    await p.getByText(`p49dom1-${SUFIXO}.exemplo.test`).first().scrollIntoViewIfNeeded().catch(() => {});
    const jl = lista ? await lista.json().catch(() => null) : null;
    const prazos = (jl?.data ?? []).map((d) => d.expira_em);
    const esperado = doms.map((d) => new Date(Date.parse(d.created_at) + 7 * 86400e3).toISOString());
    const t = await textoDaTela(p);
    medir("entrada (18): a tela de e-mail lista os 3 domínios pendentes com o prazo de 7 dias (Se o DNS não conferir até) e um botão Remover para cada", [200, esperado, 3, true], [lista?.status() ?? null, prazos, await p.getByRole("button", { name: "Remover", exact: true }).count(), (t.match(/Se o DNS não conferir até/g) ?? []).length >= 3], (m) => m[0] === 200 && JSON.stringify(m[1]) === JSON.stringify(esperado) && m[2] >= 3 && m[3]);
    await print(p, "2c-dominios-pendentes-com-prazo-e-remover");
    const quarto = await api(p, "POST", "/api/v1/email/dominios", { dominio: `p49dom4-${SUFIXO}.exemplo.test` });
    medir("entrada (18): o quarto domínio pendente é recusado pela rota (409 limite_de_pendentes), antes de qualquer chamada à Resend", [409, "email_dominio_invalido", "limite_de_pendentes"], [quarto.status, quarto.code, quarto.details?.motivo ?? null]);
    medir("entrada (18): seguem 3 domínios na empresa A e nenhum p49dom4", [3, 0], [await contar("email_dominios", { organization_id: orgs.a }), ((await svc.from("email_dominios").select("id").like("dominio", "p49dom4%")).data ?? []).length]);
    await ctx.close();
    naoProvado.push("entrada (18): o botão Remover não foi apertado: removerDominio chama a Resend (removerDominioNoResend) com o id do provedor, sempre, e a instalação tem RESEND_API_KEY configurada (conferida só pelo nome). A remoção e a expiração pelo cron ficaram na bancada");
  }

  // ───────────────────────── 2d. Planilha do relatório por campanha ─────────────────────────
  if (rodar("2d")) {
    if (!ids.contatoNovo27) naoProvado.push("entrada (2): sem o contato da 27, a linha com fórmula não existe");
    else {
      const { ctx, p } = await logado("dona");
      await abrir(p, "/app/ads/campanhas");
      const botao = p.getByRole("button", { name: "Baixar planilha" });
      await botao.waitFor({ timeout: 20000 }).catch(() => {});
      medir("entrada (2, preparo): a tela Resultado por campanha mostra a linha da campanha que veio do envio e o botão habilitado", [true, true], [(await textoDaTela(p)).includes("HYPERLINK"), await botao.isEnabled().catch(() => false)]);
      await print(p, "2d-resultado-por-campanha");
      const [download] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), botao.click()]);
      const caminho = join(SAIDA, "2d-relatorio-por-campanha.csv");
      await download.saveAs(caminho);
      const txt = readFileSync(caminho, "utf8").replace(/^﻿/, "");
      const celulas = lerCsv(txt).flat();
      const daFormula = celulas.filter((c) => c.includes("HYPERLINK"));
      medir("entrada (2): na planilha baixada pela tela a célula com fórmula sai como texto (começa com aspa simples) e nenhuma célula começa com =", [true, 0], [daFormula.length > 0 && daFormula.every((c) => c.startsWith("'=")), celulas.filter((c) => /^[=+@]/.test(c)).length]);
      console.log("  (célula lida:", JSON.stringify(daFormula[0] ?? null), ")");
      await ctx.close();
      naoProvado.push("entrada (2): a planilha das ligações da IA não foi baixada: a tela só tem linha com ligação real (voice_calls), e a regra é zero ligação");
    }
  }

  // ───────────────────────── Empresa B: agentes de prova (IA desligada) ─────────────────────────
  if (rodar("3a") || rodar("3b") || rodar("3c") || rodar("3d")) {
    ids.agenteA = (await exigir(svc.from("ai_agents").insert({ organization_id: orgs.b, name: "Agente A de prova p49", system_prompt: "Prompt de prova p49, agente desligado.", is_active: false }).select("id").single(), "agente A")).id;
    ids.agenteB = (await exigir(svc.from("ai_agents").insert({ organization_id: orgs.b, name: "Agente B de prova p49", system_prompt: "Prompt de prova p49, agente desligado.", is_active: false }).select("id").single(), "agente B")).id;
    medir("IA (preparo): os dois agentes da empresa B estão desligados", 0, await contar("ai_agents", { organization_id: orgs.b, is_active: true }));
    // Token como o runtime emite (lib/ai/runtime/mcp_token.ts), e um de integração com papel de gerente.
    const runId = randomUUID();
    tokens.agente = `dsk_run_${runId.slice(0, 8)}_${randomBytes(4).toString("hex")}_${randomBytes(32).toString("base64url")}`;
    await exigir(svc.from("api_tokens").insert({ organization_id: orgs.b, created_by: ids.donob, name: `agent-run:${runId}`, prefix: tokens.agente.split("_").slice(0, 4).join("_"), token_hash: hashDe(tokens.agente), scopes: ["mcp:read", "mcp:write", "actor:ai_agent", `agent_run:${runId}`, "role:ai_operator"], expires_at: new Date(Date.now() + 3600e3).toISOString() }), "token do agente");
    tokens.integracao = `dsk_p49_${randomBytes(3).toString("hex")}_${randomBytes(32).toString("base64url")}`;
    await exigir(svc.from("api_tokens").insert({ organization_id: orgs.b, created_by: ids.donob, name: `Integracao de prova p49 ${SUFIXO}`, prefix: tokens.integracao.split("_").slice(0, 3).join("_"), token_hash: hashDe(tokens.integracao), scopes: ["mcp:read", "mcp:write", "role:manager"], tipo: "integracao", expires_at: new Date(Date.now() + 3600e3).toISOString() }), "token de integração");
  }

  // ───────────────────────── 3a. Teto de retornos sem resposta ─────────────────────────
  if (rodar("3a")) {
    ids.contatoRetorno = await novoContato(orgs.b, "Contato do retorno p49", "+5511900004941");
    ids.convRetorno = await conversaSite(orgs.b, ids.contatoRetorno, ids.canalB);
    const marcar = (tok) => mcp(tok, "crm_schedule_followup", { contact_id: ids.contatoRetorno, in_hours: 24, reason: "Prova p49", promise: "Retorno de prova p49" });
    // "disparou": o que o cron faz depois do disparo (enabled=false, sem cancelamento).
    const disparar = () => exigir(svc.from("cron_jobs").update({ enabled: false }).eq("organization_id", orgs.b).eq("contact_id", ids.contatoRetorno).eq("enabled", true), "simula disparo");
    const res = [];
    for (let i = 0; i < 3; i++) {
      res.push(await marcar(tokens.agente));
      await disparar();
    }
    medir("IA (3): pelo MCP, com o token do agente (ator ai_agent), três retornos seguidos sem resposta do contato são marcados", [true, true, true], res.map((r) => r.dados?.agendado ?? r.erroRpc ?? r.status));
    const quarto = await marcar(tokens.agente);
    medir("IA (3): o quarto retorno seguido sem resposta é recusado com limite_de_retornos_sem_resposta e nada é gravado", [false, "limite_de_retornos_sem_resposta", 3], [quarto.dados?.agendado ?? null, quarto.dados?.motivo ?? quarto.erroRpc, await contar("cron_jobs", { organization_id: orgs.b, contact_id: ids.contatoRetorno })]);
    const naoAgente = await marcar(tokens.integracao);
    medir("IA (3): com a mesma contagem, quem não é o agente (token de integração, ator api_token) marca o retorno: a régua é só do agente", true, naoAgente.dados?.agendado ?? naoAgente.erroRpc ?? naoAgente.status);
    await disparar();
    await entradaPlantada(orgs.b, ids.convRetorno, ids.canalB, ids.contatoRetorno, "Resposta do contato de prova p49");
    await new Promise((r) => setTimeout(r, 1000));
    const depois = await marcar(tokens.agente);
    medir("IA (3): uma mensagem de entrada do contato zera a conta e o agente volta a marcar", true, depois.dados?.agendado ?? depois.dados?.motivo ?? depois.erroRpc);
    const jobs = await exigir(svc.from("cron_jobs").select("id, next_run_at, enabled").eq("organization_id", orgs.b).eq("contact_id", ids.contatoRetorno), "retornos");
    medir("IA (3): nenhum retorno vence antes de 23 horas (nada é disparado durante a prova)", true, jobs.every((j) => Date.parse(j.next_run_at) > Date.now() + 23 * 3600e3));
    const apagados = await exigir(svc.from("cron_jobs").delete().eq("organization_id", orgs.b).eq("contact_id", ids.contatoRetorno).select("id"), "apaga retornos");
    medir("IA (3): os 5 retornos de prova foram apagados na hora, antes de qualquer disparo", [5, 0], [apagados.length, await contar("cron_jobs", { organization_id: orgs.b })]);
    naoProvado.push("IA (3): só o lado da ferramenta (prova em par incompleta): o lado do agente gera o turno com o provedor de IA, que é serviço externo. A ferramenta foi chamada pela rota do MCP do ar com um token igual ao que o runtime emite (ator ai_agent)");
  }

  // ───────────────────────── 3b. Acervo de outro agente ─────────────────────────
  if (rodar("3b")) {
    const r = noConteiner("acervo", { org: orgs.b, agenteA: ids.agenteA, agenteB: ids.agenteB });
    if (r.falha) console.log("  (contêiner, acervo:", r.falha, ")");
    medir("IA (10): a ferramenta crm_search_knowledge, chamada com o contexto do motor (ator ai_agent com agent_id do agente A), pedindo o acervo do agente B devolve assistente_de_outro_agente", "assistente_de_outro_agente", r.outro?.erro ?? JSON.stringify(r.outro ?? r.falha ?? null).slice(0, 120));
    medir("IA (10, controle): o próprio acervo (com ou sem informar o id) passa da guarda e responde sem acervo publicado, sem chamar embeddings (a empresa não tem fonte de conhecimento)", [0, "assistente_sem_acervo_publicado", "assistente_sem_acervo_publicado"], [r.fontesDaEmpresa ?? null, r.proprio?.aviso ?? r.proprio?.erro ?? null, r.semArgumento?.aviso ?? r.semArgumento?.erro ?? null]);
    // Observação: pela rota HTTP do MCP um token com actor:ai_agent não carrega agent_id; os agentes não usam essa rota.
    const http = await mcp(tokens.agente, "crm_search_knowledge", { pergunta: "prova p49", quantidade: 3, assistente_id: ids.agenteB });
    observacoes.push(`IA (10): pela rota HTTP /api/mcp, com um token actor:ai_agent (sem agent_id no ator), o pedido do acervo do agente B devolveu ${JSON.stringify(http.dados?.erro ?? http.dados?.aviso ?? http.erroRpc ?? http.status)}. Os dois runtimes chamam a ferramenta em processo com agent_id (lib/agent-engine/edge/crm/mcp-tools.ts e lib/ai/runtime/agent.ts); o token efêmero não sai do processo`);
    naoProvado.push("IA (10): só o lado da ferramenta (prova em par incompleta): o lado do agente gera o turno com o provedor de IA. A ferramenta foi chamada dentro do contêiner do worker no ar, com o contexto que o motor monta");
  }

  // ───────────────────────── 3c. Ligar automação pelo MCP ─────────────────────────
  if (rodar("3c")) {
    ids.regra = (await exigir(svc.from("automation_rules").insert({ organization_id: orgs.b, name: "Regra de prova p49 sem ação", trigger_event: "p49.evento_que_nao_acontece", actions: [], is_active: false }).select("id").single(), "regra")).id;
    const liga = await mcp(tokens.integracao, "crm_set_automation_rule_active", { rule_id: ids.regra, is_active: true });
    medir("IA (12): pelo MCP (token dsk_ de integração, papel gerente) pedir para LIGAR a automação devolve ligar_so_pela_tela com o link da tela", ["ligar_so_pela_tela", `/app/webhooks/automacoes/${ids.regra}`], [liga.dados?.erro ?? liga.erroRpc ?? liga.status, liga.dados?.link ?? null]);
    medir("IA (12): a automação segue desligada", false, (await exigir(svc.from("automation_rules").select("is_active").eq("id", ids.regra).single(), "regra")).is_active);
    await exigir(svc.from("automation_rules").update({ is_active: true }).eq("id", ids.regra), "liga pelo servidor");
    const desliga = await mcp(tokens.integracao, "crm_set_automation_rule_active", { rule_id: ids.regra, is_active: false });
    medir("IA (12, controle): desligar uma automação ligada pelo MCP funciona", [false, false], [desliga.dados?.is_active ?? desliga.erroRpc ?? desliga.status, (await exigir(svc.from("automation_rules").select("is_active").eq("id", ids.regra).single(), "regra")).is_active]);
  }

  // ───────────────────────── 3d. Grupo: participante sem telefone no contexto do modelo ─────────────────────────
  if (rodar("3d")) {
    ids.contatoGrupo = (await exigir(svc.from("contacts").insert({ organization_id: orgs.b, name: "Grupo de prova p49", display_name: "Grupo de prova p49", kind: "whatsapp_group", source: "manual" }).select("id").single(), "contato do grupo")).id;
    ids.convGrupo = randomUUID();
    await exigir(svc.from("conversations").insert({ id: ids.convGrupo, organization_id: orgs.b, contact_id: ids.contatoGrupo, channel_session_id: ids.canalB, channel: "whatsapp", status: "open", is_group: true, group_chat_id: `${ids.convGrupo}@g.us` }), "conversa do grupo");
    const PARTICIPANTES = [
      { name: "Maria Participante p49", phone: "+5511900004911", lid: null },
      { name: null, phone: "+5511900004912", lid: null },
      { name: null, phone: "+5511900004913", lid: null },
    ];
    let seg = 90;
    for (const [i, rem] of [PARTICIPANTES[0], PARTICIPANTES[1], PARTICIPANTES[2], PARTICIPANTES[1]].entries()) {
      await exigir(svc.from("messages").insert({ organization_id: orgs.b, conversation_id: ids.convGrupo, channel_session_id: ids.canalB, contact_id: ids.contatoGrupo, external_id: `p49-g-${randomBytes(6).toString("hex")}`, type: "text", direction: "inbound", status: "received", body: `Mensagem ${i + 1} do grupo de prova p49`, sent_at: new Date(Date.now() - seg * 1000).toISOString(), metadata: { raw_type: "chat", group_sender: rem } }), "mensagem do grupo");
      seg -= 20;
    }
    const r = noConteiner("grupo", { org: orgs.b, contato: ids.contatoGrupo, conversa: ids.convGrupo, telefones: PARTICIPANTES.map((x) => x.phone) });
    if (r.falha || r.erro) console.log("  (contêiner, grupo:", r.falha ?? r.erro, ")");
    medir("IA (21): no contexto que vai ao modelo (getLeadContext + projetarContexto do código no ar), os participantes aparecem pelo nome ou como Participante N", ["Maria Participante p49", "Participante 2", "Participante 3", "Participante 2"], r.quemNaProjecao ?? r.falha ?? r.erro);
    medir("IA (21): nenhum telefone de participante aparece no contexto nem na projeção, e o remetente não tem a chave phone", [[], false], [r.telefonesNoTexto ?? null, r.chavePhoneNoContexto ?? null]);
    naoProvado.push("IA (21): só o lado do contexto (prova em par incompleta): o contexto foi montado pela função do código no ar, sem chamar o modelo, que é serviço externo");
  }

  // ───────────────────────── 3e. Painel da plataforma e tópicos públicos ─────────────────────────
  if (rodar("3e")) {
    const { ctx, p } = await logado("plataforma");
    const topicos = new Set();
    let alertas = 0;
    p.on("websocket", (ws) => {
      ws.on("framesent", (f) => {
        const s = typeof f.payload === "string" ? f.payload : "";
        if (s.includes("alerts-platform")) alertas++;
        const m = s.match(/"topic":"(realtime:[^"]+)"/);
        if (m && /phx_join/.test(s)) topicos.add(m[1].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "<id>"));
      });
    });
    const [kpis] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/admin/dashboard/kpis", { timeout: 30000 }).catch(() => null),
      abrir(p, "/admin/dashboard"),
    ]);
    await p.waitForTimeout(8000);
    medir("tempo real (16): o painel do admin da plataforma carrega pela tela (KPIs 200, sem erro de JS nesta tela)", [true, 200, 0], [new URL(p.url()).pathname.startsWith("/admin"), kpis?.status() ?? null, errosJs.filter((e) => e.includes("/admin")).length]);
    medir("tempo real (16): o painel não entra no canal alerts-platform (nenhum frame de assinatura com esse tópico)", 0, alertas);
    console.log("  (tópicos de tempo real assinados pelo painel:", JSON.stringify([...topicos]), ")");
    await print(p, "3e-painel-do-admin-da-plataforma");
    await ctx.close();
    const cod = noConteiner("codigo", {});
    medir("tempo real (17): no código do worker no ar o orquestrador da passagem não publica mais em org:<id>:queue (sem channel.send nem handoff_pending) e o hook do painel não existe", [true, false, false, false], [cod.orquestradorExiste ?? null, cod.orquestradorPublicaQueue ?? null, cod.hookDoPainelExiste ?? null, cod.painelAssinaAlerts ?? null]);
    let noApp = "";
    try {
      noApp = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo docker exec crm-teste-app-1 sh -c 'for t in alerts-platform handoff_pending; do n=$(grep -rl \"$t\" /app/.next/server /app/.next/static 2>/dev/null | wc -l); echo \"$t=$n\"; done'"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch {}
    const contagem = Object.fromEntries(noApp.trim().split("\n").filter(Boolean).map((l) => l.split("=")).map(([k, v]) => [k, Number(v)]));
    medir("tempo real (16/17): no build do app no ar nenhum arquivo cita alerts-platform nem handoff_pending", { "alerts-platform": 0, handoff_pending: 0 }, contagem);
    naoProvado.push("tempo real (17): a passagem não foi provocada no ar (o orquestrador avisa o contato, o que é envio); provado pelo código e pelo build no ar que nada publica no tópico, sem cliente Realtime escutando");
  }

  // ───────────────────────── 4a. Vez por empresa nas filas ─────────────────────────
  if (rodar("4a")) {
    const anonC = anonimo();
    const sessao = await sessaoRest("donob");
    const agoraMais = (min) => new Date(Date.now() + min * 60e3).toISOString();
    const alcance = [
      ["fn_lote_justo_de_agendadas", { p_agora: agoraMais(50), p_presa_desde: agoraMais(-10), p_limite: 1 }],
      ["fn_lote_justo_de_esperas", { p_agora: agoraMais(50), p_presa_desde: agoraMais(-10), p_limite: 1 }],
      ["fn_lote_justo_de_eventos", { p_tipos: ["p49.carga_de_prova"], p_agora: agoraMais(50), p_limite: 1 }],
    ];
    for (const [fn, args] of alcance) {
      for (const [quem, c] of [["anon", anonC], ["authenticated", sessao]]) {
        const r = await c.rpc(fn, args);
        medir(`recursos (8/9): ${fn} não é alcançável por ${quem} pela REST (42501)`, "42501", r.error?.code ?? `sem erro: ${JSON.stringify(r.data)?.slice(0, 60)}`);
      }
    }
    await sessao.auth.signOut({ scope: "local" }).catch(() => {});
    // As três só LEEM (stable, devolvem ids). Linhas das duas empresas p49 com horário no FUTURO:
    // a rodada real usa now() e não as alcança; a prova passa um "agora" de 50 min à frente.
    ids.contatoFilaA = await novoContato(orgs.a, "Contato da fila p49 A", "+5511900004951");
    ids.convFilaA = await conversaSite(orgs.a, ids.contatoFilaA, ids.canalA);
    ids.contatoFilaB = await novoContato(orgs.b, "Contato da fila p49 B", "+5511900004952");
    ids.convFilaB = await conversaSite(orgs.b, ids.contatoFilaB, ids.canalB);
    const regraA = (await exigir(svc.from("automation_rules").insert({ organization_id: orgs.a, name: "Regra de espera p49 A", trigger_event: "p49.evento_que_nao_acontece", actions: [], is_active: false }).select("id").single(), "regra A")).id;
    const regraB = ids.regra ?? (await exigir(svc.from("automation_rules").insert({ organization_id: orgs.b, name: "Regra de espera p49 B", trigger_event: "p49.evento_que_nao_acontece", actions: [], is_active: false }).select("id").single(), "regra B")).id;
    const plano = [["a", 30], ["a", 31], ["a", 32], ["b", 35], ["b", 36]];
    const deQuem = new Map();
    const agendadas = [], esperas = [], eventos = [];
    for (const [letra, min] of plano) {
      const org = orgs[letra];
      const conv = letra === "a" ? ids.convFilaA : ids.convFilaB;
      const ct = letra === "a" ? ids.contatoFilaA : ids.contatoFilaB;
      const s = (await exigir(svc.from("scheduled_messages").insert({ organization_id: org, conversation_id: conv, contact_id: ct, body: `Agendada de prova p49 ${letra}`, send_at: agoraMais(min), status: "pending", created_by: letra === "a" ? ids.dona : ids.donob }).select("id").single(), "agendada")).id;
      agendadas.push(s); deQuem.set(s, letra);
      const w = (await exigir(svc.from("automation_rule_waits").insert({ organization_id: org, rule_id: letra === "a" ? regraA : regraB, contact_id: ct, evento: { prova: "p49" }, acoes: [], caminho: "0", retomar_em: agoraMais(min), status: "pendente" }).select("id").single(), "espera")).id;
      esperas.push(w); deQuem.set(w, letra);
      const e = (await exigir(svc.from("event_log").insert({ organization_id: org, event_type: "p49.carga_de_prova", entity_kind: "prova", payload: {}, metadata: { prova: "p49" }, status: "pending", next_attempt_at: agoraMais(min) }).select("id").single(), "evento")).id;
      eventos.push(e); deQuem.set(e, letra);
      await new Promise((r) => setTimeout(r, 30));
    }
    const p49 = [orgs.a, orgs.b];
    const outrosAgendados = (await svc.from("scheduled_messages").select("id", { count: "exact", head: true }).eq("status", "pending").lte("send_at", agoraMais(50)).not("organization_id", "in", `(${p49.join(",")})`)).count;
    const ordem = (dados, meus) => (dados ?? []).map((x) => x.id ?? x).filter((id) => meus.includes(id)).map((id) => deQuem.get(id));
    const ag = await svc.rpc("fn_lote_justo_de_agendadas", { p_agora: agoraMais(50), p_presa_desde: agoraMais(-10), p_limite: 200 });
    const es = await svc.rpc("fn_lote_justo_de_esperas", { p_agora: agoraMais(50), p_presa_desde: agoraMais(-10), p_limite: 200 });
    const ev4 = await svc.rpc("fn_lote_justo_de_eventos", { p_tipos: ["p49.carga_de_prova"], p_agora: agoraMais(50), p_limite: 4 });
    console.log(`  (pendentes de outras empresas na janela das agendadas, só contagem: ${outrosAgendados})`);
    medir("recursos (8): fn_lote_justo_de_agendadas alterna as empresas (A, B, A, B, A) em vez da fila única (A, A, A, B, B)", ["a", "b", "a", "b", "a"], ag.error ? ag.error.message : ordem(ag.data, agendadas));
    medir("recursos (8): fn_lote_justo_de_esperas alterna as empresas", ["a", "b", "a", "b", "a"], es.error ? es.error.message : ordem(es.data, esperas));
    medir("recursos (9): fn_lote_justo_de_eventos com limite 4 dá a vez às duas empresas (A, B, A, B)", ["a", "b", "a", "b"], ev4.error ? ev4.error.message : ordem(ev4.data, eventos));
    const ap1 = await exigir(svc.from("scheduled_messages").delete().in("id", agendadas).select("id"), "apaga agendadas");
    const ap2 = await exigir(svc.from("automation_rule_waits").delete().in("id", esperas).select("id"), "apaga esperas");
    const ap3 = await exigir(svc.from("event_log").delete().in("id", eventos).select("id"), "apaga eventos");
    medir("recursos (8/9): as linhas de prova foram apagadas na hora, todas ainda pendentes (nenhuma tocada pela rodada real)", [5, 5, 5], [ap1.length, ap2.length, ap3.length]);
  }

  // ───────────────────────── 4b. Teto de emissão pela sessão ─────────────────────────
  if (rodar("4b")) {
    const futuro = new Date(Date.now() + 86400e3).toISOString();
    const carga = Array.from({ length: 1000 }, () => ({ organization_id: orgs.b, event_type: "p49.carga_de_prova", entity_kind: "prova", payload: {}, metadata: { emitido_pela_sessao: true, prova: "p49" }, status: "pending", next_attempt_at: futuro }));
    const ins = await svc.from("event_log").insert(carga).select("id");
    medir("recursos (emit_event, preparo): 1.000 eventos pendentes marcados como da sessão, de um tipo sem consumidor, com tentativa só amanhã", 1000, ins.data?.length ?? ins.error?.message);
    const sessao = await sessaoRest("donob");
    const emitir = () => sessao.rpc("emit_event", { p_event_type: "user.profile_updated", p_entity_kind: "user", p_entity_id: ids.donob, p_payload: {}, p_metadata: {}, p_organization_id: orgs.b });
    const recusa = await emitir();
    medir("recursos (emit_event): com 1.000 eventos da sessão pendentes no último minuto, a sessão recebe 42501 session_event_rate", ["42501", true], [recusa.error?.code ?? null, /session_event_rate/.test(recusa.error?.message ?? "")]);
    const apag = await exigir(svc.from("event_log").delete().eq("organization_id", orgs.b).eq("event_type", "p49.carga_de_prova").select("id"), "apaga carga");
    const passa = await emitir();
    const linha = passa.data ? (await svc.from("event_log").select("event_type, status").eq("id", passa.data).maybeSingle()).data : null;
    medir("recursos (emit_event, controle): sem a carga, a mesma chamada passa e o evento de registro nasce done", [1000, null, "done"], [apag.length, passa.error?.code ?? null, linha?.status ?? null]);
    await sessao.auth.signOut({ scope: "local" }).catch(() => {});
  }

  // ───────────────────────── 4c. XLSX ─────────────────────────
  if (rodar("4c")) {
    const locais = {};
    for (const tipo of ["valida", "bomba", "aberta", "coluna"]) {
      const b = gerarXlsx(tipo);
      writeFileSync(join(RASCUNHO, `p49-${tipo}.xlsx`), b);
      locais[tipo] = { sha256: createHash("sha256").update(b).digest("hex").slice(0, 16), bytes: b.byteLength };
    }
    const { ctx, p } = await logado("dona");
    const rotaImport = await p.request.post(`${BASE}/api/v1/imports`, { multipart: { file: { name: "p49-valida.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(gerarXlsx("valida")) } }, maxRedirects: 0 });
    medir("recursos (5/6, preparo): a rota de importação da tela responde 404 porque o módulo crm_b2b está desligado na instalação (não foi ligado)", 404, rotaImport.status());
    await abrir(p, "/app/imports");
    await print(p, "4c-importacoes-modulo-desligado");
    await ctx.close();
    const r = noConteiner("xlsx", {});
    medir("recursos (5/6): os arquivos gerados no contêiner são os mesmos do scratchpad (sha256)", [locais.valida.sha256, locais.bomba.sha256, locais.aberta.sha256, locais.coluna.sha256], [r.valida?.sha256, r.bomba?.sha256, r.aberta?.sha256, r.coluna?.sha256]);
    medir("recursos (5, controle): no código do ar, o XLSX pequeno e válido é lido (2 linhas, cabeçalho certo)", [true, 2, ["Empresa", "Nome", "Telefone", "Email"]], [r.valida?.ok, r.valida?.linhas, r.valida?.cabecalho]);
    medir("recursos (5): o XLSX de 68 KB cuja soma descomprimida passa de 60 MB (aba de 35 MB e textos de 30 MB, cada um abaixo do teto de 40 MB por entrada) é recusado com a mensagem da tela", [false, "Planilha grande demais para importar de uma vez."], [r.bomba?.ok, r.bomba?.erro]);
    medir("recursos (6): abertura <si> sem fechamento (400 mil vezes) é recusada rápido, sem a varredura quadrática", [false, "Não consegui ler o arquivo XLSX.", true], [r.aberta?.ok, r.aberta?.erro, (r.aberta?.ms ?? 1e9) < 3000]);
    medir("recursos (6): referência de coluna gigante (ZZZZZZZZZZ2) é recusada sem montar a linha", [false, "Não consegui ler o arquivo XLSX."], [r.coluna?.ok, r.coluna?.erro]);
    console.log("  (tempos no contêiner, ms:", JSON.stringify({ valida: r.valida?.ms, bomba: r.bomba?.ms, aberta: r.aberta?.ms, coluna: r.coluna?.ms }), ")");
    naoProvado.push("recursos (5/6): a importação pela tela não roda nesta instalação: MODULO_CRM_B2B está desligado (a rota responde 404) e ligá-lo mudaria a instalação inteira; a rota de prospecção usa o mesmo leitor, mas o controle criaria campanha de prospecção. O leitor do código no ar (parseImportFile) foi chamado dentro do contêiner do worker com os mesmos arquivos do scratchpad");
  }

  // ───────────────────────── 4d. Imagem do PDF da proposta ─────────────────────────
  if (rodar("4d")) {
    const icone = await fetch(`${BASE}/icon`);
    const bytesIcone = Buffer.from(await icone.arrayBuffer());
    medir("recursos (20, preparo): /icon do crm-teste é PNG público (200, image/png, assinatura PNG)", [200, "image/png", true], [icone.status, icone.headers.get("content-type"), bytesIcone.subarray(0, 4).toString("hex") === "89504e47"]);
    ids.contatoProposta = await novoContato(orgs.a, "Contato da proposta p49", "+5511900004961");
    const produto = async (nome, url) => (await exigir(svc.from("catalog_products").insert({ organization_id: orgs.a, codigo: `p49-${randomBytes(3).toString("hex")}`, nome, preco_cents: 1000, imagem_url: url }).select("id").single(), `produto ${nome}`)).id;
    const proposta = async (titulo, prod) => {
      // Um rascunho por negócio (crm_proposals_rascunho_unico_por_negocio_uidx): cada proposta no seu.
      const lead = (await exigir(svc.from("crm_leads").insert({ organization_id: orgs.a, pipeline_id: ids.pipe, stage_id: ids.etapa, title: `Negocio ${titulo}`, contact_id: ids.contatoProposta, owner_user_id: ids.dona }).select("id").single(), "negócio da proposta")).id;
      const id = (await exigir(svc.from("crm_proposals").insert({ organization_id: orgs.a, lead_id: lead, contact_id: ids.contatoProposta, titulo, template_slug: "site_institucional", template_version: 1, total_cents: 1000 }).select("id").single(), `proposta ${titulo}`)).id;
      await exigir(svc.from("crm_proposal_items").insert({ organization_id: orgs.a, proposal_id: id, product_id: prod, descricao: "Item de prova p49", quantidade: 1, preco_unitario_cents: 1000, position: 1000 }), "item");
      return id;
    };
    const privada = await proposta("Proposta p49 imagem interna", await produto("Produto p49 imagem interna", "http://127.0.0.1/x.png"));
    const publica = await proposta("Proposta p49 imagem publica", await produto("Produto p49 imagem publica", `${BASE}/icon`));
    const r = noConteiner("pdf", { org: orgs.a, propostas: { privada, publica } });
    if (r.falha) console.log("  (contêiner, pdf:", r.falha, ")");
    medir("recursos (20): o PDF da proposta (montarPdfDaProposta do código no ar, modo prévia, sem envio) com imagem em http://127.0.0.1/x.png sai sem imagem", [true, 0], [r.privada?.ok ?? r.privada?.motivo ?? null, r.privada?.imagens ?? null]);
    medir("recursos (20, controle): com o PNG público do próprio crm-teste o PDF sai com a imagem", [true, true], [r.publica?.ok ?? r.publica?.motivo ?? null, (r.publica?.imagens ?? 0) >= 1]);
    console.log("  (pdf:", JSON.stringify(r), ")");
    naoProvado.push("recursos (20): a prévia pela rota (/api/v1/proposals/[id]/previa) não roda nesta instalação: MODULO_PROPOSTAS está desligado (404). A mesma função que a rota chama foi executada dentro do contêiner do worker no ar");
  }
  naoProvado.push("IA (19): a conferência da prospecção fria é prova de bancada; no ar nada de prospecção");
  naoProvado.push("recursos (4): o teto de 1 MB do teste do provedor personalizado precisa de um servidor de prova público que devolva corpo grande; ficou na bancada");
  naoProvado.push("recursos (23): os crons de lembrete, devolução e rodízio mandam aviso; a vez por empresa nas varreduras ficou na bancada");
  naoProvado.push("entrada (7): já estava fechado antes do lote (data do e-mail); nada a provar no ar");

  // Rastros nas empresas de prova, antes de apagar.
  const emP49 = async (tabela, filtro) => {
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
    mensagensDeSaida: await emP49("messages", (q) => q.eq("direction", "outbound")),
    voice_calls: await emP49("voice_calls"),
    job_queue: await emP49("job_queue"),
    cron_jobs: await emP49("cron_jobs"),
    scheduled_messages: await emP49("scheduled_messages"),
    chamadasDeIa: await emP49("llm_calls"),
  };
  medir("envio e IA: nas empresas p49, nenhuma mensagem de saída, nenhuma ligação, nenhum cron_job, nenhuma agendada e nenhuma chamada de IA", [0, 0, 0, 0, 0], [resumo.mensagensDeSaida, resumo.voice_calls, resumo.cron_jobs, resumo.scheduled_messages, resumo.chamadasDeIa]);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const idsOrgs = Object.values(orgs).filter(Boolean);
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p49.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p49-%")).data?.length ?? null;
  const restamTokens = (await svc.from("api_tokens").select("id").or("prefix.like.dsk_p49_%,name.like.%p49%")).data?.length ?? null;
  const contasIds = Object.values(ids).filter((v) => typeof v === "string");
  const restamPush = (await svc.from("push_subscriptions").select("id").like("endpoint", "https://push.exemplo.test/p49/%")).data?.length ?? null;
  const restamAdmins = (await svc.from("platform_admins").select("user_id").in("user_id", [ids.plataforma ?? randomUUID()])).data?.length ?? null;
  const restamDominios = (await svc.from("email_dominios").select("id").like("dominio", "p49dom%")).data?.length ?? null;
  const restamEventos = (await svc.from("event_log").select("id", { count: "exact", head: true }).eq("event_type", "p49.carga_de_prova")).count ?? null;
  let restamPorOrg = 0;
  for (const org of idsOrgs) for (const t of ["messages", "contacts", "cron_jobs", "job_queue", "scheduled_messages", "webhook_sources"]) restamPorOrg += (await svc.from(t).select("id", { count: "exact", head: true }).eq("organization_id", org)).count ?? 0;
  void contasIds;
  const restam = restamContas + (restamOrgs ?? 0) + (restamTokens ?? 0) + (restamPush ?? 0) + (restamAdmins ?? 0) + (restamDominios ?? 0) + (restamEventos ?? 0) + restamPorOrg;
  const noFim = await contagens();
  const janela = await contagens(inicio);
  const dif = Object.fromEntries(Object.keys(noComeco).map((k) => [k, typeof noFim[k] === "number" && typeof noComeco[k] === "number" ? noFim[k] - noComeco[k] : null]));
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, imagem: "e92fca2", passos, naoProvado, observacoes, prints, errosJs, respostas5xx, falhaGeral, rastrosNasP49: resumo, contagensNoComeco: noComeco, contagensNoFim: noFim, diferenca: dif, criadasNaJanelaQueRestam: janela, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs}, tokens ${restamTokens}, push ${restamPush}, admins ${restamAdmins}, domínios ${restamDominios}, eventos de carga ${restamEventos}, linhas nas orgs ${restamPorOrg})`);
  console.log("rastros nas p49 (antes de apagar):", JSON.stringify(resumo));
  console.log("banco inteiro, começo:", JSON.stringify(noComeco), "| fim:", JSON.stringify(noFim), "| diferença:", JSON.stringify(dif), "| criadas na janela e que restam:", JSON.stringify(janela));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 900));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("observações:", JSON.stringify(observacoes));
  console.log("não provado:", JSON.stringify(naoProvado));
}
