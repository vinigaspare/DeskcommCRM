#!/usr/bin/env node
// Medida só de leitura que a prova principal do lote 7 (prova-lote7.mjs) deixou para a captura:
// qual grupo do menu fica aceso na tela de revisão do acervo. Nas capturas 2-3 e 2-5 o trilho
// acendeu Ajustes e a barra de abas mostrou "Todos os ajustes", e não o grupo IA. Aqui isso é
// medido pelo navegador, comparando com a tela do acervo (Conhecimento), que é do mesmo grupo.
// Entra só com a conta de teste Beta (lida na hora, só em memória). Não cria, não muda e não
// apaga nada. Nada aqui imprime senha, token, chave nem URL de banco.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });

function contaDeTeste(prefixo) {
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo cat /opt/stack/crm-teste/.contas-teste"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const campo = (k) => {
    const l = txt.split("\n").find((x) => x.startsWith(`${prefixo}_${k}=`));
    return l ? l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") : null;
  };
  const email = campo("EMAIL");
  const senha = campo("SENHA");
  if (!email || !senha) throw new Error(`conta ${prefixo} não encontrada em .contas-teste`);
  return { email, senha };
}
const BETA = contaDeTeste("BETA");

const navegador = await chromium.launch();
const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
await p.goto(`${BASE}/login`);
await p.locator("#email").fill(BETA.email);
await p.locator("#password").fill(BETA.senha);
await p.getByRole("button", { name: "Entrar", exact: true }).click();
await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });

// Os links marcados como página atual (trilho e abas) e os textos da barra de abas do topo.
const acesos = async (rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
  return p.evaluate(() => {
    const limpo = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const atuais = [...document.querySelectorAll('a[aria-current="page"], a[aria-current="true"], [data-active="true"] a, a[data-active="true"]')].map((a) => ({ texto: limpo(a.textContent), href: a.getAttribute("href") }));
    // A barra de abas do topo: os links dentro do primeiro nav abaixo do cabeçalho.
    const navs = [...document.querySelectorAll("nav")].map((n) => [...n.querySelectorAll("a")].map((a) => limpo(a.textContent)).filter(Boolean));
    return { atuais, navs };
  });
};
const revisao = await acesos("/app/ai/knowledge/revisao");
const campanhas = await acesos("/app/calls/campanhas");
const agencia = await acesos("/app/agencia");
await navegador.close();

const aceso = (m, texto) => m.atuais.some((a) => a.texto === texto);
const abasComTodosOsAjustes = (m) => m.navs.some((n) => n.includes("Todos os ajustes"));
const medido = {
  revisao: { iaAceso: aceso(revisao, "IA"), ajustesAceso: aceso(revisao, "Ajustes") },
  campanhas: { clientesAceso: aceso(campanhas, "Clientes"), ajustesAceso: aceso(campanhas, "Ajustes"), abasDeAjustes: abasComTodosOsAjustes(campanhas) },
  agencia: { ajustesAceso: aceso(agencia, "Ajustes"), atuais: agencia.atuais },
};
console.log(JSON.stringify(medido));
writeFileSync(
  join(SAIDA, "registro-menu-grupos.json"),
  JSON.stringify({ em: new Date().toISOString(), base: BASE, medido, revisao, campanhas, agencia }, null, 2),
);
