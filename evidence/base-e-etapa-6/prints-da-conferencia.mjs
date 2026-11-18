// Prints da conferência "Fundação no código": Marina, Clínica Sorriso, no local.
// Mesmo quadro dos desenhos aprovados: 1366x768 (computador) e 390x693 (celular).
// Uso (no diretório do projeto): node conferencia.mjs <pasta de saída>
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");

const saida = process.argv[2];
const BASE = "http://localhost:3000";
const CONTA = "marina.sorriso@exemplo.test";
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
);
const banco = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const MODO_TODOS = {
  desk: { viewport: { width: 1366, height: 768 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1672 / 1366 },
  estreito: { viewport: { width: 1024, height: 576 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1672 / 1024 },
  cel: { viewport: { width: 390, height: 693 }, isMobile: true, hasTouch: true, deviceScaleFactor: 941 / 390 },
};
// [arquivo, modo, caminho, ação]
const TODAS = [
  ["agentes-desk", "desk", "/app/ai/agents"],
  ["agentes-cel", "cel", "/app/ai/agents"],
  ["agentes-desk2", "desk", "/app/ai/agents/new"],
  ["agentes-cel2", "cel", "/app/ai/agents/new"],
  ["acompanhar-desk", "desk", "/app/ai/acompanhar"],
  ["acompanhar-cel", "cel", "/app/ai/acompanhar"],
  ["acompanhar-desk2", "desk", "/app/ai/runs"],
  ["acompanhar-cel2", "cel", "/app/ai/runs"],
  ["followups-desk", "desk", "/app/ai/followups"],
  ["followups-cel", "cel", "/app/ai/followups"],
  ["conhecimento-desk", "desk", "/app/ai/knowledge/sources"],
  ["conhecimento-cel", "cel", "/app/ai/knowledge/sources"],
  ["conhecimento-desk2", "desk", "/app/ai/memory"],
  ["conhecimento-cel2", "cel", "/app/ai/memory"],
  ["casos-desk", "desk", "/app/ai/cases"],
  ["casos-cel", "cel", "/app/ai/cases"],
  ["casos-desk2", "desk", "/app/ai/inbox"],
  ["casos-cel2", "cel", "/app/ai/inbox"],
  ["sugestoes-desk", "desk", "/app/ai/proposals"],
  ["sugestoes-cel", "cel", "/app/ai/proposals"],
  ["uso-desk", "desk", "/app/ai/usage"],
  ["uso-cel", "cel", "/app/ai/usage"],
  ["skills-desk", "desk", "/app/ai/skills"],
  ["skills-cel", "cel", "/app/ai/skills"],
  ["skills-desk2", "desk", "/app/ai/routers"],
  ["skills-cel2", "cel", "/app/ai/routers"],
  ["chaves-desk", "desk", "/app/ai/credentials"],
  ["chaves-cel", "cel", "/app/ai/credentials"],
  ["chaves-desk2", "desk", "/app/ai/providers"],
  ["chaves-cel2", "cel", "/app/ai/providers"],
  ["aviso-desk", "desk", "/app/ai/cases/avisos"],
  ["aviso-cel", "cel", "/app/ai/cases/avisos"],
  ["fluxos-desk", "desk", "/app/ai/atendimento"],
  ["fluxos-cel", "cel", "/app/ai/atendimento"],
  ["mais-desk", "desk", "/app/ai"],
  ["mais-cel", "cel", "/app/ai"],
];
const so = (process.argv[3] ?? "").split(",").filter(Boolean);
const TELAS = so.length ? TODAS.filter((t) => so.some((p) => t[0].startsWith(p))) : TODAS;
mkdirSync(saida, { recursive: true });
const navegador = await chromium.launch();
const erros = [];
const MODO = Object.fromEntries(Object.entries(MODO_TODOS).filter(([m]) => m !== "estreito" && TELAS.some((t) => t[1] === m)));
for (const modo of Object.keys(MODO)) {
  const contexto = await navegador.newContext({ ...MODO[modo], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const pagina = await contexto.newPage();
  pagina.on("pageerror", (e) => erros.push(`${modo}: ${e.message.slice(0, 160)}`));
  // Um login por vez: dois links mágicos ao mesmo tempo se invalidam.
  const { data, error } = await banco.auth.admin.generateLink({ type: "magiclink", email: CONTA });
  if (error) throw error;
  await pagina.goto(`${BASE}/login/continuar?token_hash=${data.properties.hashed_token}&type=magiclink`, { timeout: 180_000 });
  await pagina.locator('form[action="/auth/confirm"] button[type=submit]').click();
  await pagina.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 180_000 });
  for (const [arquivo, m, caminho, acao] of TELAS.filter((t) => t[1] === modo)) {
    await pagina.goto(BASE + caminho, { timeout: 180_000 });
    await pagina.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
    await pagina.waitForTimeout(2500);
    // Só existem no modo de desenvolvimento: o botão do TanStack e o selo do Next.
    await pagina.addStyleTag({ content: ".tsqd-parent-container, nextjs-portal { display: none !important; }" });
    if (await pagina.getByText("Página não encontrada").count()) { console.log("NAO ENCONTRADA", arquivo, caminho); continue; }
    if (!new URL(pagina.url()).pathname.startsWith(caminho.split("?")[0])) console.log(`  ${caminho}: caiu em ${pagina.url()}`);
    if (acao === "editor") {
      const l = pagina.locator("a[href^='/app/webhooks/automacoes/']").first();
      if (await l.count()) {
        await pagina.goto(BASE + (await l.getAttribute("href")), { timeout: 180_000 });
        await pagina.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
        await pagina.waitForTimeout(3500);
        await pagina.addStyleTag({ content: ".tsqd-parent-container, nextjs-portal { display: none !important; }" });
      } else console.log("  (sem automação para abrir)");
    } else if (acao === "previa") {
      const av = pagina.locator("button[aria-label^='Ver resumo de']").first();
      if (await av.count()) { if (modo === "cel") await av.tap(); else await av.click(); }
      else console.log("  (sem gatilho da prévia)");
      await pagina.waitForTimeout(3000);
    } else if (acao === "ficha") {
      const l = pagina.locator("a[href^='/app/contacts/']").first();
      await pagina.goto(BASE + (await l.getAttribute("href")), { timeout: 180_000 });
      await pagina.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
      await pagina.waitForTimeout(3000);
      await pagina.addStyleTag({ content: ".tsqd-parent-container, nextjs-portal { display: none !important; }" });
    } else if (acao === "abrir") {
      const linha = pagina.locator("[data-conversa-na-lista], [data-conversation-id]").first();
      if (await linha.count()) { if (modo === "cel") await linha.tap(); else await linha.click(); }
      else console.log("  (sem linha de conversa para abrir)");
      await pagina.waitForTimeout(3500);
    } else if (acao === "rolar") await pagina.evaluate(() => window.scrollBy(0, innerHeight - 140));
    else if (acao === "rolar2") await pagina.evaluate(() => window.scrollBy(0, 2 * (innerHeight - 140)));
    else if (acao === "mais") await pagina.getByRole("navigation", { name: "Navegação rápida" }).getByRole("button", { name: "Mais" }).tap();
    else if (acao === "criar") {
      const botao = pagina.getByRole("button", { name: "Criar" });
      if (modo === "cel") await botao.tap(); else await botao.click();
    } else if (acao === "tabela") await pagina.getByText("Tabela com ações em massa").scrollIntoViewIfNeeded();
    else if (acao === "progresso") await pagina.getByText("Barra e anel de progresso").evaluate((e) => e.scrollIntoView({ block: "center" }));
    else if (acao === "folha") {
      await pagina.getByRole("button", { name: "Abrir gaveta ou folha" }).scrollIntoViewIfNeeded();
      await pagina.getByRole("button", { name: "Abrir gaveta ou folha" }).tap();
    } else if (acao?.startsWith("#")) await pagina.locator(acao).evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 16));
    await pagina.waitForTimeout(900);
    await pagina.screenshot({ path: join(saida, `${arquivo}.png`) });
    console.log("ok", arquivo, new URL(pagina.url()).pathname);
  }
  await contexto.close();
}
if (erros.length) console.log("ERROS DE JS:\n" + [...new Set(erros)].join("\n"));
await navegador.close();
