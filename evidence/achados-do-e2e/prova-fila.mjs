#!/usr/bin/env node
// Prova no ar da aba Fila para quem só lê, pela tela, no crm-teste.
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

  // A Fila de quem só lê: a aba e a lista dizem a mesma coisa, numa empresa sem agente.
  {
    const agentes = await exigir(svc.from("ai_agents").select("kind, is_active, paused_at, published_version_id").eq("organization_id", ORG).is("archived_at", null), "agentes");
    console.log("agentes na Beta:", agentes.length);
    for (const chave of ["leitura", "atendente"]) {
      const { ctx, p } = await logado(chave);
      const negadas = [];
      p.on("response", (r) => {
        if (r.status() === 403 && r.url().startsWith(BASE)) negadas.push(new URL(r.url()).pathname);
      });
      await abrir(p, "/app/inbox");
      await p.waitForTimeout(1500);
      const aba = await p.getByRole("tab", { name: /Fila/ }).first().innerText();
      const contagem = Number((aba.match(/\d+/) ?? ["-1"])[0]);
      const naLista = await p.getByText(NOME).first().isVisible().catch(() => false);
      const vazia = await p.getByText("Sem conversas por aqui").count();
      console.log(`${chave}: aba "${aba.replace(/\s+/g, " ")}"`);
      medir(`${chave}: a aba conta a conversa`, true, contagem >= 1);
      medir(`${chave}: a conversa está na lista`, true, naLista);
      medir(`${chave}: a lista não diz que está vazia`, 0, vazia);
      medir(`${chave}: nenhum 403 na Inbox`, [], [...new Set(negadas)]);
      await print(p, `8-fila-${chave}`);
      await abrir(p, `/app/inbox?id=${ids.conversa}`);
      await p.waitForTimeout(1500);
      medir(`${chave}: o topo diz que está sem responsável`, true, await p.getByText("Sem responsável").first().isVisible().catch(() => false));
      await print(p, `9-conversa-${chave}`);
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
