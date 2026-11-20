// Mede, numa tela larga, se o conteúdo começa onde o título começa (lote 5).
// Uso: node evidence/base-e-moderno/alinhamento.mjs <largura> <pasta-de-prints> <caminho>...
import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]));
const banco = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const [largura, pasta, ...caminhos] = process.argv.slice(2);
mkdirSync(pasta, { recursive: true });
const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: Number(largura), height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
const { data } = await banco.auth.admin.generateLink({ type: "magiclink", email: "marina.sorriso@exemplo.test" });
await p.goto(`http://localhost:3000/login/continuar?token_hash=${data.properties.hashed_token}&type=magiclink`, { timeout: 180000 });
await p.locator('form[action="/auth/confirm"] button[type=submit]').click();
await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 180000 });
for (const c of caminhos) {
  await p.goto("http://localhost:3000" + c, { timeout: 180000 });
  await p.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2500);
  await p.addStyleTag({ content: ".tsqd-parent-container, nextjs-portal { display: none !important; }" });
  const r = await p.evaluate(() => {
    const t = document.querySelector("header[data-cabecalho-da-tela] .ds-titulo-de-tela, header[data-cabecalho-da-tela] h1");
    const main = document.querySelector("main");
    const filho = main?.firstElementChild;
    return { titulo: t ? Math.round(t.getBoundingClientRect().left) : null, conteudo: filho ? Math.round(filho.getBoundingClientRect().left) : null };
  });
  const nome = c.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
  await p.screenshot({ path: join(pasta, `${nome}.png`) });
  console.log(`${c}: título ${r.titulo} · conteúdo ${r.conteudo} · diferença ${r.conteudo - r.titulo}`);
}
await nav.close();
