#!/usr/bin/env node
// Prova no ar, pela tela, no crm-teste: (1) a altura da tela com o aviso de canal caído,
// (2) o suporte em modo somente leitura de verdade, (3) as cores da agenda no tema escuro.
// Contas @exemplo.test temporárias e dados fictícios na Beta. Nenhuma mensagem é enviada.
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
const svc = createClient(maestro.NEXT_PUBLIC_SUPABASE_URL, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const CONTAS = {
  dono: "fx.dono@exemplo.test",
  atendente: "fx.atendente@exemplo.test",
  suporte: "fx.suporte@exemplo.test",
};
const SUFIXO = randomBytes(3).toString("hex");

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

const ids = {};
async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const nossos = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const idsNossos = nossos.map((u) => u.id);
  if (idsNossos.length) {
    r.sessoesDeSuporte = (await svc.from("platform_support_sessions").update({ ended_at: new Date().toISOString() }).in("actor_user_id", idsNossos).is("ended_at", null)).error?.message ?? "ok";
    r.admins = (await svc.from("platform_admins").delete().in("user_id", idsNossos)).error?.message ?? "ok";
  }
  const apaga = async (tabela, id) => {
    if (id) r[`${tabela}:${id.slice(0, 6)}`] = (await svc.from(tabela).delete().eq("id", id)).error?.message ?? "ok";
  };
  await apaga("conversations", ids.conversa);
  await apaga("contacts", ids.contato);
  await apaga("channel_sessions", ids.canal);
  if (idsNossos.length) r.vinculos = (await svc.from("user_organizations").delete().in("user_id", idsNossos)).error?.message ?? "ok";
  for (const u of nossos) r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  return r;
}
const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));

const assinatura = async () =>
  createHash("sha256").update(JSON.stringify(await exigir(svc.from("organizations").select("id, settings, interface_settings").order("id"), "empresas"))).digest("hex");

