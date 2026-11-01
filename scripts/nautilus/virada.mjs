#!/usr/bin/env node
/**
 * NAUTILUS: a virada para a interface nova (repaginação, Etapa 15).
 *
 * A chave é `organizations.settings.interface_nova`. A virada é gradual: Alfa,
 * depois todas as empresas do crm-teste, depois o piloto. Este script mostra
 * quem está em qual interface, liga ou desliga a chave por empresa (slug) ou
 * para todas, e SEMPRE guarda o estado de antes num arquivo, para voltar atrás
 * com um comando só. Sem `--aplicar`, só mostra o que faria.
 *
 *   node scripts/nautilus/virada.mjs estado
 *   node scripts/nautilus/virada.mjs ligar empresa-beta minha-empresa            (mostra o plano)
 *   node scripts/nautilus/virada.mjs ligar --todas --aplicar                     (grava e guarda a volta)
 *   node scripts/nautilus/virada.mjs desligar empresa-beta --aplicar
 *   node scripts/nautilus/virada.mjs voltar virada-2026-11-01T12-00-00.json --aplicar
 *
 * Lê NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do ambiente ou do
 * `.env.local`. Só mexe na chave `interface_nova`: o resto de `settings` é
 * relido na hora da escrita e preservado.
 */
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { createClient } = require("@supabase/supabase-js");

const [comando, ...resto] = process.argv.slice(2);
const aplicar = resto.includes("--aplicar");
const todas = resto.includes("--todas");
const alvos = resto.filter((a) => !a.startsWith("--"));

const env = Object.fromEntries(
  (existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
);
const URL_DO_BANCO = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const CHAVE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_DO_BANCO || !CHAVE) {
  console.error("Faltam NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ambiente ou .env.local).");
  process.exit(2);
}
const banco = createClient(URL_DO_BANCO, CHAVE, { auth: { persistSession: false } });

const ligada = (settings) => Boolean(settings && typeof settings === "object" && settings.interface_nova === true);

async function empresas() {
  const { data, error } = await banco.from("organizations").select("id, slug, display_name, status, settings").order("created_at");
  if (error) throw error;
  return data;
}

async function gravar(org, valor) {
  // Relê na hora: alguém pode ter mexido em outra chave de `settings` desde a listagem.
  const { data, error } = await banco.from("organizations").select("settings").eq("id", org.id).single();
  if (error) throw error;
  const settings = { ...(data.settings ?? {}) };
  if (valor === null) delete settings.interface_nova;
  else settings.interface_nova = valor;
  const { error: erro } = await banco.from("organizations").update({ settings }).eq("id", org.id);
  if (erro) throw erro;
}

function linha(org) {
  return `${ligada(org.settings) ? "NOVA " : "hoje "}  ${org.slug.padEnd(28)} ${org.display_name ?? ""}${org.status && org.status !== "active" ? `  (${org.status})` : ""}`;
}

if (comando === "estado" || !comando) {
  const lista = await empresas();
  console.info(lista.map(linha).join("\n"));
  console.info(`\n${lista.filter((o) => ligada(o.settings)).length} de ${lista.length} empresas na interface nova.`);
  process.exit(0);
}

if (comando === "ligar" || comando === "desligar") {
  const lista = await empresas();
  const escolhidas = todas ? lista : lista.filter((o) => alvos.includes(o.slug));
  const faltam = alvos.filter((a) => !lista.some((o) => o.slug === a));
  if (faltam.length) {
    console.error(`Empresa não encontrada: ${faltam.join(", ")}`);
    process.exit(2);
  }
  if (!escolhidas.length) {
    console.error("Diga quais empresas (slug) ou use --todas.");
    process.exit(2);
  }
  const valor = comando === "ligar";
  const mudam = escolhidas.filter((o) => ligada(o.settings) !== valor);
  console.info(`${comando} a interface nova em ${mudam.length} empresa(s):\n${mudam.map(linha).join("\n") || "(nenhuma muda)"}`);
  if (!aplicar) {
    console.info("\nNada foi gravado. Repita com --aplicar para fazer.");
    process.exit(0);
  }
  const volta = mudam.map((o) => ({ id: o.id, slug: o.slug, antes: o.settings?.interface_nova ?? null }));
  const arquivo = `virada-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`;
  writeFileSync(arquivo, JSON.stringify({ comando, em: new Date().toISOString(), volta }, null, 2));
  for (const org of mudam) await gravar(org, valor);
  console.info(`\nGravado. Para voltar atrás: node scripts/nautilus/virada.mjs voltar ${arquivo} --aplicar`);
  process.exit(0);
}

if (comando === "voltar") {
  const arquivo = alvos[0];
  if (!arquivo || !existsSync(arquivo)) {
    console.error("Diga o arquivo da virada (virada-....json).");
    process.exit(2);
  }
  const { volta } = JSON.parse(readFileSync(arquivo, "utf8"));
  console.info(`voltar ${volta.length} empresa(s) ao estado de antes:\n${volta.map((v) => `  ${v.slug} -> ${v.antes === true ? "nova" : "hoje"}`).join("\n")}`);
  if (!aplicar) {
    console.info("\nNada foi gravado. Repita com --aplicar para fazer.");
    process.exit(0);
  }
  for (const v of volta) await gravar({ id: v.id }, v.antes);
  console.info("\nVoltou.");
  process.exit(0);
}

console.error("Comandos: estado | ligar <slug...|--todas> | desligar <slug...|--todas> | voltar <arquivo>  (+ --aplicar para gravar)");
process.exit(2);
