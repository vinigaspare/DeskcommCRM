#!/usr/bin/env node
// Prova no ar do conserto do tronco SIP no crm-teste (imagem 921eaa9, PR #42): salvar a tela de
// Trunk SIP sem senha nova mantém a senha gravada (update), em vez de 500.
// Empresa p47-* e conta p47.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem sai,
// nenhuma ligação, nenhuma discagem, nenhuma sessão WAHA. O tronco fica DESLIGADO o tempo todo.
// Segredos só em memória: nada aqui imprime chave, senha, token, cookie ou password_encrypted.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
const svc = createClient(maestro.NEXT_PUBLIC_SUPABASE_URL, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = { dona: "p47.dona@exemplo.test" };
const NOMES = { dona: "Dona de Prova p47" };
// Senhas do tronco fictícias, geradas aqui e nunca impressas.
const SENHA_TRONCO_1 = `ficticia-${randomBytes(8).toString("hex")}`;
let SENHA_TRONCO_2 = `ficticia-${randomBytes(8).toString("hex")}`;
while (SENHA_TRONCO_2.slice(-4) === SENHA_TRONCO_1.slice(-4)) SENHA_TRONCO_2 = `ficticia-${randomBytes(8).toString("hex")}`;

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

async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const minhas = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const { data: marcadas } = await svc.from("organizations").select("id, slug").like("slug", "p47-%");
  for (const o of marcadas ?? []) {
    r[`org:${o.slug.slice(0, 18)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  }
  for (const u of minhas) {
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
// Retrato dos troncos de OUTRAS empresas (só organização e carimbo, comparados em memória).
const outrosTroncos = async (excluir) => {
  const { data, error } = await svc.from("voip_trunk_settings").select("organization_id, updated_at, password_last4");
  if (error) return `erro: ${error.message}`;
  return JSON.stringify((data ?? []).filter((l) => !excluir.includes(l.organization_id)).sort((a, b) => a.organization_id.localeCompare(b.organization_id)));
};

const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));
const saidaNoComeco = await contarSaidaTotal();
const ligacoesNoComeco = await contarLigacoesTotal();
const troncosNoComeco = await outrosTroncos([]);
const qtdTroncosNoComeco = (await svc.from("voip_trunk_settings").select("organization_id", { count: "exact", head: true })).count;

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
const print = async (p, nome) => {
  await p.screenshot({ path: join(SAIDA, `${nome}.png`), fullPage: true });
  prints.push(`${nome}.png`);
};
const assentar = async (p) => {
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
};
// Some com a linha password= do bloco do pjsip.conf antes de qualquer print.
const esconderSenha = async (p) => {
  await p.locator("pre").first().evaluate((el) => { el.textContent = el.textContent.replace(/^(password=).*$/gm, "$1(oculta na prova)"); }).catch(() => {});
};

let falhaGeral = null;
const ids = {};
const orgs = {};
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  orgs.a = (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova p47 ${SUFIXO}`, legal_name: `Empresa de prova p47 ${SUFIXO}`, slug: `p47-a-${SUFIXO}`, ...molde }).select("id").single(), "org")).id;
  ids.dona = (await exigir(svc.auth.admin.createUser({ email: CONTAS.dona, password: SENHA, email_confirm: true, user_metadata: { full_name: NOMES.dona } }), "conta")).user.id;
  await exigir(svc.from("user_organizations").insert({ organization_id: orgs.a, user_id: ids.dona, role: "admin", accepted_at: new Date(Date.now() - 3 * 3600e3).toISOString(), via_agencia: false }), "vínculo");

  const tronco = () => exigir(svc.from("voip_trunk_settings").select("host, port, username, is_active, password_last4, password_encrypted, password_iv, password_tag, endpoint_name").eq("organization_id", orgs.a).maybeSingle(), "tronco");
  medir("preparo: a empresa de prova nasce sem tronco SIP", null, await tronco());

  const { ctx, p } = await logado("dona");
  const salvar = async () => {
    const [r] = await Promise.all([
      p.waitForResponse((x) => x.url().includes("/api/v1/voip/trunk") && x.request().method() === "PUT", { timeout: 30000 }).catch(() => null),
      p.getByRole("button", { name: "Salvar", exact: true }).first().click(),
    ]);
    const j = r ? await r.json().catch(() => null) : null;
    const corpoEnviado = r ? JSON.parse(r.request().postData() ?? "{}") : {};
    return { status: r?.status() ?? null, code: j?.error?.code ?? null, enviouSenha: Object.prototype.hasOwnProperty.call(corpoEnviado, "password") };
  };
  const desligarAtivo = async () => {
    const sw = p.locator("#is_active");
    if ((await sw.getAttribute("aria-checked")) === "true") await sw.click();
    return await sw.getAttribute("aria-checked");
  };

  // ───────────────────── 1. Primeiro cadastro pela navegação ─────────────────────
  await p.goto(`${BASE}/app`, { timeout: 60000 });
  await assentar(p);
  let caminho = "nenhum";
  const linkConfig = p.locator('a[href="/app/settings"]').first();
  if (await linkConfig.isVisible().catch(() => false)) {
    await linkConfig.click();
    await p.waitForURL((u) => u.pathname === "/app/settings", { timeout: 30000 }).catch(() => {});
    await assentar(p);
    caminho = "menu > Configurações";
  } else {
    await p.goto(`${BASE}/app/settings`, { timeout: 60000 });
    await assentar(p);
    caminho = "/app/settings (endereço)";
  }
  const linkTronco = p.locator('a[href="/app/settings/voip-trunk"]').first();
  // Trunk SIP mora no grupo Avançado do índice, que nasce recolhido: abre o grupo.
  if (!(await linkTronco.isVisible().catch(() => false))) {
    const avancado = p.locator('details[data-grupo-de-ajustes="avancado"] > summary').first();
    if (await avancado.isVisible().catch(() => false)) {
      await avancado.click();
      await p.waitForTimeout(500);
      caminho += " > Avançado";
    }
  }
  const temLink = await linkTronco.isVisible().catch(() => false);
  if (temLink) {
    await print(p, "1-0-configuracoes-com-a-porta-do-trunk-sip");
    await linkTronco.click();
    await p.waitForURL((u) => u.pathname === "/app/settings/voip-trunk", { timeout: 30000 }).catch(() => {});
    caminho += " > Trunk SIP";
  } else {
    await p.goto(`${BASE}/app/settings/voip-trunk`, { timeout: 60000 });
    naoProvado.push("1: o índice de Configurações não mostrou a porta do Trunk SIP para a admin; a tela foi aberta pelo endereço");
  }
  await assentar(p);
  medir("1: a admin chega ao Trunk SIP pela navegação", "/app/settings/voip-trunk pelo link", { caminho, url: new URL(p.url()).pathname }, (m) => m.url === "/app/settings/voip-trunk" && m.caminho.endsWith("Trunk SIP"));
  await p.locator("#host").fill("sip.exemplo.test");
  await p.locator("#port").fill("5060");
  await p.locator("#username").fill(`p47-${SUFIXO}`);
  await p.locator("#password").fill(SENHA_TRONCO_1);
  const ativo1 = await desligarAtivo();
  const s1 = await salvar();
  await p.locator("pre").first().waitFor({ timeout: 15000 }).catch(() => {});
  const t1 = await tronco();
  medir("1: salvar o primeiro cadastro responde 200 com a senha no corpo, e o tronco fica desligado", [200, true, "false", false], [s1.status, s1.enviouSenha, ativo1, t1?.is_active ?? null]);
  medir("1: o banco tem a linha com host, porta e password_last4 dos últimos 4 da senha fictícia", ["sip.exemplo.test", 5060, true, true], [t1?.host, t1?.port, t1?.password_last4 === SENHA_TRONCO_1.slice(-4), Boolean(t1?.password_encrypted)]);
  const cifra1 = { enc: t1?.password_encrypted, iv: t1?.password_iv, tag: t1?.password_tag, last4: t1?.password_last4 };
  await esconderSenha(p);
  await print(p, "1-trunk-sip-primeiro-cadastro-salvo");

  // ───────────────────── 2. Recarrega e salva SEM senha nova ─────────────────────
  await p.reload({ timeout: 60000 });
  await assentar(p);
  const rotulo = ((await p.locator('label[for="password"]').innerText().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
  const placeholder = await p.locator("#password").getAttribute("placeholder");
  medir("2: depois de recarregar, a tela diz que a senha está configurada (com os últimos 4) e oferece deixar em branco", [true, "Deixe em branco para manter a atual", ""], [rotulo.includes(`termina em ${cifra1.last4}`), placeholder, await p.locator("#password").inputValue()]);
  await p.locator("#host").fill("sip2.exemplo.test");
  await p.locator("#port").fill("5070");
  const ativo2 = await desligarAtivo();
  const s2 = await salvar();
  await p.locator("pre").first().waitFor({ timeout: 15000 }).catch(() => {});
  const bloco2 = ((await p.locator("pre").first().innerText().catch(() => "")) ?? "").trim();
  medir("2: salvar sem senha nova responde 200 (antes era 500) e o corpo não leva senha", [200, false, null], [s2.status, s2.enviouSenha, s2.code]);
  medir("2: a tela mostra o sucesso (o bloco do pjsip.conf aparece com o host e a porta novos e diz que a senha não foi alterada)", [true, true], [bloco2.includes("contact=sip:sip2.exemplo.test:5070"), /senha não alterada nesta sessão/.test(bloco2)]);
  const t2 = await tronco();
  medir("2: no banco o host e a porta mudaram, e password_last4, password_encrypted, iv e tag ficaram iguais", ["sip2.exemplo.test", 5070, true, true, true, true, "false", false], [t2?.host, t2?.port, t2?.password_last4 === cifra1.last4, t2?.password_encrypted === cifra1.enc, t2?.password_iv === cifra1.iv, t2?.password_tag === cifra1.tag, ativo2, t2?.is_active]);
  await esconderSenha(p);
  await print(p, "2-trunk-sip-salvo-sem-senha-nova-200");

  // ───────────────────── 3. Controle: senha nova muda o last4 ─────────────────────
  await p.locator("#password").fill(SENHA_TRONCO_2);
  const s3 = await salvar();
  await p.waitForTimeout(1500);
  const t3 = await tronco();
  medir("3 (controle): salvar com senha nova fictícia responde 200 com a senha no corpo", [200, true], [s3.status, s3.enviouSenha]);
  medir("3 (controle): password_last4 passa a ser os últimos 4 da senha nova e a cifra muda; host e porta seguem os do passo 2", [true, true, true, "sip2.exemplo.test", 5070, false], [t3?.password_last4 === SENHA_TRONCO_2.slice(-4), t3?.password_last4 !== cifra1.last4, t3?.password_encrypted !== cifra1.enc, t3?.host, t3?.port, t3?.is_active]);
  await p.reload({ timeout: 60000 });
  await assentar(p);
  const rotulo3 = ((await p.locator('label[for="password"]').innerText().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
  medir("3 (controle): ao recarregar, a tela mostra a senha terminando nos 4 novos", true, rotulo3.includes(`termina em ${SENHA_TRONCO_2.slice(-4)}`));
  await print(p, "3-trunk-sip-senha-nova-recarregado");
  await ctx.close();

  // ───────────────────── 4. Auditoria ─────────────────────
  await new Promise((r) => setTimeout(r, 3000));
  const aud = await exigir(svc.from("api_audit_log").select("action, metadata, created_at").eq("organization_id", orgs.a).like("action", "voip_trunk.%").gte("created_at", inicio).order("created_at"), "auditoria");
  medir("4: a auditoria tem voip_trunk.created (senha alterada) e dois voip_trunk.updated, com senha_alterada false no passo 2 e true no passo 3", [["voip_trunk.created", true], ["voip_trunk.updated", false], ["voip_trunk.updated", true]], aud.map((a) => [a.action, a.metadata?.senha_alterada ?? null]));
  medir("4: a linha do passo 2 registra o host e a porta novos", ["sip2.exemplo.test", 5070], [aud[1]?.metadata?.host ?? null, aud[1]?.metadata?.port ?? null]);
  medir("4: nenhuma linha de auditoria guarda a senha fictícia", false, JSON.stringify(aud).includes(SENHA_TRONCO_1) || JSON.stringify(aud).includes(SENHA_TRONCO_2));

  medir("tronco de outra empresa: os troncos que já existiam seguem iguais (mesmas empresas, carimbo e últimos 4)", true, (await outrosTroncos([orgs.a])) === troncosNoComeco);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p47.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p47-%")).data?.length ?? null;
  const restamTroncos = orgs.a ? (await svc.from("voip_trunk_settings").select("organization_id").eq("organization_id", orgs.a)).data?.length ?? null : 0;
  const restam = restamContas + (restamOrgs ?? 0) + (restamTroncos ?? 0);
  const saidaNoFim = await contarSaidaTotal();
  const ligacoesNoFim = await contarLigacoesTotal();
  const troncosNoFim = await outrosTroncos([]);
  const qtdTroncosNoFim = (await svc.from("voip_trunk_settings").select("organization_id", { count: "exact", head: true })).count;
  const { count: saidaNaJanela } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio).eq("direction", "outbound");
  const { count: ligacoesNaJanela } = await svc.from("voice_calls").select("id", { count: "exact", head: true }).gte("created_at", inicio);
  const troncosIguais = troncosNoFim === troncosNoComeco;
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, imagem: "921eaa9", passos, naoProvado, prints, errosJs, respostas5xx, falhaGeral, saidaNoBancoNoComeco: saidaNoComeco, saidaNoBancoNoFim: saidaNoFim, saidaNaJanela: saidaNaJanela ?? null, ligacoesNoComeco, ligacoesNoFim, ligacoesNaJanela: ligacoesNaJanela ?? null, troncosNoComeco: qtdTroncosNoComeco, troncosNoFim: qtdTroncosNoFim, troncosDeOutrasEmpresasIguais: troncosIguais, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs}, troncos de prova ${restamTroncos})`);
  console.log("mensagens de saída no banco inteiro: começo", saidaNoComeco, "fim", saidaNoFim, "| criadas na janela:", saidaNaJanela ?? null);
  console.log("ligações no banco inteiro: começo", JSON.stringify(ligacoesNoComeco), "fim", JSON.stringify(ligacoesNoFim), "| criadas na janela:", ligacoesNaJanela ?? null);
  console.log("troncos no banco: começo", qtdTroncosNoComeco, "fim", qtdTroncosNoFim, "| os que já existiam seguem iguais:", troncosIguais);
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 600));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("não provado:", JSON.stringify(naoProvado));
}