const navegador = await chromium.launch();
const errosJs = [];
const respostas5xx = [];
const CELULAR = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
async function logado(chave, viewport = DESKTOP) {
  const ctx = await navegador.newContext({ viewport, locale: "pt-BR", ...(viewport.width < 768 ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave}: ${String(e.message).slice(0, 160)}`));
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
  await p.waitForTimeout(1200);
};
const medidas = (p) =>
  p.evaluate(() => {
    const faixas = getComputedStyle(document.documentElement).getPropertyValue("--faixas-de-cima").trim();
    const caixa = document.querySelector('[class*="sticky top-0 z-50"]');
    return {
      rolagem: document.documentElement.scrollHeight - window.innerHeight,
      faixasDeCima: faixas,
      alturaDaFaixa: caixa ? Math.round(caixa.getBoundingClientRect().height) : 0,
    };
  });
const naTela = (p, seletor) =>
  p.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { topo: Math.round(r.top), base: Math.round(r.bottom), altura: window.innerHeight, dentro: r.top >= 0 && r.bottom <= window.innerHeight };
  }, seletor);

let falhaGeral = null;
let antes = null;
try {
  antes = await assinatura();
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const ORG = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;

  const usuarios = {};
  for (const [chave, papel] of [["dono", "admin"], ["atendente", "agent"], ["suporte", null]]) {
    const criada = await exigir(svc.auth.admin.createUser({ email: CONTAS[chave], password: SENHA, email_confirm: true }), `conta ${chave}`);
    usuarios[chave] = criada.user.id;
    if (papel) await exigir(svc.from("user_organizations").insert({ organization_id: ORG, user_id: criada.user.id, role: papel, accepted_at: new Date().toISOString() }), `vínculo ${chave}`);
  }
  await exigir(svc.from("platform_admins").insert({ user_id: usuarios.suporte, granted_by: usuarios.suporte, mfa_required: false, reason: `prova temporária ${SUFIXO}` }), "admin temporário");

  // Canal caído com apelido e número fictício: é o que a faixa anuncia (sem os dois, ela o ignora).
  ids.canal = (await exigir(svc.from("channel_sessions").insert({ organization_id: ORG, waha_session_name: `prova_${SUFIXO}`, display_name: `Número de prova ${SUFIXO}`, phone_number: "5500000000000", webhook_secret_encrypted: "\\x00", status: "FAILED", status_reason: `prova_${SUFIXO}` }).select("id, provider").single(), "canal")).id;
  const NOME = `Cliente ${SUFIXO}`;
  ids.contato = (await exigir(svc.from("contacts").insert({ organization_id: ORG, name: NOME, display_name: NOME }).select("id").single(), "contato")).id;
  ids.conversa = (await exigir(svc.from("conversations").insert({ organization_id: ORG, contact_id: ids.contato, channel_session_id: ids.canal, status: "open", last_message_at: new Date().toISOString() }).select("id").single(), "conversa")).id;
  const pipeline = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", ORG).limit(1), "funil"))[0]?.id;

  // 1. Altura com o aviso de canal caído, no celular e no computador.
  for (const [rotulo, viewport] of [["celular", CELULAR], ["computador", DESKTOP]]) {
    const { ctx, p } = await logado("atendente", viewport);
    const rotas = [["inbox", "/app/inbox"], ["casos", "/app/ai/cases"], ...(pipeline ? [["funil", `/app/pipelines/${pipeline}`]] : [])];
    for (const [nome, rota] of rotas) {
      await abrir(p, rota);
      const aviso = await p.getByText(`Número de prova ${SUFIXO}`).first().isVisible().catch(() => false);
      const m = await medidas(p);
      medir(`${rotulo} ${nome}: o aviso de canal caído está na tela`, true, aviso);
      medir(`${rotulo} ${nome}: a faixa publica a própria altura`, "igual à faixa", m, (x) => x.alturaDaFaixa > 0 && parseInt(x.faixasDeCima, 10) === x.alturaDaFaixa);
      medir(`${rotulo} ${nome}: a página não rola`, 0, m.rolagem, (x) => x <= 0);
      await print(p, `faixa-${rotulo}-${nome}`);
    }
    await abrir(p, `/app/inbox?id=${ids.conversa}`);
    await p.waitForTimeout(1500);
    const campo = await naTela(p, "textarea");
    medir(`${rotulo} conversa: o campo de escrever cabe na tela`, true, campo, (x) => x?.dentro === true);
    medir(`${rotulo} conversa: a página não rola`, 0, (await medidas(p)).rolagem, (x) => x <= 0);
    await print(p, `faixa-${rotulo}-conversa`);
    await ctx.close();
  }

  // 2. Suporte somente leitura, iniciado pela tela do administrador de plataforma.
  {
    const { ctx, p } = await logado("suporte", DESKTOP);
    const respostas = [];
    p.on("response", (r) => {
      const u = new URL(r.url());
      if (u.origin === BASE && u.pathname.startsWith("/api/")) respostas.push({ metodo: r.request().method(), caminho: u.pathname, status: r.status() });
    });
    await abrir(p, `/admin/tenants/${ORG}`);
    await print(p, "suporte-1-admin");
    await p.getByRole("button", { name: /Acompanhar/ }).first().click();
    await p.getByRole("checkbox").check();
    await print(p, "suporte-2-confirmar");
    await p.getByRole("button", { name: "Confirmar e entrar" }).click();
    await p.waitForURL((u) => u.pathname.startsWith("/app"), { timeout: 45000 });
    await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1500);
    const inicioSuporte = respostas.find((r) => r.caminho.endsWith("/impersonate") && r.metodo === "POST");
    medir("suporte: a tela iniciou o acompanhamento", 200, inicioSuporte?.status ?? null);
    medir("suporte: a faixa diz somente leitura", true, await p.getByText(`Suporte à organização`).first().isVisible().catch(() => false) && (await p.getByText(/Somente leitura/).first().isVisible().catch(() => false)));
    const sessao = await exigir(svc.from("platform_support_sessions").select("access_mode, ended_at").eq("actor_user_id", usuarios.suporte).is("ended_at", null), "sessão");
    medir("suporte: o banco registra uma sessão somente leitura", [{ access_mode: "support_readonly", ended_at: null }], sessao);

    await abrir(p, `/app/inbox?id=${ids.conversa}`);
    await p.waitForTimeout(2500);
    const copiloto = p.getByTestId("copiloto");
    const temCopiloto = await copiloto.count();
    const erroCopiloto = await p.getByText("Não foi possível carregar o Copiloto.").count();
    const respCopiloto = respostas.filter((r) => r.caminho.endsWith("/copiloto")).map((r) => r.status);
    medir("suporte: o Copiloto some para quem só lê, como o PR #18 decidiu", 0, temCopiloto);
    medir("suporte: o Copiloto não mostra erro", 0, erroCopiloto);
    medir("suporte: a tela nem chama a rota do Copiloto", [], [...new Set(respCopiloto)]);
    const m = await medidas(p);
    medir("suporte: com as duas faixas a página não rola", 0, m.rolagem, (x) => x <= 0);
    medir("suporte: as duas faixas são descontadas juntas", "igual à faixa", m, (x) => x.alturaDaFaixa > 0 && parseInt(x.faixasDeCima, 10) === x.alturaDaFaixa);
    await print(p, "suporte-3-conversa");

    // Uma escrita tentada pela própria sessão de suporte: tem de voltar 403 e não criar nada.
    const tentativa = await p.evaluate(async (orgNome) => {
      const r = await fetch("/api/v1/contacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: `Não deveria existir ${orgNome}` }) });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, codigo: j?.error?.code ?? null };
    }, SUFIXO);
    medir("suporte: criar contato é recusado", { status: 403, codigo: "forbidden" }, tentativa);
    const criados = await exigir(svc.from("contacts").select("id").eq("organization_id", ORG).ilike("name", `%${SUFIXO}%`).neq("id", ids.contato), "contatos novos");
    medir("suporte: nenhum contato foi criado", 0, criados.length);

    await p.getByRole("button", { name: "Sair do acompanhamento" }).click();
    await p.waitForTimeout(3000);
    const depois = await exigir(svc.from("platform_support_sessions").select("id").eq("actor_user_id", usuarios.suporte).is("ended_at", null), "sessão depois");
    medir("suporte: sair encerra a sessão", 0, depois.length);
    await print(p, "suporte-4-saiu");
    await ctx.close();
  }

  // 3. Cores da agenda nos dois temas, na vitrine do crm-teste.
  {
    const { ctx, p } = await logado("dono", DESKTOP);
    await abrir(p, "/vitrine-agenda");
    await p.evaluate(() => { try { localStorage.removeItem("deskcomm-theme"); } catch {} });
    await p.reload();
    await p.waitForTimeout(1500);
    const medirTrilhas = () => p.evaluate(() => {
      const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      const parse = (css) => css.match(/rgba?\(([^)]+)\)/)[1].split(",").map((n) => parseFloat(n));
      const oklab = (css) => {
        const [r8, g8, b8] = parse(css); const r = lin(r8), g = lin(g8), b = lin(b8);
        const l = Math.cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b);
        const m = Math.cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b);
        const s = Math.cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b);
        return [0.2104542553*l + 0.7936177850*m - 0.0040720468*s, 1.9779984951*l - 2.4285922050*m + 0.4505937099*s, 0.0259040371*l + 0.7827717662*m - 0.8086757660*s];
      };
      const lum = (css) => { const [r, g, b] = parse(css); return 0.2126*lin(r) + 0.7152*lin(g) + 0.0722*lin(b); };
      const fundoEfetivo = (el) => { let n = el.parentElement; while (n) { const c = getComputedStyle(n).backgroundColor; if (c && c !== "transparent" && !/rgba\(0,\s*0,\s*0,\s*0\)/.test(c)) return c; n = n.parentElement; } return getComputedStyle(document.body).backgroundColor; };
      const cores = []; let fundo = null;
      for (let t = 1; t <= 8; t++) { const el = document.querySelector(`[data-testid="swatch-${t}"]`); if (!el) return { erro: `swatch ${t} ausente` }; cores.push(getComputedStyle(el).backgroundColor); if (fundo === null) fundo = fundoEfetivo(el); }
      let menor = Infinity, par = null;
      for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { const a = oklab(cores[i]), b = oklab(cores[j]); const d = Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]); if (d < menor) { menor = d; par = [i + 1, j + 1]; } }
      const lf = lum(fundo);
      const contrastes = cores.map((c) => { const lc = lum(c); return (Math.max(lc, lf) + 0.05) / (Math.min(lc, lf) + 0.05); });
      return { tema: document.documentElement.getAttribute("data-theme"), menorDistancia: Number(menor.toFixed(4)), par, menorContraste: Number(Math.min(...contrastes).toFixed(2)) };
    });
    const claro = await medirTrilhas();
    await print(p, "agenda-claro");
    await p.getByTestId("alternar-tema").click();
    await p.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "dark", null, { timeout: 15000 });
    await p.waitForTimeout(800);
    const escuro = await medirTrilhas();
    await print(p, "agenda-escuro");
    console.log("trilhas:", JSON.stringify({ claro, escuro }));
    for (const [nome, m] of [["claro", claro], ["escuro", escuro]]) {
      medir(`agenda ${nome}: nenhum par de cores fica perto demais`, "> 0,10", m.menorDistancia, (x) => x > 0.1);
      medir(`agenda ${nome}: toda cor passa em 3:1 contra o fundo`, ">= 3", m.menorContraste, (x) => x >= 3);
    }
    medir("agenda: o tema escuro foi mesmo aplicado", "dark", escuro.tema);
    await ctx.close();
  }

  const { count } = await svc.from("messages").select("id", { count: "exact", head: true }).eq("organization_id", ORG).gte("created_at", inicio);
  medir("nenhuma mensagem criada na Beta durante a prova", 0, count ?? 0);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const depois = antes ? await assinatura() : null;
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restam = (lista?.users ?? []).filter((u) => u.email?.startsWith("fx.")).length;
  const { count: adminsDeProva } = await svc.from("platform_admins").select("user_id", { count: "exact", head: true }).ilike("reason", "prova temporária%");
  const volta = { todasAsEmpresasIguais: antes === depois, adminsDeProvaRestantes: adminsDeProva ?? null };
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, errosJs, respostas5xx, falhaGeral, volta, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((p) => !p.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, contas restantes ${restam}`);
  console.log("restaurado:", JSON.stringify(volta));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 400));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
