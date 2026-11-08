#!/usr/bin/env node
// Prova no ar da migration 9940 no crm-teste: modelo da agência, remoção da agência,
// texto cifrado fora da sessão e rastro da IA só para gerente.
// Empresas e contas @exemplo.test temporárias, dados fictícios. Nenhuma mensagem é enviada.
// Segredos só em memória: nada aqui imprime chave, senha, token ou cookie.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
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
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo cat /opt/stack/crm-teste/${arquivo}`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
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
  chefe: "p40.chefe@exemplo.test",
  colega: "p40.colega@exemplo.test",
  dono: "p40.dono@exemplo.test",
  gerente: "p40.gerente@exemplo.test",
  atendente: "p40.atendente@exemplo.test",
};

const passos = [];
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
  const { data: marcadas } = await svc.from("organizations").select("id").like("slug", "p40-%");
  const ids = new Set((marcadas ?? []).map((o) => o.id));
  if (orgs.agencia) {
    const { data: criadas } = await svc.from("agencia_empresas").select("organization_id").eq("agencia_id", orgs.agencia);
    for (const c of criadas ?? []) ids.add(c.organization_id);
  }
  for (const id of ids) r[`org:${id.slice(0, 6)}`] = (await svc.from("organizations").delete().eq("id", id)).error?.message ?? "ok";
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

const assinatura = async () =>
  createHash("sha256")
    .update(JSON.stringify(await exigir(svc.from("organizations").select("id, settings, interface_settings").not("slug", "like", "p40-%").order("id"), "empresas")))
    .digest("hex");

const navegador = await chromium.launch();
const errosJs = [];
const respostas5xx = [];
async function logado(chave) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave} ${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
  p.on("response", (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 500) respostas5xx.push(`${r.status()} ${r.url().replace(BASE, "").split("?")[0]}`);
  });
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
  await p.waitForTimeout(1000);
};
async function sessaoRest(chave) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: CONTAS[chave], password: SENHA });
  if (error) throw new Error(`login REST ${chave}: ${error.message}`);
  return c;
}
const codigo = (r) => (r.error ? r.error.code ?? "erro" : `linhas=${(r.data ?? []).length}`);

let falhaGeral = null;
let antes = null;
try {
  antes = await assinatura();
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");

  const novaOrg = async (nome, slug, extra = {}) =>
    (await exigir(svc.from("organizations").insert({ display_name: nome, legal_name: nome, slug, ...molde, ...extra }).select("id").single(), `org ${slug}`)).id;
  orgs.agencia = await novaOrg(`Agência de prova ${SUFIXO}`, `p40-ag-${SUFIXO}`, { e_agencia: true });
  orgs.cliente = await novaOrg(`Cliente de prova ${SUFIXO}`, `p40-cl-${SUFIXO}`);
  await exigir(svc.from("agencia_empresas").insert({ agencia_id: orgs.agencia, organization_id: orgs.cliente }), "ligação");

  const u = {};
  for (const chave of Object.keys(CONTAS)) u[chave] = (await exigir(svc.auth.admin.createUser({ email: CONTAS[chave], password: SENHA, email_confirm: true }), `conta ${chave}`)).user.id;
  const agora = new Date().toISOString();
  await exigir(
    svc.from("user_organizations").insert([
      { organization_id: orgs.agencia, user_id: u.chefe, role: "admin", accepted_at: agora, via_agencia: false },
      { organization_id: orgs.agencia, user_id: u.colega, role: "admin", accepted_at: agora, via_agencia: false },
      { organization_id: orgs.cliente, user_id: u.chefe, role: "admin", accepted_at: agora, via_agencia: true },
      { organization_id: orgs.cliente, user_id: u.dono, role: "admin", accepted_at: agora, via_agencia: false },
      { organization_id: orgs.cliente, user_id: u.gerente, role: "manager", accepted_at: agora, via_agencia: false },
      { organization_id: orgs.cliente, user_id: u.atendente, role: "agent", accepted_at: agora, via_agencia: false },
    ]),
    "vínculos",
  );

  // 1. Modelo: o colega da agência nunca entrou na empresa do cliente.
  {
    const { ctx, p } = await logado("colega");
    await abrir(p, "/app/agencia");
    await p.locator("#nome-da-empresa").fill(`Nova pelo cliente ${SUFIXO}`);
    await p.locator("#modelo").click();
    await p.getByRole("option", { name: `Cliente de prova ${SUFIXO}` }).click();
    await print(p, "1-modelo-escolhido");
    await p.getByRole("button", { name: "Criar empresa" }).click();
    await p.waitForTimeout(3000);
    const aviso = await p.getByText("Você não tem acesso a essa empresa. Entre nela pelo painel ou escolha outro modelo.").isVisible().catch(() => false);
    medir("modelo: copiar a empresa sem acesso mostra o motivo", true, aviso);
    const { count: criadasPeloCliente } = await svc.from("agencia_empresas").select("organization_id", { count: "exact", head: true }).eq("agencia_id", orgs.agencia).eq("modelo_id", orgs.cliente);
    medir("modelo: nenhuma empresa nasceu copiando o cliente", 0, criadasPeloCliente ?? 0);
    await print(p, "2-modelo-recusado");

    // Controle: a própria agência como modelo continua criando.
    await abrir(p, "/app/agencia");
    await p.locator("#nome-da-empresa").fill(`Nova pela agência ${SUFIXO}`);
    await p.locator("#modelo").click();
    await p.getByRole("option", { name: /a própria agência/ }).click();
    await p.getByRole("button", { name: "Criar empresa" }).click();
    await p.waitForTimeout(6000);
    const { count: criadasPelaAgencia } = await svc.from("agencia_empresas").select("organization_id", { count: "exact", head: true }).eq("agencia_id", orgs.agencia).eq("modelo_id", orgs.agencia);
    medir("modelo: com a própria agência como modelo, cria", 1, criadasPelaAgencia ?? 0);
    await print(p, "3-modelo-da-agencia-cria");
    await ctx.close();
  }

  // 2. Texto cifrado e rastro da IA, pela REST com a chave pública e a sessão de cada um.
  {
    await exigir(svc.from("external_db_connections").insert({ organization_id: orgs.cliente, label: `Banco de prova ${SUFIXO}`, host: "db.invalid", database_name: "loja", username: "leitor", password_encrypted: "\\x01", password_iv: "\\x02", password_tag: "\\x03" }), "banco externo");
    await exigir(svc.from("voip_trunk_settings").insert({ organization_id: orgs.cliente, host: "sip.invalid", username: "ramal", password_encrypted: "\\x01", password_iv: "\\x02", password_tag: "\\x03", password_last4: "0000", endpoint_name: `trunk-${SUFIXO}` }), "trunk");
    await exigir(svc.from("organizations").update({ mcp_externo_chave_encrypted: "x", mcp_externo_chave_iv: "y", mcp_externo_chave_tag: "z" }).eq("id", orgs.cliente), "mcp");
    await exigir(svc.from("ai_provider_credentials").insert({ organization_id: orgs.cliente, provider: "custom", label: "própria", api_key_encrypted: "\\x01", api_key_iv: "\\x02", api_key_tag: "\\x03", api_key_last4: "0000", base_url: "https://llm.invalid" }), "credencial");
    await exigir(svc.from("agent_turn_traces").insert({ organization_id: orgs.cliente, preview_run_id: `p40-${SUFIXO}`, is_dry_run: true, status: "failed", error_message: "erro fictício" }), "rastro");

    const dono = await sessaoRest("dono");
    medir("segredo: admin não lê a senha cifrada do banco externo", "42501", codigo(await dono.from("external_db_connections").select("password_encrypted").eq("organization_id", orgs.cliente)));
    medir("segredo: admin lê o rótulo do banco externo", "linhas=1", codigo(await dono.from("external_db_connections").select("label").eq("organization_id", orgs.cliente)));
    medir("segredo: admin não lê a senha cifrada do trunk", "42501", codigo(await dono.from("voip_trunk_settings").select("password_encrypted").eq("organization_id", orgs.cliente)));
    medir("segredo: admin lê o nome do trunk", "linhas=1", codigo(await dono.from("voip_trunk_settings").select("endpoint_name").eq("organization_id", orgs.cliente)));
    medir("segredo: admin não lê a chave cifrada do MCP externo", "42501", codigo(await dono.from("organizations").select("mcp_externo_chave_encrypted").eq("id", orgs.cliente)));
    medir("segredo: admin lê o nome da empresa", "linhas=1", codigo(await dono.from("organizations").select("display_name").eq("id", orgs.cliente)));
    medir("segredo: admin não grava texto cifrado na credencial de IA", "42501", codigo(await dono.from("ai_provider_credentials").update({ api_key_encrypted: "\\x09" }).eq("organization_id", orgs.cliente).select("id")));
    medir("segredo: admin renomeia a credencial de IA", "linhas=1", codigo(await dono.from("ai_provider_credentials").update({ label: "renomeada" }).eq("organization_id", orgs.cliente).select("id")));
    const atendente = await sessaoRest("atendente");
    const gerente = await sessaoRest("gerente");
    medir("rastro: atendente não lê o rastro da IA", "linhas=0", codigo(await atendente.from("agent_turn_traces").select("id").eq("organization_id", orgs.cliente)));
    medir("rastro: gerente lê o rastro da IA", "linhas=1", codigo(await gerente.from("agent_turn_traces").select("id").eq("organization_id", orgs.cliente)));

    // A tela de integração de dados é do módulo banco_externo, desligado nesta instalação:
    // ela responde 404 para todos. O que ela leria é a view _safe pela sessão, medida aqui.
    medir("segredo: a view _safe que a tela de integração lê segue legível pela sessão", "linhas=1", codigo(await dono.from("external_db_connections_safe").select("id, label, host").eq("organization_id", orgs.cliente)));
    const { ctx, p } = await logado("dono");
    await abrir(p, "/app/settings/voip-trunk");
    medir("tela: trunk mostra o host salvo", true, await p.locator('input[value="sip.invalid"]').first().isVisible().catch(() => false));
    medir("tela: trunk mostra a senha só pelo final", true, await p.getByText("termina em 0000").first().isVisible().catch(() => false));
    await print(p, "5-trunk");
    await ctx.close();
  }

  // 3. O dono remove a agência: tokens e convites da agência caem, os do dono ficam.
  {
    const hash = (n) => `\\x${createHash("sha256").update(`${SUFIXO}-${n}`).digest("hex")}`;
    await exigir(svc.from("api_tokens").insert([
      { organization_id: orgs.cliente, created_by: u.chefe, name: "da agência", prefix: `dsk_${SUFIXO}a`, token_hash: hash("a"), scopes: ["role:admin"] },
      { organization_id: orgs.cliente, created_by: u.dono, name: "do dono", prefix: `dsk_${SUFIXO}d`, token_hash: hash("d"), scopes: ["role:admin"] },
    ]), "tokens");
    const vence = new Date(Date.now() + 86400000).toISOString();
    await exigir(svc.from("team_invites").insert([
      { organization_id: orgs.cliente, email: `p40.convite-agencia-${SUFIXO}@exemplo.test`, role: "admin", expires_at: vence, invited_by: u.chefe },
      { organization_id: orgs.cliente, email: `p40.convite-dono-${SUFIXO}@exemplo.test`, role: "agent", expires_at: vence, invited_by: u.dono },
    ]), "convites");

    const { ctx, p } = await logado("dono");
    await abrir(p, "/app/settings/tenant");
    await p.getByRole("button", { name: "Remover a agência" }).first().click();
    await p.waitForTimeout(800);
    medir("remoção: a confirmação avisa de tokens e convites", true, await p.getByText(/os tokens de integração e os convites pendentes que elas criaram deixam de valer/).isVisible().catch(() => false));
    await print(p, "6-confirmar-remocao");
    await p.getByRole("alertdialog").getByRole("button", { name: "Remover a agência" }).click();
    await p.waitForTimeout(3000);
    await print(p, "7-agencia-removida");
    await ctx.close();

    const tokens = await exigir(svc.from("api_tokens").select("name, revoked_at").eq("organization_id", orgs.cliente).order("name"), "tokens depois");
    medir("remoção: token da agência revogado, o do dono não", [{ name: "da agência", revogado: true }, { name: "do dono", revogado: false }], tokens.map((t) => ({ name: t.name, revogado: Boolean(t.revoked_at) })));
    const convites = await exigir(svc.from("team_invites").select("role, revoked_at").eq("organization_id", orgs.cliente).order("role"), "convites depois");
    medir("remoção: convite da agência revogado, o do dono não", [{ role: "admin", revogado: true }, { role: "agent", revogado: false }], convites.map((c) => ({ role: c.role, revogado: Boolean(c.revoked_at) })));
    const { data: rastro } = await svc.from("api_audit_log").select("metadata").eq("organization_id", orgs.cliente).eq("action", "agencia.removida").gte("created_at", inicio);
    medir("remoção: o rastro do dono conta tokens e convites", { tokens_revogados: 1, convites_revogados: 1 }, (rastro ?? []).map((l) => ({ tokens_revogados: l.metadata?.tokens_revogados, convites_revogados: l.metadata?.convites_revogados }))[0] ?? null);
  }

  const { count } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio);
  medir("nenhuma mensagem criada durante a prova", 0, count ?? 0);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const depois = antes ? await assinatura() : null;
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restam = (lista?.users ?? []).filter((u) => u.email?.startsWith("p40.")).length;
  const { count: orgsRestantes } = await svc.from("organizations").select("id", { count: "exact", head: true }).like("slug", "p40-%");
  const volta = { outrasEmpresasIguais: antes === depois, orgsDeProvaRestantes: orgsRestantes ?? null };
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, errosJs, respostas5xx, falhaGeral, volta, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((p) => !p.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, contas restantes ${restam}`);
  console.log("restaurado:", JSON.stringify(volta));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 400));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
