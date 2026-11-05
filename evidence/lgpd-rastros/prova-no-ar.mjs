#!/usr/bin/env node
// Prova no ar da migration 9931, pela tela, no crm-teste.
// Conta e contato temporários na Empresa Beta, só dado fictício. Nada na Alfa e
// nenhuma mensagem enviada: a agendada é para daqui a um ano e a sessão não envia.
// Segredos só em memória: nada aqui imprime chave, senha ou token.
// Uso, na raiz do repositório: node evidence/lgpd-rastros/prova-no-ar.mjs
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

const criados = {};
async function limpar() {
  const r = {};
  if (criados.regra) r.regra = (await svc.from("automation_rules").delete().eq("organization_id", BETA).eq("id", criados.regra)).error?.message ?? "apagada";
  if (criados.lead) r.lead = (await svc.from("crm_leads").delete().eq("organization_id", BETA).eq("id", criados.lead)).error?.message ?? "apagado";
  if (criados.conversa) r.conversa = (await svc.from("conversations").delete().eq("organization_id", BETA).eq("id", criados.conversa)).error?.message ?? "apagada";
  if (criados.contato) r.contato = (await svc.from("contacts").delete().eq("organization_id", BETA).eq("id", criados.contato)).error?.message ?? "apagado";
  if (criados.usuario) {
    await svc.from("user_organizations").delete().eq("organization_id", BETA).eq("user_id", criados.usuario);
    r.usuario = (await svc.auth.admin.deleteUser(criados.usuario)).error?.message ?? "apagado";
  }
  return r;
}

