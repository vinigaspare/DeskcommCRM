// Inventário de tipo e de altura de controles por tela (lote 5): lista cada texto
// visível com mais de 15px e cada controle com mais de 36px de altura no computador.
// Uso: node evidence/base-e-moderno/inventario.mjs <caminho> [<caminho>...]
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
    const vis = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.top < innerHeight && b.bottom > 0; };
    const tipo = {};
    for (const el of document.querySelectorAll("body *")) {
      if (!vis(el)) continue;
      const proprio = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(" ").trim();
      if (!proprio) continue;
      const s = getComputedStyle(el); const fs = parseFloat(s.fontSize);
      if (fs <= 15) continue;
      const k = `${fs}px/${s.fontWeight}`;
      (tipo[k] ??= []).push(proprio.slice(0, 22));
    }
    const ctrl = [];
    for (const el of document.querySelectorAll("button, a[role=tab], [role=tab], input, select, [role=combobox]")) {
      if (!vis(el)) continue; const b = el.getBoundingClientRect();
      if (b.height > 36.5 && b.left > 230) ctrl.push(`${Math.round(b.height)}:${(el.innerText || el.getAttribute("aria-label") || el.placeholder || "").trim().slice(0, 18)}`);
    }
    return { tipo: Object.fromEntries(Object.entries(tipo).map(([k, v]) => [k, `${v.length}× ${[...new Set(v)].slice(0, 5).join(" | ")}`])), controlesAltos: ctrl.slice(0, 25) };
  });
  console.log("=== " + caminho + "\n" + JSON.stringify(r, null, 1));
}
await nav.close();
