#!/usr/bin/env node
// Prova no ar dos consertos que o E2E pediu, pela tela, no crm-teste.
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
const SAIDA = join(process.cwd(), "evidence/achados-do-e2e");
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
  dono: "ach.dono@exemplo.test",
  atendente: "ach.atendente@exemplo.test",
  leitura: "ach.leitura@exemplo.test",
  produtos: "ach.produtos@exemplo.test",
  recorte: "ach.recorte@exemplo.test",
};
const SUFIXO = randomBytes(3).toString("hex");
const CHAVE_MODULO = "MODULO_SETORES";

const passos = [];
function medir(nome, esperado, medido) {
  const ok = JSON.stringify(esperado) === JSON.stringify(medido);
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
  const apaga = async (tabela, id) => {
    if (id) r[`${tabela}:${id.slice(0, 6)}`] = (await svc.from(tabela).delete().eq("id", id)).error?.message ?? "ok";
  };
  await apaga("conversations", ids.conversa);
  await apaga("contacts", ids.contato);
  await apaga("channel_sessions", ids.canal);
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const nossos = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const idsNossos = nossos.map((u) => u.id);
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
async function logado(chave, viewport = { width: 1440, height: 900 }) {
  const ctx = await navegador.newContext({ viewport, locale: "pt-BR" });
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
  await p.waitForTimeout(700);
};
const rolagem = (p) => p.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

let falhaGeral = null;
let antes = null;
const restaurar = {};
try {
  antes = await assinatura();
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const ORG = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const m = await exigir(svc.from("platform_config").select("valor").eq("chave", CHAVE_MODULO).maybeSingle(), "módulo");
  restaurar.modulo = { havia: Boolean(m), valor: m?.valor };

  for (const [chave, papel, recorte] of [
    ["dono", "admin", null],
    ["atendente", "agent", null],
    ["leitura", "viewer", null],
    ["produtos", "agent", { preset: "simplificada", destinos: ["/app/products"] }],
    ["recorte", "agent", { preset: "simplificada", destinos: ["/app/inbox", "/app/kanban"] }],
  ]) {
    const criada = await exigir(svc.auth.admin.createUser({ email: CONTAS[chave], password: SENHA, email_confirm: true }), `conta ${chave}`);
    await exigir(svc.from("user_organizations").insert({ organization_id: ORG, user_id: criada.user.id, role: papel, accepted_at: new Date().toISOString(), ...(recorte ? { interface_settings: recorte } : {}) }), `vínculo ${chave}`);
  }
  ids.canal = (await exigir(svc.from("channel_sessions").insert({ organization_id: ORG, waha_session_name: `prova_${SUFIXO}`, webhook_secret_encrypted: "\\x00", status: "FAILED", status_reason: `prova_${SUFIXO}` }).select("id").single(), "canal")).id;
  const NOME = `Cliente ${SUFIXO}`;
  ids.contato = (await exigir(svc.from("contacts").insert({ organization_id: ORG, name: NOME, display_name: NOME }).select("id").single(), "contato")).id;
  ids.conversa = (await exigir(svc.from("conversations").insert({ organization_id: ORG, contact_id: ids.contato, channel_session_id: ids.canal, status: "open", last_message_at: new Date().toISOString() }).select("id").single(), "conversa")).id;

  // 1. Altura: a página não rola, no computador e no celular, com a faixa de canal caído na tela.
  {
    const pipeline = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", ORG).limit(1).maybeSingle(), "funil"))?.id;
    for (const [nome, viewport] of [["computador", { width: 1280, height: 800 }], ["celular", { width: 390, height: 844 }]]) {
      const { ctx, p } = await logado("dono", viewport);
      for (const [tela, rota] of [["Inbox", "/app/inbox"], ["Casos", "/app/ai/cases"], ...(pipeline ? [["Funil", `/app/pipelines/${pipeline}`]] : [])]) {
        await abrir(p, rota);
        medir(`${tela} em ${nome}: a página não rola`, true, (await rolagem(p)) <= 1);
        if (tela === "Inbox") {
          await print(p, `1-inbox-${nome}`);
          const composto = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--abas-do-grupo").trim());
          medir(`variável das abas em ${nome}`, "45px", composto);
          const altura = await p.locator("[data-abas-do-grupo]").first().evaluate((el) => el.getBoundingClientRect().height);
          medir(`altura real das abas em ${nome}`, 45, altura);
        }
      }
      await ctx.close();
    }
  }

  // 2. Topo no celular: o toque chega no menu, nada se sobrepõe, e a gaveta abre.
  for (const largura of [360, 390]) {
    const { ctx, p } = await logado("dono", { width: largura, height: 800 });
    await abrir(p, "/app/inicio");
    const menu = p.getByRole("button", { name: "Abrir navegação" });
    const r = await p.evaluate(() => {
      const topo = document.querySelector("header");
      const itens = [...topo.querySelectorAll("button, a")].filter((b) => b.getBoundingClientRect().width > 0).map((b) => ({ nome: b.getAttribute("aria-label") ?? b.textContent?.trim(), r: b.getBoundingClientRect() }));
      const sobrepostos = [];
      for (let i = 0; i < itens.length; i++)
        for (let j = i + 1; j < itens.length; j++) {
          const a = itens[i].r;
          const b = itens[j].r;
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) sobrepostos.push(`${itens[i].nome} x ${itens[j].nome}`);
        }
      return { sobrepostos, fora: itens.filter((x) => x.r.left < 0 || x.r.right > window.innerWidth).map((x) => x.nome), largura: document.documentElement.scrollWidth <= window.innerWidth };
    });
    medir(`topo em ${largura}: nada sobreposto`, [], r.sobrepostos);
    medir(`topo em ${largura}: nada fora da tela`, [], r.fora);
    medir(`topo em ${largura}: sem rolagem lateral`, true, r.largura);
    await print(p, `2-topo-${largura}`);
    await menu.click({ timeout: 8000 });
    medir(`topo em ${largura}: o menu abre a gaveta`, true, await p.getByRole("navigation", { name: "Menu principal" }).isVisible().catch(() => false));
    await p.keyboard.press("Escape");
    await p.getByRole("button", { name: /Menu do usuário/ }).click();
    medir(`topo em ${largura}: o tema está no menu do usuário`, true, await p.getByText("Tema", { exact: true }).isVisible());
    await print(p, `3-tema-no-menu-${largura}`);
    await ctx.close();
  }

  // 3. Início respeita o recorte.
  {
    const titulos = async (p) => p.locator("main h2").allInnerTexts();
    const c = await logado("atendente");
    await abrir(c.p, "/app/inicio");
    medir("interface completa: os seis blocos", 6, (await titulos(c.p)).filter((t) => ["Esperando resposta", "Tarefas de hoje", "Agenda de hoje", "Negócios parados", "Avisos", "Vendas do mês"].includes(t)).length);
    await c.ctx.close();
    const r = await logado("recorte");
    await abrir(r.p, "/app/inicio");
    medir("recorte com Conversas e Funis: só os blocos dele", ["Esperando resposta", "Negócios parados", "Vendas do mês"], (await titulos(r.p)).filter((t) => ["Esperando resposta", "Tarefas de hoje", "Agenda de hoje", "Negócios parados", "Avisos", "Vendas do mês"].includes(t)));
    await print(r.p, "4-inicio-recortado");
    await r.ctx.close();
    const s = await logado("produtos");
    await abrir(s.p, "/app");
    medir("recorte só com Produtos: a casa é Produtos", "/app/products", new URL(s.p.url()).pathname);
    await abrir(s.p, "/app/inicio");
    medir("recorte só com Produtos: Início leva a Produtos", "/app/products", new URL(s.p.url()).pathname);
    await print(s.p, "5-so-produtos");
    await s.ctx.close();
  }

  // 4. Copiloto: quem só lê não vê erro nem pede; quem atende vê.
  {
    for (const [chave, esperado] of [["leitura", 0], ["atendente", 1]]) {
      const { ctx, p } = await logado(chave);
      const pedidos = [];
      p.on("response", (r) => {
        if (r.url().includes("/copiloto")) pedidos.push(r.status());
      });
      await abrir(p, `/app/inbox?id=${ids.conversa}`);
      await p.waitForTimeout(2000);
      medir(`${chave}: bloco do Copiloto`, esperado, await p.getByTestId("copiloto").count());
      medir(`${chave}: sem mensagem de erro`, 0, await p.getByText("Não foi possível carregar o Copiloto.").count());
      medir(`${chave}: nenhum 403 do Copiloto`, 0, pedidos.filter((s) => s === 403).length);
      await print(p, `6-copiloto-${chave}`);
      await ctx.close();
    }
  }

  // 5. Cores da Agenda: medidas no navegador, com a fórmula do kit visual.
  {
    const { ctx, p } = await logado("dono");
    await abrir(p, "/app/agenda");
    const cores = await p.evaluate(() => {
      const st = getComputedStyle(document.documentElement);
      return [1, 2, 3, 4, 5, 6, 7, 8].map((i) => st.getPropertyValue(`--agenda-pessoa-${i}`).trim());
    });
    const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const rgb = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
    const lab = (h) => {
      const [r, g, b] = rgb(h);
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    };
    let menor = 9;
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) menor = Math.min(menor, Math.hypot(...lab(cores[i]).map((x, k) => x - lab(cores[j])[k])));
    const contraste = (h) => { const [r, g, b] = rgb(h); return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05); };
    console.log("cores:", cores.join(" "), "menor distância:", menor.toFixed(4));
    medir("distância mínima entre pessoas acima de 0,10", true, menor > 0.1);
    medir("inicial branca com pelo menos 4,5:1", true, cores.every((c) => contraste(c) >= 4.5));
    await print(p, "7-agenda");
    await ctx.close();
  }

  // 6. Setores: com o módulo desligado a Inbox não pede; ligado, pede.
  {
    for (const [estado, esperado] of [["desligado", 0], ["ligado", 1]]) {
      await exigir(svc.from("platform_config").upsert({ chave: CHAVE_MODULO, valor: estado }, { onConflict: "chave" }), "módulo");
      const { ctx, p } = await logado("dono");
      const pedidos = [];
      p.on("response", (r) => {
        if (r.url().includes("/api/v1/attendants/sectors")) pedidos.push(r.status());
      });
      await abrir(p, "/app/inbox");
      medir(`módulo ${estado}: pedidos de setores`, esperado, pedidos.length);
      medir(`módulo ${estado}: nenhum 404`, 0, pedidos.filter((s) => s === 404).length);
      await ctx.close();
    }
  }

  const { count } = await svc.from("messages").select("id", { count: "exact", head: true }).eq("organization_id", ORG).gte("created_at", inicio);
  medir("nenhuma mensagem criada na Beta durante a prova", 0, count ?? 0);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const res = {};
  if (restaurar.modulo) {
    const b = restaurar.modulo.havia
      ? await svc.from("platform_config").update({ valor: restaurar.modulo.valor }).eq("chave", CHAVE_MODULO)
      : await svc.from("platform_config").delete().eq("chave", CHAVE_MODULO);
    res.modulo = b.error?.message ?? "ok";
  }
  const limpeza = await limpar();
  const depois = antes ? await assinatura() : null;
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restam = (lista?.users ?? []).filter((u) => u.email?.startsWith("ach.")).length;
  const volta = { todasAsEmpresasIguais: antes === depois, ...res };
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, errosJs, respostas5xx, falhaGeral, volta, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((p) => !p.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, contas restantes ${restam}`);
  console.log("restaurado:", JSON.stringify(volta));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 300));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
