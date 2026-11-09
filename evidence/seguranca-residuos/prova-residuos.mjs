#!/usr/bin/env node
// Prova no ar dos resíduos da auditoria no crm-teste (imagem 6d56bed, migrations 9942 a 9946):
// aviso da agência na Central, revogado que não volta pela agência, fontes de captação só
// para gerente, hash do descadastro com chave e TRUNCATE fora da sessão.
// Empresas p43-* e contas p43.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem é enviada.
// Segredos só em memória: nada aqui imprime chave, senha, token ou cookie.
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
// psql no servidor, com a URL só no ambiente do lado de lá (mesmo método de /tmp/mig-residuos.sh).
function sqlNoServidor(sql) {
  const remoto =
    "cd /opt/stack/crm-teste; PGURL=$(sudo grep -m1 '^SUPABASE_DB_URL=' .env.segredos | cut -d= -f2-); export PGURL; " +
    "sudo --preserve-env=PGURL docker run --rm -i -e PGURL postgres:17-alpine sh -c 'psql \"$PGURL\" -Atq -v ON_ERROR_STOP=1 -f -'";
  return execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", remoto], { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}
const maestro = doServidor(".env.maestro");
const segredos = doServidor(".env.segredos");
const INTERNO = doServidor(".env", "INTERNAL_SECRET").INTERNAL_SECRET;
if (!INTERNO) throw new Error("INTERNAL_SECRET não encontrado pelo nome");
const URL_SB = maestro.NEXT_PUBLIC_SUPABASE_URL;
const ANON = maestro.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? segredos.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) throw new Error("chave anon não encontrada pelo nome");
const svc = createClient(URL_SB, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = {
  dona: "p43.dona@exemplo.test",
  agencia: "p43.agencia@exemplo.test",
  nova: "p43.nova@exemplo.test",
  revogada: "p43.revogada@exemplo.test",
  atendente: "p43.atendente@exemplo.test",
};
const EMAIL_DESCADASTRO = "p43.descadastro@exemplo.test";

const passos = [];
const naoProvado = [];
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
const orgs = {};
async function limpar() {
  const r = {};
  const { data: marcadas } = await svc.from("organizations").select("id").like("slug", "p43-%");
  for (const o of marcadas ?? []) r[`org:${o.id.slice(0, 6)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const u of (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email))) {
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}
const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));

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
const print = (p, nome) => p.screenshot({ path: join(SAIDA, `${nome}.png`) });
const abrir = async (p, rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
};
// Chamada da própria tela: mesma origem, cookie da sessão, JSON.
const api = (p, metodo, rota, corpo) =>
  p.evaluate(async ([m, r, c]) => {
    const res = await fetch(r, { method: m, headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: c ? JSON.stringify(c) : undefined });
    let j = null;
    try { j = await res.json(); } catch {}
    return { status: res.status, code: j?.error?.code ?? null, data: j?.data ?? null };
  }, [metodo, rota, corpo]);
// A REST do Supabase com a chave anon e o token da sessão da pessoa.
async function sessaoRest(chave) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await exigir(c.auth.signInWithPassword({ email: CONTAS[chave], password: SENHA }), `sessão REST ${chave}`);
  return c;
}

let falhaGeral = null;
const ids = {};
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  orgs.cliente = (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova ${SUFIXO}`, legal_name: `Empresa de prova ${SUFIXO}`, slug: `p43-cl-${SUFIXO}`, ...molde }).select("id").single(), "org")).id;
  const nomes = { dona: "Dona de Prova", agencia: "Agencia de Prova", nova: "Pessoa Nova de Prova", revogada: "Pessoa Revogada de Prova", atendente: "Atendente de Prova" };
  for (const [k, email] of Object.entries(CONTAS)) {
    ids[k] = (await exigir(svc.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: nomes[k] } }), `conta ${k}`)).user.id;
  }
  const agora = Date.now();
  const vinculo = (k, role, extra = {}) => exigir(svc.from("user_organizations").insert({ organization_id: orgs.cliente, user_id: ids[k], role, accepted_at: new Date(agora - 3 * 3600e3).toISOString(), via_agencia: false, ...extra }), `vínculo ${k}`);
  await vinculo("dona", "admin");
  await vinculo("agencia", "admin", { via_agencia: true });
  await vinculo("atendente", "agent");
  await vinculo("revogada", "agent", { revoked_at: new Date(agora - 3600e3).toISOString() });

  // 1. Aviso da agência na Central.
  {
    const r = await svc.rpc("fn_accept_team_invite", { p_user: ids.nova, p_org: orgs.cliente, p_role: "agent", p_invited_by: ids.agencia, p_issued_at: new Date().toISOString(), p_invited_at: new Date().toISOString(), p_interface_settings: { preset: "completa" } });
    medir("agência: o aceite do convite feito pela agência passa", "passou", r.error ? `erro: ${r.error.message}` : "passou");
    const aud = await exigir(svc.from("api_audit_log").select("actor_user_id, metadata").eq("organization_id", orgs.cliente).eq("action", "agencia.conta_adicionada"), "auditoria");
    medir("agência: uma linha agencia.conta_adicionada, autor = a agência, alvo = a conta nova", [1, true, true], [aud.length, aud[0]?.actor_user_id === ids.agencia, aud[0]?.metadata?.target_user_id === ids.nova]);
    const avisos = await exigir(svc.from("agent_inbox_items").select("para_user_id, body").eq("organization_id", orgs.cliente).eq("kind", "conta_adicionada_pela_agencia"), "avisos");
    medir("agência: um aviso na Central, endereçado à dona, sem o e-mail", [1, true, false], [avisos.length, avisos[0]?.para_user_id === ids.dona, (avisos[0]?.body ?? "").includes("@")]);
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/ai/inbox");
    const texto = await p.locator("body").innerText();
    medir("agência pela tela: a dona vê o aviso com nome e papel", true, /Pessoa Nova de Prova entrou na equipe como atendente/.test(texto));
    medir("agência pela tela: o e-mail da conta nova não aparece", false, texto.includes(CONTAS.nova));
    await print(p, "1-central-da-dona");
    ids.ctxDona = { ctx, p };
  }

  // 2. Revogado não volta pela agência.
  {
    const r = await svc.rpc("fn_accept_team_invite", { p_user: ids.revogada, p_org: orgs.cliente, p_role: "agent", p_invited_by: ids.agencia, p_issued_at: new Date().toISOString(), p_invited_at: new Date().toISOString(), p_interface_settings: { preset: "completa" } });
    medir("revogado: o aceite de convite da agência recusa", "agencia_nao_reativa_vinculo_revogado", r.error?.message ?? "passou");
    const { ctx, p } = await logado("agencia");
    await abrir(p, "/app/team");
    await print(p, "2-equipe-vista-pela-agencia");
    const pelaAgencia = await api(p, "POST", `/api/v1/team/${ids.revogada}/reactivate`);
    medir("revogado: a agência reativando pela rota da Equipe é recusada", { status: 403, code: "agencia_nao_reativa_vinculo_revogado" }, { status: pelaAgencia.status, code: pelaAgencia.code });
    const depoisAgencia = await exigir(svc.from("user_organizations").select("revoked_at").eq("organization_id", orgs.cliente).eq("user_id", ids.revogada).single(), "linha revogada");
    medir("revogado: depois da tentativa da agência a linha segue revogada", true, depoisAgencia.revoked_at !== null);
    await ctx.close();
    const pd = ids.ctxDona.p;
    const pelaDona = await api(pd, "POST", `/api/v1/team/${ids.revogada}/reactivate`);
    medir("revogado (controle): a dona reativa pela mesma rota", 200, pelaDona.status);
    const depoisDona = await exigir(svc.from("user_organizations").select("revoked_at").eq("organization_id", orgs.cliente).eq("user_id", ids.revogada).single(), "linha reativada");
    medir("revogado (controle): depois da dona a linha volta a valer", null, depoisDona.revoked_at);
    await abrir(pd, "/app/team");
    await print(pd, "2b-equipe-vista-pela-dona-depois");
  }

  // 3. Comanda: o módulo financeiro é da instância (modulos_instalados), não da empresa.
  {
    const mods = await exigir(svc.from("modulos_instalados").select("modulo, estado"), "módulos");
    const fin = mods.find((m) => m.modulo === "financeiro");
    naoProvado.push(`comanda: módulo financeiro ${fin ? fin.estado : "não instalado"} na instância; ligar é instalar para toda a instalação (as tabelas sales e sale_items não existem no crm-teste), fora do escopo "só nela"`);
    console.log("não provado:", naoProvado.at(-1));
  }

  // 4. Fontes de captação só para gerente.
  {
    let pipe = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", orgs.cliente).limit(1), "funil"))[0]?.id;
    if (!pipe) pipe = (await exigir(svc.from("crm_pipelines").insert({ organization_id: orgs.cliente, name: "Funil de prova", slug: "prova" }).select("id").single(), "funil novo")).id;
    let etapa = (await exigir(svc.from("crm_stages").select("id").eq("pipeline_id", pipe).limit(1), "etapa"))[0]?.id;
    if (!etapa) etapa = (await exigir(svc.from("crm_stages").insert({ organization_id: orgs.cliente, pipeline_id: pipe, name: "Novo", slug: "novo", position: 1000 }).select("id").single(), "etapa nova")).id;
    const token = `p43${randomBytes(12).toString("hex")}`;
    const nomeFonte = `Fonte de prova ${SUFIXO}`;
    await exigir(svc.from("webhook_sources").insert({ organization_id: orgs.cliente, name: nomeFonte, path_token: token, default_pipeline_id: pipe, default_stage_id: etapa, is_active: false }), "fonte");

    const restAt = await sessaoRest("atendente");
    const lidaAt = await restAt.from("webhook_sources").select("id, path_token").eq("organization_id", orgs.cliente);
    medir("fontes: a REST com a sessão do atendente devolve 0 linhas", 0, lidaAt.error ? `erro: ${lidaAt.error.message}` : lidaAt.data.length);
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});
    const restDona = await sessaoRest("dona");
    const lidaDona = await restDona.from("webhook_sources").select("id, path_token").eq("organization_id", orgs.cliente);
    medir("fontes (controle): a REST com a sessão da dona devolve a fonte", 1, lidaDona.error ? `erro: ${lidaDona.error.message}` : lidaDona.data.length);
    await restDona.auth.signOut({ scope: "local" }).catch(() => {});

    const { ctx, p } = await logado("atendente");
    const rotaAt = await api(p, "GET", "/api/v1/webhook-sources");
    medir("fontes: a rota da tela recusa o atendente", 403, rotaAt.status);
    await abrir(p, "/app/webhooks?aba=receber");
    const htmlAt = await p.content();
    medir("fontes pela tela: o atendente não chega à tela nem vê nome ou endereço", [false, false, false], [new URL(p.url()).pathname.startsWith("/app/webhooks"), htmlAt.includes(nomeFonte), htmlAt.includes(token)]);
    await print(p, "4a-fontes-vista-pelo-atendente");
    await ctx.close();

    const pd = ids.ctxDona.p;
    await abrir(pd, "/app/webhooks?aba=receber");
    medir("fontes pela tela (controle): a dona vê a fonte", true, await pd.getByText(nomeFonte).first().isVisible().catch(() => false));
    await print(pd, "4b-fontes-vista-pela-dona");
  }

  // 5. Descadastro de e-mail grava o hash com chave.
  {
    const corpo = Buffer.from(JSON.stringify({ o: orgs.cliente, e: EMAIL_DESCADASTRO, c: null }), "utf8").toString("base64url");
    const assin = createHmac("sha256", INTERNO.trim()).update("nautilus:email-descadastro:v1:" + corpo, "utf8").digest("base64url");
    const { ctx, p } = await contexto("visitante");
    await abrir(p, `/descadastro/${corpo}.${assin}`);
    medir("descadastro pela tela: o link assinado abre a página de confirmação", true, await p.getByText("Parar de receber estes e-mails").first().isVisible().catch(() => false));
    await print(p, "5a-descadastro-aberto");
    await p.getByRole("button", { name: "Confirmar descadastro" }).click();
    await p.getByText(/Pronto\. Você não vai mais receber/).first().waitFor({ timeout: 15000 }).catch(() => {});
    medir("descadastro pela tela: a confirmação diz pronto", true, await p.getByText(/Pronto\. Você não vai mais receber/).first().isVisible().catch(() => false));
    await print(p, "5b-descadastro-confirmado");
    await ctx.close();
    const linhas = await exigir(svc.from("email_descadastros").select("email_hash, email_mascarado, motivo").eq("organization_id", orgs.cliente), "descadastros");
    const puro = createHash("sha256").update(EMAIL_DESCADASTRO, "utf8").digest("hex");
    medir("descadastro: uma linha, hash h1: com chave, diferente do SHA-256 puro, endereço mascarado", [1, true, true, "p…@exemplo.test"], [linhas.length, linhas[0]?.email_hash?.startsWith("h1:") ?? false, linhas[0]?.email_hash !== puro && !(linhas[0]?.email_hash ?? "").includes(puro), linhas[0]?.email_mascarado ?? null]);
  }

  // 6. TRUNCATE fora da sessão, medido no banco.
  {
    const saida = sqlNoServidor(
      "select has_table_privilege('authenticated','public.contacts','TRUNCATE')||','||has_table_privilege('anon','public.contacts','TRUNCATE')||','||" +
        "(select count(*) from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') and (has_table_privilege('anon',c.oid,'TRUNCATE') or has_table_privilege('authenticated',c.oid,'TRUNCATE')));",
    );
    const [auth, anon, n] = saida.split(",");
    medir("truncate: authenticated e anon sem TRUNCATE em contacts, e nenhuma tabela de public com TRUNCATE para a sessão", ["false", "false", "0"], [auth === "t" ? "true" : auth === "f" ? "false" : auth, anon === "t" ? "true" : anon === "f" ? "false" : anon, n]);
  }
  await ids.ctxDona.ctx.close();
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p43.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p43-%")).data?.length ?? null;
  const restam = restamContas + (restamOrgs ?? 0);
  const { count: msgs } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio);
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, naoProvado, errosJs, respostas5xx, falhaGeral, mensagensCriadasNaJanela: msgs ?? null, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs})`);
  console.log("mensagens criadas na janela (instância inteira):", msgs ?? null);
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 400));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
