#!/usr/bin/env node
// Prova no ar das sobras da auditoria no crm-teste: rastro da IA limpo na anonimização,
// segredo cifrado amarrado à linha e a tela de Integração de dados.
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
const CONTAS = { dono: "p42.dono@exemplo.test" };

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
  const { data: marcadas } = await svc.from("organizations").select("id").like("slug", "p42-%");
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
async function logado(chave) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave} ${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
  p.on("response", (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 500 && !r.url().includes("/revalidate")) respostas5xx.push(`${r.status()} ${r.url().replace(BASE, "").split("?")[0]}`);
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
// Chamada da própria tela: mesma origem, cookie da sessão, JSON.
const api = (p, metodo, rota, corpo) =>
  p.evaluate(async ([m, r, c]) => {
    const res = await fetch(r, { method: m, headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: c ? JSON.stringify(c) : undefined });
    let j = null;
    try { j = await res.json(); } catch {}
    return { status: res.status, code: j?.error?.code ?? null, data: j?.data ?? null };
  }, [metodo, rota, corpo]);
const bytes = (hex) => (typeof hex === "string" && hex.startsWith("\\x") ? (hex.length - 2) / 2 : null);

let falhaGeral = null;
let moduloAntes = undefined;
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  orgs.cliente = (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova ${SUFIXO}`, legal_name: `Empresa de prova ${SUFIXO}`, slug: `p42-cl-${SUFIXO}`, ...molde }).select("id").single(), "org")).id;
  const dono = (await exigir(svc.auth.admin.createUser({ email: CONTAS.dono, password: SENHA, email_confirm: true }), "conta")).user.id;
  await exigir(svc.from("user_organizations").insert({ organization_id: orgs.cliente, user_id: dono, role: "admin", accepted_at: new Date().toISOString(), via_agencia: false }), "vínculo");

  const { ctx, p } = await logado("dono");

  // 1. A anonimização pela tela limpa o texto livre do rastro da IA.
  {
    const contato = (await exigir(svc.from("contacts").insert({ organization_id: orgs.cliente, name: "Titular de Prova" }).select("id").single(), "contato")).id;
    const ferramentas = [{ nome: "buscar_pedido", estado: "falhou", erro: "pedido da Titular de Prova não achado", duracao_ms: 3 }, { nome: "responder", estado: "ok", erro: null, duracao_ms: 1 }];
    await exigir(svc.from("agent_turn_traces").insert({ organization_id: orgs.cliente, preview_run_id: `p42-${SUFIXO}`, is_dry_run: true, status: "failed", contact_id: contato, error_message: "a titular escreveu: meu CPF é 123", ferramentas, tokens_in: 42 }), "rastro");
    await abrir(p, `/app/contacts/${contato}`);
    await p.getByRole("button", { name: "Anonimizar contato" }).first().click();
    await p.locator("#anon-justif").fill("Pedido formal da titular, prova de 08/11/2026");
    await p.getByRole("button", { name: "Continuar" }).click();
    await p.locator("#anon-confirm").fill("ANONIMIZAR");
    await print(p, "1-anonimizar-confirmacao");
    await p.getByRole("button", { name: "Anonimizar permanentemente" }).click();
    await p.waitForTimeout(3000);
    await abrir(p, `/app/contacts/${contato}`);
    medir("anonimização: a tela diz que o contato foi anonimizado", true, await p.getByText(/Este contato já foi anonimizado/).first().isVisible().catch(() => false));
    await print(p, "2-contato-anonimizado");
    const tr = await exigir(svc.from("agent_turn_traces").select("error_message, ferramentas, tokens_in, status").eq("preview_run_id", `p42-${SUFIXO}`).single(), "rastro depois");
    medir("anonimização: o rastro perde o texto do erro e o das ferramentas, e guarda o resto", { error_message: null, ferramentas: [["buscar_pedido", "falhou", null], ["responder", "ok", null]], tokens_in: 42, status: "failed" }, { error_message: tr.error_message, ferramentas: tr.ferramentas.map((f) => [f.nome, f.estado, f.erro]), tokens_in: tr.tokens_in, status: tr.status });
  }

  // 2. O segredo cifrado só abre na linha onde mora.
  {
    const criar = (rotulo) => api(p, "POST", "/api/v1/ai/credentials", { provider: "custom", label: rotulo, api_key: `sk-ficticia-${rotulo}-${SUFIXO}-0000`, base_url: "https://llm.invalid/v1" });
    const a = await criar("A");
    const b = await criar("B");
    medir("cifra: a tela cria as duas credenciais de prova", [201, 201], [a.status, b.status], (m) => m.every((s) => s === 200 || s === 201));
    const linhas = await exigir(svc.from("ai_provider_credentials").select("id, label, api_key_encrypted, api_key_iv, api_key_tag").eq("organization_id", orgs.cliente).order("label"), "credenciais");
    medir("cifra: credencial nova sai no formato amarrado (IV de 16 bytes)", [16, 16], linhas.map((l) => bytes(l.api_key_iv)));
    const [la, lb] = linhas;
    await p.waitForTimeout(4000);
    const controle = await api(p, "POST", `/api/v1/ai/credentials/${la.id}/revalidate`);
    medir("cifra: revalidar a credencial na própria linha abre a chave (falha só no endereço .invalid)", "abriu", controle.code === "decrypt_failed" ? "não abriu" : "abriu");
    await exigir(svc.from("ai_provider_credentials").update({ api_key_encrypted: la.api_key_encrypted, api_key_iv: la.api_key_iv, api_key_tag: la.api_key_tag }).eq("id", lb.id), "transplante");
    const transplante = await api(p, "POST", `/api/v1/ai/credentials/${lb.id}/revalidate`);
    medir("cifra: o texto cifrado de A colado na linha B não abre", { status: 500, code: "decrypt_failed" }, { status: transplante.status, code: transplante.code });
    await abrir(p, "/app/ai/credentials");
    await print(p, "3-credenciais");
  }

  // 3. A tela de Integração de dados, com o módulo ligado só durante a prova.
  {
    moduloAntes = (await exigir(svc.from("platform_config").select("chave, valor, eh_segredo, semeado_do_env").eq("chave", "MODULO_BANCO_EXTERNO"), "módulo antes"))[0] ?? null;
    await exigir(svc.from("platform_config").upsert({ chave: "MODULO_BANCO_EXTERNO", valor: "ligado", eh_segredo: false }, { onConflict: "chave" }), "ligar módulo");
    await exigir(svc.from("external_db_connections").insert({ organization_id: orgs.cliente, label: `Banco de prova ${SUFIXO}`, host: "db.invalid", database_name: "loja", username: "leitor", password_encrypted: "\\x01", password_iv: "\\x02", password_tag: "\\x03" }), "banco externo");
    await abrir(p, "/app/integracao-dados");
    medir("integração: com o módulo ligado, a lista mostra o banco externo", true, await p.getByText(`Banco de prova ${SUFIXO}`).first().isVisible().catch(() => false));
    await print(p, "4-integracao-de-dados");
  }
  await ctx.close();
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  // O módulo volta exatamente como estava.
  let moduloDepois = "não mexido";
  if (moduloAntes !== undefined) {
    if (moduloAntes === null) await svc.from("platform_config").delete().eq("chave", "MODULO_BANCO_EXTERNO");
    else await svc.from("platform_config").upsert(moduloAntes, { onConflict: "chave" });
    moduloDepois = (await svc.from("platform_config").select("valor").eq("chave", "MODULO_BANCO_EXTERNO")).data?.[0]?.valor ?? null;
  }
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restam = (lista?.users ?? []).filter((u) => u.email?.startsWith("p42.")).length;
  const { count: msgs } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio);
  const volta = { moduloAntes: moduloAntes === undefined ? "não lido" : moduloAntes?.valor ?? null, moduloDepois, mensagensCriadas: msgs ?? null };
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, errosJs, respostas5xx, falhaGeral, volta, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, contas restantes ${restam}`);
  console.log("volta:", JSON.stringify(volta));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 300));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
