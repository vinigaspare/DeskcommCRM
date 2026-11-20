import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]));
const banco = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: 1366, height: 768 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
const p = await ctx.newPage();
const { data } = await banco.auth.admin.generateLink({ type: "magiclink", email: "marina.sorriso@exemplo.test" });
await p.goto(`http://localhost:3000/login/continuar?token_hash=${data.properties.hashed_token}&type=magiclink`, { timeout: 180000 });
await p.locator('form[action="/auth/confirm"] button[type=submit]').click();
await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 180000 });
for (const c of process.argv.slice(2)) {
  const msgs = [];
  const h = (m) => { const t = m.text(); if (/Hydration|hydrat|didn't match/i.test(t)) msgs.push(t.slice(0, 1500)); };
  p.on("console", h); p.on("pageerror", (e) => /Hydration/i.test(e.message) && msgs.push("PAGEERROR " + e.message.slice(0, 1500)));
  await p.goto("http://localhost:3000" + c, { timeout: 180000 });
  await p.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(2500);
  console.log("=== " + c + " : " + msgs.length); for (const m of msgs) console.log(m);
  p.removeAllListeners("console"); p.removeAllListeners("pageerror");
}
await nav.close();
