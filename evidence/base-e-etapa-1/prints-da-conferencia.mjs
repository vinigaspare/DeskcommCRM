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
const MODO = {
  desk: { viewport: { width: 1366, height: 768 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1672 / 1366 },
  estreito: { viewport: { width: 1024, height: 576 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1672 / 1024 },
  cel: { viewport: { width: 390, height: 693 }, isMobile: true, hasTouch: true, deviceScaleFactor: 941 / 390 },
};
// [arquivo, modo, caminho, ação]
const TELAS = [
  ["inicio-desk", "desk", "/app/inicio"],
  ["conversas-desk", "desk", "/app/inbox"],
  ["ajustes-desk", "desk", "/app/settings/profile"],
  ["criar-desk", "desk", "/app/inicio", "criar"],
  ["azuis-desk", "desk", "/design", "#destaque"],
  ["componentes-desk", "desk", "/design", "#componentes"],
  ["componentes-desk2", "desk", "/design", "tabela"],
  ["componentes-desk3", "desk", "/design", "progresso"],
  ["tipo-desk", "desk", "/design", "#tipo"],
  ["cabecalho-desk", "desk", "/design", "#cabecalho"],
  ["estreito-desk", "estreito", "/app/inbox"],
  ["inicio-cel", "cel", "/app/inicio"],
  ["inicio-cel2", "cel", "/app/inicio", "mais"],
  ["inicio-cel3", "cel", "/app/inicio", "criar"],
  ["conversas-cel", "cel", "/app/inbox"],
  ["ajustes-cel", "cel", "/app/settings/profile"],
  ["azuis-cel", "cel", "/design", "#destaque"],
  ["componentes-cel", "cel", "/design", "#componentes"],
  ["componentes-cel2", "cel", "/design", "folha"],
  ["tipo-cel", "cel", "/design", "#tipo"],
  ["cabecalho-cel", "cel", "/design", "#cabecalho"],
];
mkdirSync(saida, { recursive: true });
const navegador = await chromium.launch();
const erros = [];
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
    if (await pagina.getByText("Página não encontrada").count()) throw new Error(`${caminho}: página não encontrada`);
    if (!new URL(pagina.url()).pathname.startsWith(caminho)) throw new Error(`${caminho}: caiu em ${pagina.url()}`);
    if (acao === "mais") await pagina.getByRole("navigation", { name: "Navegação rápida" }).getByRole("button", { name: "Mais" }).tap();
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
