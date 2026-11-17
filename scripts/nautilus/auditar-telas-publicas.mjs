/**
 * NAUTILUS: auditoria das telas que abrem SEM entrar em conta.
 *
 * `auditar-interface-nova.mjs` entra como uma pessoa da empresa e mede as telas
 * de `/app`. As telas de fora (entrar, cadastro, recuperação de senha, central
 * de ajuda, descadastro, páginas de erro e legais) ficavam sem medida. Este
 * roteiro abre cada uma sem sessão, no computador e no celular, e reprova por:
 * acessibilidade (axe, regras sérias e críticas), estouro de largura, salto de
 * layout acima do teto, quantidade de `<h1>` diferente de um e erro de JS.
 *
 * Uso (com o app de pé):
 *   node scripts/nautilus/auditar-telas-publicas.mjs [--base http://localhost:3000] [--org clinica-sorriso] [--saida pasta]
 *
 * Não entra em conta, não envia formulário e não grava nada.
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;

const argumento = (nome, padrao) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
};
const BASE = argumento("base", "http://localhost:3000");
const ORG = argumento("org", "clinica-sorriso");
const SAIDA = resolve(argumento("saida", "auditoria-telas-publicas"));
const TETO_DE_CLS = 0.1;

export const TELAS_PUBLICAS = [
  ["entrar", "/login"],
  ["esqueci-a-senha", "/login/forgot"],
  ["nova-senha-sem-link", "/login/reset"],
  ["cadastro", "/signup"],
  ["central-de-ajuda", `/ajuda/${ORG}`],
  ["descadastro-link-invalido", "/descadastro/link-que-nao-existe"],
  ["privacidade", "/legal/privacy"],
  ["termos", "/legal/terms"],
  ["erro-403", "/403"],
  ["erro-500", "/500"],
  ["erro-503", "/503"],
  ["acesso-revogado", "/acesso-revogado"],
];

const MODO = {
  "desk-claro": { viewport: { width: 1366, height: 768 } },
  cel: { viewport: { width: 390, height: 693 }, isMobile: true, hasTouch: true },
};

mkdirSync(SAIDA, { recursive: true });
const navegador = await chromium.launch();
let reprovadas = 0;
let total = 0;
for (const modo of Object.keys(MODO)) {
  const contexto = await navegador.newContext({
    ...MODO[modo],
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  });
  const pagina = await contexto.newPage();
  const erros = [];
  pagina.on("pageerror", (e) => erros.push(e.message.slice(0, 160)));
  await pagina.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  for (const [nome, caminho] of TELAS_PUBLICAS) {
    total += 1;
    erros.length = 0;
    const problemas = [];
    const resposta = await pagina.goto(BASE + caminho, { timeout: 180_000 });
    await pagina.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
    await pagina.waitForTimeout(1200);
    const destino = new URL(pagina.url()).pathname;
    const estouro = await pagina.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (estouro > 1) problemas.push(`estoura a largura em ${estouro}px`);
    const titulos = await pagina.locator("h1").count();
    if (titulos !== 1) problemas.push(`${titulos} títulos de nível 1`);
    const cls = await pagina.evaluate(() => window.__cls);
    if (cls > TETO_DE_CLS) problemas.push(`tela pula ao carregar: CLS ${cls.toFixed(3)}`);
    const axe = await new AxeBuilder({ page: pagina }).analyze();
    for (const v of axe.violations.filter(
      (x) => x.impact === "serious" || x.impact === "critical",
    )) {
      problemas.push(
        `acessibilidade: ${v.id} (${v.nodes.length}) em ${v.nodes[0]?.target?.[0] ?? "?"}`,
      );
    }
    if (erros.length) problemas.push(`erro de JS: ${[...new Set(erros)].join(" | ")}`);
    await pagina.screenshot({ path: join(SAIDA, `${modo}--${nome}.png`) });
    const desvio = destino === caminho ? "" : `  (abriu ${destino})`;
    if (problemas.length) {
      reprovadas += 1;
      console.log(`REPROVOU ${modo.padEnd(11)} ${nome}  HTTP ${resposta?.status()}${desvio}`);
      for (const p of problemas) console.log(`         ${p}`);
    } else console.log(`ok       ${modo.padEnd(11)} ${nome}  HTTP ${resposta?.status()}${desvio}`);
  }
  await contexto.close();
}
await navegador.close();
console.log(`\n${total} telas, ${reprovadas} com problema. Prints em ${SAIDA}`);
process.exit(reprovadas ? 1 : 0);