const navegador = await chromium.launch();
try {
  const { data: conta, error: erroConta } = await svc.auth.admin.createUser({ email: EMAIL, password: SENHA, email_confirm: true });
  if (erroConta) throw new Error(`conta: ${erroConta.message}`);
  criados.usuario = conta.user.id;
  await inserir("user_organizations", { user_id: criados.usuario, organization_id: BETA, role: "admin", accepted_at: new Date().toISOString() });

  const { data: sessoes } = await svc.from("channel_sessions").select("id").eq("organization_id", BETA).limit(1);
  const sessao = sessoes?.[0]?.id;
  if (!sessao) throw new Error("a Beta não tem sessão de canal");

  const contato = await inserir("contacts", { organization_id: BETA, display_name: NOME, email: `titular.${TAG}@exemplo.test` });
  criados.contato = contato.id;
  nota(`prova 9931: conta ${criados.usuario} e contato ${contato.id} na Beta. Apagar pelo id no fim.`);
  const conversa = await inserir("conversations", { organization_id: BETA, contact_id: contato.id, channel_session_id: sessao });
  criados.conversa = conversa.id;

  const { data: etapas } = await svc.from("crm_stages").select("id, pipeline_id").eq("organization_id", BETA).limit(1);
  if (!etapas?.[0]) throw new Error("a Beta não tem funil");
  const lead = await inserir("crm_leads", {
    organization_id: BETA,
    pipeline_id: etapas[0].pipeline_id,
    stage_id: etapas[0].id,
    contact_id: contato.id,
    title: NOME,
  });
  criados.lead = lead.id;

  const regra = await inserir("automation_rules", {
    organization_id: BETA,
    name: `Prova LGPD ${TAG}`,
    trigger_event: "lead.tag_added",
    actions: [],
    is_active: true,
  });
  criados.regra = regra.id;
  const execucao = await inserir("automation_rule_runs", {
    organization_id: BETA,
    rule_id: regra.id,
    status: "partial",
    actions_result: [{ type: "esperar", status: "postponed", detail: { caminho: "0", espera: "1 hora" } }],
  });
  const emUmAno = new Date(Date.now() + 365 * 86_400_000).toISOString();
  const espera = await inserir("automation_rule_waits", {
    organization_id: BETA,
    rule_id: regra.id,
    run_id: execucao.id,
    contact_id: contato.id,
    evento: { id: TAG, event_type: "lead.tag_added", payload: { texto: TEXTO }, metadata: { origem: TEXTO } },
    acoes: [],
    caminho: "0",
    retomar_em: emUmAno,
  });
  const agendada = await inserir("scheduled_messages", {
    organization_id: BETA,
    conversation_id: conversa.id,
    contact_id: contato.id,
    body: TEXTO,
    send_at: emUmAno,
    created_by: criados.usuario,
  });
  const pesquisa = await inserir("csat_surveys", {
    organization_id: BETA,
    conversation_id: conversa.id,
    contact_id: contato.id,
    service_revision: 1,
    status: "failed",
    error_message: TEXTO,
  });
  const recuperacao = await inserir("lead_recoveries", {
    organization_id: BETA,
    lead_id: lead.id,
    contact_id: contato.id,
    perdido_em: new Date().toISOString(),
    proximo_em: emUmAno,
  });
  await inserir("instagram_comentarios", { organization_id: BETA, channel_session_id: sessao, comment_id: `prova-${TAG}`, autor_id: `autor-${TAG}`, contact_id: contato.id });
  await inserir("cliques_em_links", { organization_id: BETA, contact_id: contato.id, url: `https://exemplo.test/${TAG}` });
  await inserir("site_chat_visitors", { organization_id: BETA, channel_session_id: sessao, contact_id: contato.id, conversation_id: conversa.id, token_hash: `prova-${TAG}` });

  medir("antes: comentário do Instagram existe", 1, await quantas("instagram_comentarios", contato.id));
  medir("antes: clique existe", 1, await quantas("cliques_em_links", contato.id));
  medir("antes: visitante do chat existe", 1, await quantas("site_chat_visitors", contato.id));

  const pagina = await (await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" })).newPage();
  await pagina.goto(`${BASE}/login`);
  await pagina.locator("#email").fill(EMAIL);
  await pagina.locator("#password").fill(SENHA);
  await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
  await pagina.waitForURL(/\/app/, { timeout: 60_000 });

  await pagina.goto(`${BASE}/app/contacts/${contato.id}`, { waitUntil: "networkidle" });
  await pagina.screenshot({ path: join(SAIDA, "1-contato-antes.png") });
  await pagina.getByRole("button", { name: "Anonimizar contato" }).click();
  await pagina.locator("#anon-justif").fill("Prova da migration 9931 com contato fictício");
  await pagina.getByRole("button", { name: "Continuar" }).click();
  await pagina.locator("#anon-confirm").fill("ANONIMIZAR");
  await pagina.screenshot({ path: join(SAIDA, "2-confirmacao.png") });
  await pagina.getByRole("button", { name: "Anonimizar permanentemente" }).click();

  let anonimizado = false;
  for (let i = 0; i < 40 && !anonimizado; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    anonimizado = (await umaLinha("contacts", contato.id, "is_anonymized"))?.is_anonymized === true;
  }
  medir("contato anonimizado pela tela", true, anonimizado);
  await pagina.goto(`${BASE}/app/contacts/${contato.id}`, { waitUntil: "networkidle" });
  await pagina.screenshot({ path: join(SAIDA, "3-contato-depois.png") });
  medir("o nome da prova sumiu da ficha", false, (await pagina.locator("body").innerText()).includes(NOME));

  const m = await umaLinha("scheduled_messages", agendada.id, "body, error_message, status, cancelled_at, cancel_reason");
  medir("agendada: texto redigido", "[mensagem anonimizada]", m?.body);
  medir("agendada: cancelada, não sai", "cancelled", m?.status);
  medir("agendada: motivo", "contato_anonimizado", m?.cancel_reason);
  const e = await umaLinha("automation_rule_waits", espera.id, "evento");
  medir("espera: payload do evento vazio", {}, e?.evento?.payload);
  medir("espera: metadata do evento vazio", {}, e?.evento?.metadata);
  medir("comentários do Instagram apagados", 0, await quantas("instagram_comentarios", contato.id));
  medir("cliques apagados", 0, await quantas("cliques_em_links", contato.id));
  medir("visitante do chat apagado", 0, await quantas("site_chat_visitors", contato.id));
  medir("pesquisa: erro zerado", null, (await umaLinha("csat_surveys", pesquisa.id, "error_message"))?.error_message);
  medir("recuperação: agenda encerrada", "parada", (await umaLinha("lead_recoveries", recuperacao.id, "situacao"))?.situacao);

  // A espera vence agora: o cron de verdade é quem a fecha.
  await svc.from("automation_rule_waits").update({ retomar_em: new Date(Date.now() - 1000).toISOString() }).eq("organization_id", BETA).eq("id", espera.id);
  let fechada = null;
  for (let i = 0; i < 48; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    fechada = await umaLinha("automation_rule_waits", espera.id, "status, motivo");
    if (fechada?.status === "cancelada") break;
  }
  medir("espera vencida: cancelada", "cancelada", fechada?.status);
  medir("espera vencida: motivo", "contato_anonimizado", fechada?.motivo);

  await pagina.goto(`${BASE}/app/webhooks?aba=atividade`, { waitUntil: "networkidle" });
  const linhaDaRegra = pagina.getByText(`Prova LGPD ${TAG}`).first();
  await linhaDaRegra.click({ timeout: 30_000 }).catch(() => {});
  await pagina.waitForTimeout(1500);
  await pagina.screenshot({ path: join(SAIDA, "4-atividade.png"), fullPage: true });
  medir(
    "Atividade: a frase do motivo aparece na tela",
    true,
    (await pagina.locator("body").innerText()).includes("O contato foi anonimizado durante a espera"),
  );
} catch (erro) {
  medir("a prova chegou ao fim", true, String(erro?.message ?? erro).slice(0, 300));
} finally {
  await navegador.close();
  const limpeza = await limpar();
  console.info("limpeza:", JSON.stringify(limpeza));
  nota(`prova 9931: limpeza ${JSON.stringify(limpeza)}`);
  const falhas = passos.filter((p) => !p.ok).length;
  writeFileSync(join(SAIDA, "registro.json"), `${JSON.stringify({ data: new Date().toISOString(), base: BASE, imagem: "479cb08", passos, limpeza }, null, 2)}\n`);
  console.info(`${passos.length - falhas} de ${passos.length} passaram`);
  process.exitCode = falhas ? 1 : 0;
}
