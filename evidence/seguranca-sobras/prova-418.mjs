#!/usr/bin/env node
// Caça ao React #418 no crm-teste: compara a data do HTML do servidor com a da tela
// depois da hidratação, no painel da agência e na tela da empresa, em três fusos do navegador.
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
  colega: "p41.colega@exemplo.test",
  dono: "p41.dono@exemplo.test",
};


async function exigir(p, onde) {
  const { data, error } = await p;
  if (error) throw new Error(`${onde}: ${error.message}`);
  return data;
}
const orgs = {};
async function limpar() {
  const r = {};
  const { data: marcadas } = await svc.from("organizations").select("id").like("slug", "p41-%");
  for (const o of marcadas ?? []) r[`org:${o.id.slice(0, 6)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  for (const u of (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email))) {
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra:", JSON.stringify(sobra));

const ROTAS = {
  colega: ["/app", "/app/agencia", "/app/settings/tenant"],
  dono: ["/app", "/app/settings/tenant", "/app/settings/voip-trunk", "/app/inbox"],
};
const FUSOS = ["America/Sao_Paulo", "UTC", "Asia/Tokyo"];
const VOLTAS = Number(process.env.VOLTAS ?? 3);
const achados = [];
const navegador = await chromium.launch();
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  const novaOrg = async (nome, slug, extra = {}) =>
    (await exigir(svc.from("organizations").insert({ display_name: nome, legal_name: nome, slug, ...molde, ...extra }).select("id").single(), `org ${slug}`)).id;
  orgs.agencia = await novaOrg(`Agência 418 ${SUFIXO}`, `p41-ag-${SUFIXO}`, { e_agencia: true });
  orgs.cliente = await novaOrg(`Cliente 418 ${SUFIXO}`, `p41-cl-${SUFIXO}`);
  await exigir(svc.from("agencia_empresas").insert({ agencia_id: orgs.agencia, organization_id: orgs.cliente }), "ligação");
  const u = {};
  for (const k of Object.keys(CONTAS)) u[k] = (await exigir(svc.auth.admin.createUser({ email: CONTAS[k], password: SENHA, email_confirm: true }), k)).user.id;
  const agora = new Date().toISOString();
  await exigir(svc.from("user_organizations").insert([
    { organization_id: orgs.agencia, user_id: u.colega, role: "admin", accepted_at: agora, via_agencia: false },
    { organization_id: orgs.cliente, user_id: u.dono, role: "admin", accepted_at: agora, via_agencia: false },
  ]), "vínculos");

  for (const fuso of FUSOS) {
    for (const chave of Object.keys(CONTAS)) {
      const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: fuso });
      const p = await ctx.newPage();
      let rotaAtual = "/login";
      p.on("pageerror", (e) => achados.push({ tipo: "pageerror", fuso, chave, rota: rotaAtual, url: new URL(p.url()).pathname, erro: String(e.message).slice(0, 90) }));
      p.on("console", (m) => { if (m.type() === "error" && /418|425|hydrat|Hydrat/.test(m.text())) achados.push({ tipo: "console", fuso, chave, rota: rotaAtual, url: new URL(p.url()).pathname, erro: m.text().slice(0, 90) }); });
      await p.goto(`${BASE}/login`);
      await p.locator("#email").fill(CONTAS[chave]);
      await p.locator("#password").fill(SENHA);
      rotaAtual = "login→";
      await p.getByRole("button", { name: "Entrar", exact: true }).click();
      await p.waitForURL((x) => !x.pathname.startsWith("/login"), { timeout: 45000 });
      await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      for (let v = 0; v < VOLTAS; v++) {
        for (const rota of ROTAS[chave]) {
          rotaAtual = rota;
          await p.goto(`${BASE}${rota}`, { timeout: 60000 });
          await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
          await p.waitForTimeout(700);
          if (v === 0 && (rota === "/app/agencia" || rota === "/app/settings/tenant")) {
            const html = await (await p.request.get(`${BASE}${rota}`)).text();
            const doServidor = (html.match(/(Criada em|criada pela agência)[^<]{0,4}(<!-- -->)?[^<]*<[^>]*>[^<]*<\/[^>]*>(<!-- -->)?[^<]{0,30}|(Criada em|em)(<!-- -->)? ?(<!-- -->)?\d{2}\/\d{2}\/\d{4}/g) ?? []).map((x) => x.replace(/<!-- -->/g, "")).slice(0, 3);
            const datasServidor = [...html.matchAll(/\d{2}\/\d{2}\/\d{4}/g)].map((m) => m[0]);
            const datasTela = [...(await p.locator("main").innerText()).matchAll(/\d{2}\/\d{2}\/\d{4}/g)].map((m) => m[0]);
            achados.push({ tipo: "datas", fuso, chave, rota, servidor: [...new Set(datasServidor)], tela: [...new Set(datasTela)], trecho: doServidor });
          }
        }
      }
      await ctx.close();
    }
  }
} catch (e) {
  console.log("PAROU:", String(e?.message ?? e).slice(0, 300));
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restam = (lista?.users ?? []).filter((x) => x.email?.startsWith("p41.")).length;
  writeFileSync(join(SAIDA, "achados-418.json"), JSON.stringify({ achados, restam }, null, 2));
  const resumo = {};
  for (const a of achados) { const k = a.tipo === "datas" ? `datas ${a.fuso} ${a.chave} ${a.rota}: servidor ${a.servidor} tela ${a.tela}` : `${a.tipo} ${a.fuso} ${a.chave} ${a.rota} -> ${a.url}`; resumo[k] = (resumo[k] ?? 0) + 1; }
  console.log("achados:", achados.length, JSON.stringify(resumo, null, 1));
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 300), "restam:", restam);
}
