// Mede tamanho de letra, altura e espaçamento das peças da casca e das telas (lote 5).
// Uso: node evidence/base-e-moderno/medir.mjs <caminho>
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]));
const banco = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "http://localhost:3000";
const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: 1366, height: 768 }, locale: "pt-BR" });
const p = await ctx.newPage();
const { data } = await banco.auth.admin.generateLink({ type: "magiclink", email: "marina.sorriso@exemplo.test" });
await p.goto(`${BASE}/login/continuar?token_hash=${data.properties.hashed_token}&type=magiclink`, { timeout: 180000 });
await p.locator('form[action="/auth/confirm"] button[type=submit]').click();
await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 180000 });
for (const caminho of process.argv.slice(2)) {
  await p.goto(BASE + caminho, { timeout: 180000 });
  await p.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2000);
  const r = await p.evaluate(() => {
    const m = (el) => { if (!el) return null; const s = getComputedStyle(el); const b = el.getBoundingClientRect();
      return `${s.fontSize} w${s.fontWeight} h${Math.round(b.height)} w${Math.round(b.width)} "${(el.innerText || "").slice(0, 24).replace(/\n/g, " ")}"`; };
    const q = (s) => document.querySelector(s);
    const navItem = [...document.querySelectorAll("nav a")].find((a) => /Conversas/.test(a.innerText));
    return {
      menu: m(q("aside") ?? q("nav")), itemDoMenu: m(navItem), h1: m(q("h1")),
      abaAtiva: m(q("[aria-current='page'], [data-state='active']")),
      botaoPrincipal: m([...document.querySelectorAll("button, a")].find((b) => /Novo negócio|Nova conversa|Adicionar contato/.test(b.innerText))),
      busca: m(q("header input, [role=search] input, input[placeholder*='Peça']")),
      criar: m([...document.querySelectorAll("button")].find((b) => /^\s*Criar/.test(b.innerText))),
      corpo: getComputedStyle(document.body).fontSize,
      nomeNoCartao: m(q("[data-testid=card-nome-do-contato]")),
      valorNoCartao: m(q("[data-testid=card-valor]")),
      cartao: m(q("[role=group][aria-label^='Lead']")),
      main: (() => { const e = q("main"); if (!e) return null; const s = getComputedStyle(e); return `pad ${s.paddingTop} ${s.paddingLeft} gap ${s.gap}`; })(),
    };
  });
  console.log(caminho, JSON.stringify(r, null, 1));
}
await nav.close();
