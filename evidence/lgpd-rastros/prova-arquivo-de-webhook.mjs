#!/usr/bin/env node
// Prova no ar da migration 9934, no crm-teste, anonimizando pela tela.
// Conta e contato temporários na Empresa Beta, só dado fictício. Nada na Alfa e nenhuma
// mensagem enviada. As linhas do arquivo nascem como `processed`, então o webhook-replay
// não as pega; por isso a linha na fila não entra aqui, e é medida em
// tests/invariants/lgpd-arquivo-de-webhook-do-contato-anonimizado.test.ts.
// Segredos só em memória. Uso, na raiz: node evidence/lgpd-rastros/prova-arquivo-de-webhook.mjs
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");

const BASE = "https://crm-teste.maestroestrategia.com";
const BETA = "4fe8983d-31be-497c-9e8a-909ebf0056e0";
const SAIDA = join(process.cwd(), "evidence/lgpd-rastros");
const NOTA = process.env.NOTA_DA_PROVA;

function doServidor(arquivo) {
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo cat /opt/stack/crm-teste/${arquivo}`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return Object.fromEntries(
    txt
      .split("\n")
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
  );
}
const maestro = doServidor(".env.maestro");
const segredos = doServidor(".env.segredos");
const svc = createClient(maestro.NEXT_PUBLIC_SUPABASE_URL, segredos.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const TAG = randomBytes(3).toString("hex");
const EMAIL = `prova.lgpd.${TAG}@exemplo.test`;
const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const NOME = `Prova LGPD ${TAG}`;
const TEXTO = `Texto fictício da prova ${TAG}`;

const passos = [];
function medir(nome, esperado, medido) {
  const ok = JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.info(`${ok ? "ok   " : "FALHA"} ${nome}: ${JSON.stringify(medido)}`);
}
function nota(texto) {
  if (NOTA) appendFileSync(NOTA, `- ${new Date().toISOString()} ${texto}\n`);
}
async function inserir(tabela, linha) {
  const { data, error } = await svc.from(tabela).insert(linha).select().single();
  if (error) throw new Error(`semear ${tabela}: ${error.message}`);
  return data;
}
async function umaLinha(tabela, id, colunas) {
  const { data, error } = await svc.from(tabela).select(colunas).eq("organization_id", BETA).eq("id", id).maybeSingle();
  if (error) throw new Error(`ler ${tabela}: ${error.message}`);
  return data;
}
async function quantas(tabela, contato) {
  const { count, error } = await svc
    .from(tabela)
    .select("id", { count: "exact", head: true })
    .eq("organization_id", BETA)
    .eq("contact_id", contato);
  if (error) throw new Error(`contar ${tabela}: ${error.message}`);
  return count;
}

const criados = { linhas: [] };
async function limpar() {
  const r = {};
  if (criados.linhas.length) r.linhas = (await svc.from("webhook_events_log").delete().eq("organization_id", BETA).in("id", criados.linhas)).error?.message ?? "apagadas";
  if (criados.contato) r.contato = (await svc.from("contacts").delete().eq("organization_id", BETA).eq("id", criados.contato)).error?.message ?? "apagado";
  if (criados.usuario) {
    await svc.from("user_organizations").delete().eq("organization_id", BETA).eq("user_id", criados.usuario);
    r.usuario = (await svc.auth.admin.deleteUser(criados.usuario)).error?.message ?? "apagado";
  }
  return r;
}

const digitos = (n) => Array.from(randomBytes(n), (b) => String(b % 10)).join("");
const FONE = `55119${"8"}${digitos(7)}`;
const FONE_VIZINHO = `55119${"7"}${digitos(7)}`;
const LID = `9934${digitos(10)}`;

async function arquivar(externalId, corpo, provider = "waha") {
  const l = await inserir("webhook_events_log", {
    organization_id: BETA,
    provider,
    event_type: "prova.9934",
    external_id: externalId,
    raw_body: corpo,
    payload_parsed: { corpo },
    headers: { origem: "prova" },
    valid_signature: true,
    status: "processed",
  });
  criados.linhas.push(l.id);
  return l.id;
}
const ler = (id) => umaLinha("webhook_events_log", id, "provider, event_type, external_id, raw_body, payload_parsed, headers, archived_at, status, valid_signature");

const navegador = await chromium.launch();
try {
  const { data: conta, error: erroConta } = await svc.auth.admin.createUser({ email: EMAIL, password: SENHA, email_confirm: true });
  if (erroConta) throw new Error(`conta: ${erroConta.message}`);
  criados.usuario = conta.user.id;
  await inserir("user_organizations", { user_id: criados.usuario, organization_id: BETA, role: "admin", accepted_at: new Date().toISOString() });

  const contato = await inserir("contacts", { organization_id: BETA, display_name: NOME, email: `titular.${TAG}@exemplo.test` });
  criados.contato = contato.id;
  nota(`prova 9934: conta ${criados.usuario} e contato ${contato.id} na Beta. Apagar pelo id no fim.`);
  const { error: erroFicha } = await svc.from("contacts").update({ phone_number: `+${FONE}`, source_metadata: { waha_lid: `${LID}@lid` } }).eq("organization_id", BETA).eq("id", contato.id);
  if (erroFicha) throw new Error(`ficha: ${erroFicha.message}`);

  const porTelefone = await arquivar(`false_${FONE}@c.us_A`, JSON.stringify({ from: `${FONE}@c.us`, body: TEXTO }));
  const porLid = await arquivar(`false_${LID}@lid_B`, JSON.stringify({ from: `${LID}@lid` }));
  const porEmail = await arquivar(null, JSON.stringify({ email: contato.email }), "generic");
  const vizinho = await arquivar(`false_${FONE_VIZINHO}@c.us_C`, JSON.stringify({ from: `${FONE_VIZINHO}@c.us`, body: TEXTO }));
  medir("antes: o telefone está no external_id", true, (await ler(porTelefone))?.external_id?.includes(FONE));
  medir("antes: o texto está no corpo", true, (await ler(porTelefone))?.raw_body?.includes(TEXTO));

  const pagina = await (await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" })).newPage();
  await pagina.goto(`${BASE}/login`);
  await pagina.locator("#email").fill(EMAIL);
  await pagina.locator("#password").fill(SENHA);
  await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
  await pagina.waitForURL(/\/app/, { timeout: 60_000 });
  await pagina.goto(`${BASE}/app/contacts/${contato.id}`, { waitUntil: "networkidle" });
  await pagina.getByRole("button", { name: "Anonimizar contato" }).click();
  await pagina.locator("#anon-justif").fill("Prova da migration 9934 com contato fictício");
  await pagina.getByRole("button", { name: "Continuar" }).click();
  await pagina.locator("#anon-confirm").fill("ANONIMIZAR");
  await pagina.getByRole("button", { name: "Anonimizar permanentemente" }).click();
  let anonimizado = false;
  for (let i = 0; i < 40 && !anonimizado; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    anonimizado = (await umaLinha("contacts", contato.id, "is_anonymized"))?.is_anonymized === true;
  }
  medir("contato anonimizado pela tela", true, anonimizado);

  const a = await ler(porTelefone);
  medir("por telefone: external_id zerado", null, a?.external_id);
  medir("por telefone: corpo zerado", null, a?.raw_body);
  medir("por telefone: payload zerado", null, a?.payload_parsed);
  medir("por telefone: cabeçalhos zerados", null, a?.headers);
  medir("por telefone: carimbo gravado", true, Boolean(a?.archived_at));
  medir("por telefone: o índice forense fica", ["waha", "prova.9934", "processed", true], [a?.provider, a?.event_type, a?.status, a?.valid_signature]);
  const b = await ler(porLid);
  medir("por wa_lid: external_id e corpo zerados", [null, null], [b?.external_id, b?.raw_body]);
  medir("por e-mail: corpo zerado", null, (await ler(porEmail))?.raw_body);
  const v = await ler(vizinho);
  medir("vizinho: external_id intacto", true, v?.external_id?.includes(FONE_VIZINHO));
  medir("vizinho: corpo intacto", true, v?.raw_body?.includes(TEXTO));
} catch (erro) {
  medir("a prova chegou ao fim", true, String(erro?.message ?? erro).slice(0, 300));
} finally {
  await navegador.close();
  const limpeza = await limpar();
  console.info("limpeza:", JSON.stringify(limpeza));
  nota(`prova 9934: limpeza ${JSON.stringify(limpeza)}`);
  const falhas = passos.filter((p) => !p.ok).length;
  writeFileSync(join(SAIDA, "registro-arquivo-de-webhook.json"), `${JSON.stringify({ data: new Date().toISOString(), base: BASE, imagem: "054d7c4", passos: passos.map(({ nome, ok }) => ({ nome, ok })), limpeza }, null, 2)}\n`);
  console.info(`${passos.length - falhas} de ${passos.length} passaram`);
  process.exitCode = falhas ? 1 : 0;
}
