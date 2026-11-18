// Prints das telas públicas, sem entrar em conta nenhuma.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const saida = process.argv[2];
const BASE = "http://localhost:3000";
const MODO = {
  desk: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1672 / 1366 },
  cel: { viewport: { width: 390, height: 693 }, isMobile: true, hasTouch: true, deviceScaleFactor: 941 / 390 },
};
const TELAS = [["entrar", "/login"], ["esqueci", "/login/forgot"], ["cadastro", "/signup"], ["ajuda", "/ajuda/clinica-sorriso"], ["descadastro", "/descadastro/token-de-exemplo-que-nao-existe"]];
mkdirSync(saida, { recursive: true });
const navegador = await chromium.launch();
for (const modo of Object.keys(MODO)) {
  const contexto = await navegador.newContext({ ...MODO[modo], locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const pagina = await contexto.newPage();
  for (const [nome, caminho] of TELAS) {
    const r = await pagina.goto(BASE + caminho, { timeout: 180_000 });
    await pagina.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
    await pagina.waitForTimeout(1500);
    await pagina.addStyleTag({ content: ".tsqd-parent-container, nextjs-portal { display: none !important; }" });
    const h1 = await pagina.locator("h1").count();
    const estouro = await pagina.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await pagina.screenshot({ path: join(saida, `${nome}-${modo}.png`) });
    console.log("ok", nome, modo, r?.status(), "h1:", h1, "estouro:", estouro, new URL(pagina.url()).pathname);
  }
  await contexto.close();
}
await navegador.close();
