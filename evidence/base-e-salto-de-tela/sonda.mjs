// Sonda do salto de tela (CLS): para cada carga, lista o que se mexeu, de onde
// para onde, e que elemento novo entrou na página. Só navega, como a Marina.
//   node evidence/base-e-salto-de-tela/sonda.mjs <base> [sem-chave] [pasta-dos-prints]
// `sem-chave` simula a resposta da Prospecção de uma empresa sem a chave de busca.
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");
const BASE = process.argv[2];
const CONTA = "marina.sorriso@exemplo.test";
const env = Object.fromEntries((existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]));
const banco = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const CASOS = [
  ["prospeccao", "/app/prospecting", { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 }],

  ["agenda-cel", "/app/agenda", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" }],
  ["agenda-estreita-no-computador", "/app/agenda", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ["agenda-computador", "/app/agenda", { viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 }],
];
const nav = await chromium.launch();
for (const [nome, caminho, opc] of CASOS) {
  const ctx = await nav.newContext({ ...opc, locale: "pt-BR" });
  const { data, error } = await banco.auth.admin.generateLink({ type: "magiclink", email: CONTA });
  if (error) throw error;
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login/continuar?token_hash=${data.properties.hashed_token}&type=magiclink`);
  await p.locator('form[action="/auth/confirm"] button[type=submit]').click();
  await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 60000 });
  await p.addInitScript(() => {
    window.__saltos = [];
    const desc = (n) => { if (!n) return "(sem nó)"; const e = n.nodeType === 1 ? n : n.parentElement; if (!e) return "(texto)"; return `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}[${(e.getAttribute("data-testid") || "")}] .${String(e.className).slice(0, 70)} "${(e.textContent || "").trim().slice(0, 40)}"`; };
    window.__novos = [];
    const ligar = () => new MutationObserver((ms) => { const t = Math.round(performance.now()); for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) requestAnimationFrame(() => { const r = n.getBoundingClientRect(); if (r.height >= 16 && r.width > 50) window.__novos.push(`${t} ms +${Math.round(r.height)}px em y=${Math.round(r.y)}: ${desc(n)}`); }); }).observe(document.documentElement, { childList: true, subtree: true });
    if (document.documentElement) ligar(); else document.addEventListener("readystatechange", ligar, { once: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__saltos.push({ v: +e.value.toFixed(4), t: Math.round(e.startTime), s: e.sources.map((s) => ({ n: desc(s.node), de: [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map(Math.round), para: [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map(Math.round) })) }); }).observe({ type: "layout-shift", buffered: true });
  });
  // No local a rota da Prospecção responde 500 (sem o banco direto). A sonda
  // devolve o caso que reprovou no ar: organização SEM a chave de busca.
  if (nome === "prospeccao" && process.argv[3] === "sem-chave")
    await p.route("**/api/v1/prospecting*", async (rota) => {
      if (rota.request().method() !== "GET") return rota.continue();
      await new Promise((ok) => setTimeout(ok, 600));
      await rota.fulfill({ contentType: "application/json", body: JSON.stringify({ data: { configured: false, campaigns: [], candidates: [], agents: [], previa_padrao: false, personalizacao: {}, channels: [], stages: [], organization_locale: "pt-BR" } }) });
    });
  for (let i = 0; i <= 4; i++) {
    const resposta = await p.goto(`${BASE}${caminho}`, { waitUntil: "domcontentloaded" });
    const doServidor = /agenda/.test(caminho) ? ((await (resposta ? resposta.text() : Promise.resolve("")).catch(() => "")).includes("lista-do-dia") ? " servidor=dia" : " servidor=semana") : "";
    await p.waitForLoadState("networkidle").catch(() => {});
    await p.waitForTimeout(2500);
    const visao = await p.locator('[data-testid^="visao-"][aria-pressed="true"]').first().getAttribute("data-testid").catch(() => null);
    const saltos = await p.evaluate(() => window.__saltos);
    const total = saltos.reduce((a, s) => a + s.v, 0);
    if (i === 0) continue; // aquecimento
    if (i === 1 && process.argv[4]) await p.screenshot({ path: `${process.argv[4]}/${nome}.png` });
    console.log(`\n== ${nome} carga ${i}: CLS ${total.toFixed(3)} em ${saltos.length} salto(s)${visao ? ` [${visao}${doServidor}]` : ""}`);
    for (const n of (await p.evaluate(() => window.__novos)).filter((n) => !/agendamento-|coluna-dia|historico|tela-agenda/.test(n)).slice(-8)) console.log(`   novo ${n}`);
    for (const s of saltos.filter((s) => s.v >= 0.005)) { console.log(`  ${s.v} aos ${s.t} ms`); for (const o of s.s) console.log(`     ${o.n}\n       de ${o.de} para ${o.para}`); }
  }
  await ctx.close();
}
await nav.close();
