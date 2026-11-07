#!/usr/bin/env node
// Prova no ar do horário e do menu de filas, pela tela, no crm-teste.
// Contas @exemplo.test temporárias e dados fictícios na Beta. Nenhuma mensagem é enviada:
// não há WhatsApp conectado e nada aqui grava em `messages`.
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
const SAIDA = join(process.cwd(), "evidence/atendimento-horario-e-menu");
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
const URL_DB = maestro.NEXT_PUBLIC_SUPABASE_URL;
const svc = createClient(URL_DB, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const CONTAS = {
  dono: "atd.dono@exemplo.test",
  atendente: "atd.atendente@exemplo.test",
  plat: "atd.plat@exemplo.test",
};
const SUFIXO = randomBytes(3).toString("hex");
const CHAVE_MODULO = "MODULO_SETORES";
const NOME_ATENDENTE = "Atendente da Prova";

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

const ids = { usuarios: {} };
async function limpar() {
  const r = {};
  const apaga = async (tabela, id) => {
    if (id) r[`${tabela}:${id.slice(0, 6)}`] = (await svc.from(tabela).delete().eq("id", id)).error?.message ?? "ok";
  };
  for (const id of [ids.conversa1, ids.conversa2]) await apaga("conversations", id);
  for (const id of [ids.contato1, ids.contato2]) await apaga("contacts", id);
  await apaga("channel_sessions", ids.canal);
  if (ids.org) {
    r.setores = (await svc.from("attendant_sectors").delete().eq("organization_id", ids.org).like("name", `% ${SUFIXO}`)).error?.message ?? "ok";
  }
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const nossos = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const idsNossos = nossos.map((u) => u.id);
  if (idsNossos.length) {
    await svc.from("attendant_sector_members").delete().in("user_id", idsNossos);
    await svc.from("platform_admins").delete().in("user_id", idsNossos);
    r.vinculos = (await svc.from("user_organizations").delete().in("user_id", idsNossos)).error?.message ?? "ok";
  }
  for (const u of nossos) r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  return r;
}

const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));

const assinaturaDasEmpresas = async () => {
  const linhas = await exigir(svc.from("organizations").select("id, settings").order("id"), "empresas");
  return createHash("sha256").update(JSON.stringify(linhas)).digest("hex");
};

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
const print = (p, nome, inteira = false) => p.screenshot({ path: join(SAIDA, `${nome}.png`), fullPage: inteira });
const abrir = async (p, rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
};
const pedir = async (p, metodo, rota, data) => {
  const r = await p.request[metodo](`${BASE}${rota}`, { headers: { origin: BASE, "content-type": "application/json" }, data });
  return r.status();
};
const toast = (p, texto) => p.getByText(texto).first().waitFor({ timeout: 15000 }).then(() => true).catch(() => false);

const restaurar = {};
let falhaGeral = null;
let assinaturaAntes = null;
try {
  assinaturaAntes = await assinaturaDasEmpresas();
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const ORG = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  ids.org = ORG;
  const moduloAntes = await exigir(svc.from("platform_config").select("chave, valor").eq("chave", CHAVE_MODULO).maybeSingle(), "módulo antes");
  restaurar.modulo = { havia: Boolean(moduloAntes), valor: moduloAntes?.valor };
  const org = await exigir(svc.from("organizations").select("display_name, settings").eq("id", ORG).single(), "org");
  restaurar.org = { id: ORG, settings: org.settings };
  console.log("empresa:", org.display_name, "| módulo antes:", restaurar.modulo.valor ?? "sem linha");

  for (const [chave, papel, nome] of [["dono", "admin", "Dono da Prova"], ["atendente", "agent", NOME_ATENDENTE]]) {
    const criada = await exigir(svc.auth.admin.createUser({ email: CONTAS[chave], password: SENHA, email_confirm: true, user_metadata: { full_name: nome } }), `conta ${chave}`);
    ids.usuarios[chave] = criada.user.id;
    await exigir(svc.from("user_organizations").insert({ organization_id: ORG, user_id: criada.user.id, role: papel, accepted_at: new Date().toISOString() }), `vínculo ${chave}`);
  }
  const plat = await exigir(svc.auth.admin.createUser({ email: CONTAS.plat, password: SENHA, email_confirm: true }), "conta plat");
  ids.usuarios.plat = plat.user.id;
  await exigir(svc.from("platform_admins").insert({ user_id: plat.user.id, granted_by: plat.user.id, scope: "full", mfa_required: false, reason: "prova do atendimento" }), "plataforma");

  // 1. Como nasce: os dois desligados, e a tela diz como ligar o menu.
  const dono = await logado("dono");
  {
    const { p } = dono;
    await abrir(p, "/app/settings/atendimento");
    medir("horário nasce desligado", false, await p.getByTestId("horario-ativo").isChecked());
    const corpo = await p.locator("body").innerText();
    medir("módulo desligado: a tela diz como ligar", true, corpo.includes("Para ligar, peça a quem administra o servidor") && corpo.includes("Administração › Sistema"));
    medir("módulo desligado: rota do menu responde 404", 404, await pedir(p, "patch", "/api/v1/settings/menu-filas", { ativo: false }));
    await print(p, "1-nasce-desligado", true);
  }

  // 2. Quem administra a instalação liga os setores pelo painel.
  {
    const { ctx, p } = await logado("plat");
    await abrir(p, "/admin/sistema");
    const chave = p.locator("#modulo-setores");
    await chave.scrollIntoViewIfNeeded();
    if ((await chave.getAttribute("aria-checked")) !== "true") await chave.click();
    await p.waitForFunction(() => document.querySelector("#modulo-setores")?.getAttribute("aria-checked") === "true", null, { timeout: 15000 });
    await p.waitForTimeout(1500);
    await print(p, "2-painel-liga-setores");
    const linha = await exigir(svc.from("platform_config").select("valor").eq("chave", CHAVE_MODULO).maybeSingle(), "módulo depois");
    medir("painel grava o módulo ligado", "ligado", linha?.valor ?? null);
    await ctx.close();
  }

  // 3. O dono cadastra dois setores em Equipe › Setores.
  const FINANCEIRO = `Financeiro ${SUFIXO}`;
  const VENDAS = `Vendas ${SUFIXO}`;
  {
    const { p } = dono;
    await abrir(p, "/app/team?aba=setores");
    for (const nome of [FINANCEIRO, VENDAS]) {
      await p.locator("#setor-nome").fill(nome);
      await p.getByRole("button", { name: "Criar setor" }).click();
      await p.getByTestId("lista-de-setores").getByText(nome).first().waitFor({ timeout: 15000 });
    }
    await print(p, "3-setores-cadastrados");
    const setores = await exigir(svc.from("attendant_sectors").select("id, name").eq("organization_id", ORG).like("name", `% ${SUFIXO}`), "setores");
    medir("dois setores gravados na Beta", 2, setores.length);
    ids.financeiro = setores.find((s) => s.name === FINANCEIRO)?.id;
    ids.vendas = setores.find((s) => s.name === VENDAS)?.id;
  }

  // 4. Horário: as recusas da tela, depois salvar e recarregar.
  {
    const { p } = dono;
    await abrir(p, "/app/settings/atendimento");
    const botao = p.getByRole("button", { name: "Salvar horário" });
    await p.getByTestId("horario-ativo").check();
    await p.locator("#horario-texto").fill("");
    medir("ligar sem texto: botão travado", true, await botao.isDisabled());
    medir("ligar sem texto: a tela explica", true, await p.getByText("Escreva o texto da resposta para poder ligar.").isVisible());
    const TEXTO = `Recebemos sua mensagem. Voltamos às 8h. ${SUFIXO}`;
    await p.locator("#horario-texto").fill(TEXTO);
    const segunda = p.getByRole("checkbox", { name: "Segunda", exact: true });
    if (!(await segunda.isChecked())) await segunda.check();
    await p.getByLabel("Segunda: abre às").fill("18:00");
    await p.getByLabel("Segunda: fecha às").fill("08:00");
    medir("abertura depois do fechamento: botão travado", true, await botao.isDisabled());
    medir("abertura depois do fechamento: a tela explica", true, await p.getByText("O horário de abertura precisa vir antes do de fechamento.").isVisible());
    await p.getByLabel("Segunda: abre às").fill("08:00");
    await p.getByLabel("Segunda: fecha às").fill("18:00");
    const domingo = p.getByRole("checkbox", { name: "Domingo", exact: true });
    if (await domingo.isChecked()) await domingo.uncheck();
    await botao.click();
    medir("salvar horário: a tela confirma", true, await toast(p, "Horário de funcionamento salvo."));
    await print(p, "4-horario-salvo", true);
    await abrir(p, "/app/settings/atendimento");
    medir("recarregada: segue ligado e com o texto", [true, TEXTO], [await p.getByTestId("horario-ativo").isChecked(), await p.locator("#horario-texto").inputValue()]);
    medir("recarregada: domingo fechado", false, await p.getByRole("checkbox", { name: "Domingo", exact: true }).isChecked());
    const gravado = (await exigir(svc.from("organizations").select("settings").eq("id", ORG).single(), "settings")).settings?.horario_atendimento;
    medir("gravado na empresa: ativo", true, gravado?.ativo);
    medir("gravado na empresa: domingo nulo", null, gravado?.dias?.[0] ?? null);
  }

  // 5. Menu: sem opção não liga; setor sem atendente avisa; salvar e recarregar.
  {
    const { p } = dono;
    const botao = p.getByRole("button", { name: "Salvar menu" });
    await p.getByTestId("menu-filas-ativo").check();
    medir("ligar sem opção: botão travado", true, await botao.isDisabled());
    await p.getByRole("button", { name: "Incluir opção" }).click();
    const opcao0 = p.getByTestId("menu-filas-opcao-0");
    await opcao0.getByLabel("Setor da opção").selectOption({ label: FINANCEIRO });
    medir("setor sem atendente: a tela avisa", true, await p.getByText("Setor sem atendente ativo").first().isVisible());
    await p.getByRole("button", { name: "Incluir opção" }).click();
    await p.getByTestId("menu-filas-opcao-1").getByLabel("Setor da opção").selectOption({ label: VENDAS });
    await p.locator("#menu-filas-mensagem").fill("");
    medir("ligar sem mensagem: a tela explica", true, await p.getByText("Escreva as duas mensagens para poder ligar.").isVisible());
    await p.locator("#menu-filas-mensagem").fill(`Olá! Com qual setor você quer falar? ${SUFIXO}`);
    await p.locator("#menu-filas-invalida").fill("Não entendi. Responda só com o número de uma das opções.");
    await print(p, "5-menu-antes-de-salvar", true);
    await botao.click();
    medir("salvar menu: a tela confirma", true, await toast(p, "Menu de filas salvo."));
    await abrir(p, "/app/settings/atendimento");
    medir("recarregado: menu ligado", true, await p.getByTestId("menu-filas-ativo").isChecked());
    medir("recarregado: a opção 1 é o Financeiro", ids.financeiro, await p.getByTestId("menu-filas-opcao-0").getByLabel("Setor da opção").inputValue());
    const gravado = (await exigir(svc.from("organizations").select("settings").eq("id", ORG).single(), "settings")).settings;
    console.log("chaves do menu gravadas:", Object.keys(gravado?.menu_filas ?? {}).join(", "));
    medir("gravado: duas opções", 2, gravado?.menu_filas?.opcoes?.length ?? null);
  }

  // 6. Atendente entra no setor pela aba Atendimento, e o aviso do menu some.
  {
    const { p } = dono;
    await abrir(p, "/app/team?aba=atendimento");
    await p.getByRole("tab", { name: "Atendimento" }).click();
    const seletor = p.locator(`[aria-label="Setor de ${NOME_ATENDENTE}"]`);
    await seletor.waitFor({ timeout: 15000 });
    await seletor.click();
    await p.getByRole("option", { name: FINANCEIRO }).click();
    await p.waitForTimeout(2000);
    await print(p, "6-atendente-no-setor");
    const membro = await exigir(svc.from("attendant_sector_members").select("sector_id").eq("user_id", ids.usuarios.atendente).maybeSingle(), "membro");
    medir("atendente gravado no Financeiro", ids.financeiro, membro?.sector_id ?? null);
    await abrir(p, "/app/settings/atendimento");
    const aviso = await p.getByTestId("menu-filas-opcao-0").getByText("Setor sem atendente ativo").count();
    const avisoVendas = await p.getByTestId("menu-filas-opcao-1").getByText("Setor sem atendente ativo").count();
    medir("o aviso some do Financeiro e fica no Vendas", [0, 1], [aviso, avisoVendas]);
    await print(p, "7-menu-com-atendente", true);
  }

  // 7. Inbox: selo do setor e filtro, com conversas fictícias e sem mensagem nenhuma.
  {
    ids.canal = (await exigir(svc.from("channel_sessions").insert({
      organization_id: ORG,
      waha_session_name: `prova_${SUFIXO}`,
      webhook_secret_encrypted: "\\x00",
      status: "FAILED",
      status_reason: `prova_${SUFIXO}`,
    }).select("id").single(), "canal")).id;
    const contato = async (nome) => (await exigir(svc.from("contacts").insert({ organization_id: ORG, name: nome, display_name: nome }).select("id").single(), "contato")).id;
    const COM = `Cliente com setor ${SUFIXO}`;
    const SEM = `Cliente sem setor ${SUFIXO}`;
    ids.contato1 = await contato(COM);
    ids.contato2 = await contato(SEM);
    const conversa = async (contactId, setor) =>
      (await exigir(svc.from("conversations").insert({ organization_id: ORG, contact_id: contactId, channel_session_id: ids.canal, sector_id: setor, status: "open", last_message_at: new Date().toISOString() }).select("id").single(), "conversa")).id;
    ids.conversa1 = await conversa(ids.contato1, ids.financeiro);
    ids.conversa2 = await conversa(ids.contato2, null);

    const { p } = dono;
    await abrir(p, "/app/inbox");
    await p.getByText(COM).first().waitFor({ timeout: 30000 });
    const selos = p.getByTestId("selo-do-setor");
    await selos.first().waitFor({ timeout: 10000 }).catch(() => {});
    medir("o selo mostra o setor da conversa", [FINANCEIRO], await selos.allInnerTexts());
    await print(p, "8-inbox-com-selo");
    const pelaRota = await p.request.get(`${BASE}/api/v1/conversations?sector_id=${ids.financeiro}`);
    const listaDaRota = ((await pelaRota.json())?.data ?? []).map((c) => c.id);
    medir("a rota filtra por setor", [ids.conversa1], listaDaRota);
    const filtro = p.locator('[aria-label="Filtrar por setor"]');
    if (await filtro.waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) {
      await filtro.click();
      await p.getByRole("option", { name: FINANCEIRO }).click();
      await p.keyboard.press("Escape");
      await p.getByText(COM).first().waitFor({ timeout: 20000 }).catch(() => {});
      await p.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      const corpo = await p.locator("body").innerText();
      medir("filtro por setor: fica a conversa do setor", true, corpo.includes(COM));
      medir("filtro por setor: sai a outra", false, corpo.includes(SEM));
      await print(p, "9-inbox-filtrada");
    } else {
      medir("o filtro por setor aparece", true, false);
    }
  }

  // 8. Papel: atendente não configura.
  {
    const { ctx, p } = await logado("atendente");
    medir("atendente não grava o horário", 403, await pedir(p, "patch", "/api/v1/settings/horario-atendimento", { ativo: false }));
    medir("atendente não grava o menu", 403, await pedir(p, "patch", "/api/v1/settings/menu-filas", { ativo: false }));
    await ctx.close();
  }

  // 9. Celular: a tela de configuração não estoura a largura.
  {
    const { ctx, p } = await logado("dono", { width: 375, height: 812 });
    await abrir(p, "/app/settings/atendimento");
    const m = await p.evaluate(() => ({ doc: document.documentElement.scrollWidth, janela: window.innerWidth }));
    medir("375 px sem rolagem lateral", true, m.doc <= m.janela);
    console.log("largura medida:", JSON.stringify(m));
    await print(p, "10-celular", true);
    await ctx.close();
  }

  // 10. Auditoria e nenhuma mensagem.
  {
    const { data: linhas } = await svc.from("api_audit_log").select("action").eq("organization_id", ORG).gte("created_at", inicio);
    const acoes = [...new Set((linhas ?? []).map((l) => l.action))].sort();
    console.log("ações auditadas:", acoes.join(", "));
    medir("horário auditado", true, acoes.includes("settings.horario_atendimento_updated"));
    medir("menu auditado", true, acoes.some((a) => a.includes("menu_filas")));
    const { count } = await svc.from("messages").select("id", { count: "exact", head: true }).eq("organization_id", ORG).gte("created_at", inicio);
    medir("nenhuma mensagem criada na Beta durante a prova", 0, count ?? 0);
  }
  await dono.ctx.close();
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const res = {};
  if (restaurar.org) {
    res.empresa = (await svc.from("organizations").update({ settings: restaurar.org.settings }).eq("id", restaurar.org.id)).error?.message ?? "ok";
  }
  if (restaurar.modulo) {
    const b = restaurar.modulo.havia
      ? await svc.from("platform_config").update({ valor: restaurar.modulo.valor }).eq("chave", CHAVE_MODULO)
      : await svc.from("platform_config").delete().eq("chave", CHAVE_MODULO);
    res.modulo = b.error?.message ?? "ok";
  }
  const limpeza = await limpar();
  const assinaturaDepois = assinaturaAntes ? await assinaturaDasEmpresas() : null;
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restam = (lista?.users ?? []).filter((u) => u.email?.startsWith("atd.")).length;
  const falhas = passos.filter((p) => !p.ok).length;
  const volta = { todasAsEmpresasIguais: assinaturaAntes === assinaturaDepois, ...res };
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, errosJs, respostas5xx, falhaGeral, volta, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${falhas}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, contas restantes ${restam}`);
  console.log("restaurado:", JSON.stringify(volta));
  console.log("limpeza:", JSON.stringify(limpeza));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
