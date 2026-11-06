#!/usr/bin/env node
// Prova no ar das migrations 9932 e da correção da prospecção, no crm-teste.
// Conta, contato e campanha temporários na Empresa Beta, só dado fictício. Nada na Alfa.
// Nenhuma mensagem é enviada, nenhum modelo de IA é chamado e o agente fica pausado,
// sem publicar nem mexer no roteamento. Os eventos semeados nascem como `done`, então
// nenhum consumidor os pega. Segredos só em memória.
// Não cria mensagem: uma mensagem nova poderia acionar agente. O ramo do gatilho de
// `messages` é provado por tests/invariants/lgpd-eventos-do-contato-anonimizado.test.ts.
// Uso, na raiz do repositório: node evidence/lgpd-rastros/prova-event-log-e-agente.mjs
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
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

const criados = { eventos: [] };
async function limpar() {
  const r = {};
  if (criados.agente) r.agente = (await svc.from("ai_agents").delete().eq("organization_id", BETA).eq("id", criados.agente)).error?.message ?? "apagado";
  if (criados.campanha) r.campanha = (await svc.from("prospecting_campaigns").delete().eq("organization_id", BETA).eq("id", criados.campanha)).error?.message ?? "apagada";
  if (criados.eventos.length) r.eventos = (await svc.from("event_log").delete().eq("organization_id", BETA).in("id", criados.eventos)).error?.message ?? "apagados";
  if (criados.lead) r.lead = (await svc.from("crm_leads").delete().eq("organization_id", BETA).eq("id", criados.lead)).error?.message ?? "apagado";
  if (criados.conversa) r.conversa = (await svc.from("conversations").delete().eq("organization_id", BETA).eq("id", criados.conversa)).error?.message ?? "apagada";
  if (criados.contato) r.contato = (await svc.from("contacts").delete().eq("organization_id", BETA).eq("id", criados.contato)).error?.message ?? "apagado";
  if (criados.usuario) {
    await svc.from("user_organizations").delete().eq("organization_id", BETA).eq("user_id", criados.usuario);
    r.usuario = (await svc.auth.admin.deleteUser(criados.usuario)).error?.message ?? "apagado";
  }
  return r;
}

async function semearEvento(entity_kind, entity_id, event_type, payload) {
  const linha = await inserir("event_log", { organization_id: BETA, entity_kind, entity_id, event_type, payload, status: "done", last_error: TEXTO });
  criados.eventos.push(linha.id);
  return linha.id;
}
const lerEvento = (id) => umaLinha("event_log", id, "payload, last_error, status");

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
  nota(`prova 9932: conta ${criados.usuario} e contato ${contato.id} na Beta. Apagar pelo id no fim.`);
  const conversa = await inserir("conversations", { organization_id: BETA, contact_id: contato.id, channel_session_id: sessao });
  criados.conversa = conversa.id;

  const { data: etapas } = await svc.from("crm_stages").select("id, pipeline_id").eq("organization_id", BETA).order("position", { ascending: true }).limit(2);
  if (!etapas?.[0]) throw new Error("a Beta não tem funil");
  const etapasDoFunil = etapas.filter((e) => e.pipeline_id === etapas[0].pipeline_id);
  const lead = await inserir("crm_leads", {
    organization_id: BETA,
    pipeline_id: etapas[0].pipeline_id,
    stage_id: etapas[0].id,
    contact_id: contato.id,
    title: NOME,
  });
  criados.lead = lead.id;

  const evContato = await semearEvento("contact", contato.id, "contact.prova", { text: TEXTO, phone_number: "+5500000000000", rule_id: TAG });
  const evLead = await semearEvento("crm_lead", lead.id, "lead.prova", { title: NOME, ancora: TAG });
  const evConversa = await semearEvento("conversation", conversa.id, "conversation.prova", { body_preview: TEXTO, metadata: { origem: TEXTO }, marca: TAG });
  medir("antes: o texto está no evento do contato", TEXTO, (await lerEvento(evContato))?.payload?.text);

  const pagina = await (await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" })).newPage();
  await pagina.goto(`${BASE}/login`);
  await pagina.locator("#email").fill(EMAIL);
  await pagina.locator("#password").fill(SENHA);
  await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
  await pagina.waitForURL(/\/app/, { timeout: 60_000 });

  await pagina.goto(`${BASE}/app/contacts/${contato.id}`, { waitUntil: "networkidle" });
  await pagina.getByRole("button", { name: "Anonimizar contato" }).click();
  await pagina.locator("#anon-justif").fill("Prova da migration 9932 com contato fictício");
  await pagina.getByRole("button", { name: "Continuar" }).click();
  await pagina.locator("#anon-confirm").fill("ANONIMIZAR");
  await pagina.getByRole("button", { name: "Anonimizar permanentemente" }).click();

  let anonimizado = false;
  for (let i = 0; i < 40 && !anonimizado; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    anonimizado = (await umaLinha("contacts", contato.id, "is_anonymized"))?.is_anonymized === true;
  }
  medir("contato anonimizado pela tela", true, anonimizado);

  const a = await lerEvento(evContato);
  medir("evento do contato: sem o texto", undefined, a?.payload?.text);
  medir("evento do contato: sem o telefone", undefined, a?.payload?.phone_number);
  medir("evento do contato: a chave da trava fica", TAG, a?.payload?.rule_id);
  medir("evento do contato: erro zerado", null, a?.last_error);
  medir("evento do contato: status não muda", "done", a?.status);
  const b = await lerEvento(evLead);
  medir("evento do negócio: sem o título", undefined, b?.payload?.title);
  medir("evento do negócio: a âncora fica", TAG, b?.payload?.ancora);
  const c = await lerEvento(evConversa);
  medir("evento da conversa: sem o texto", undefined, c?.payload?.body_preview);
  medir("evento da conversa: sem o metadata", undefined, c?.payload?.metadata);
  medir("evento da conversa: o resto fica", TAG, c?.payload?.marca);

  // A prospecção: a segunda chamada é a que recebia 409 antes da correção.
  const campanha = await inserir("prospecting_campaigns", { organization_id: BETA, request_id: randomUUID(), name: `Prova ${TAG}`, search: {} });
  criados.campanha = campanha.id;
  const corpo = {
    request_id: randomUUID(),
    campaign_id: campanha.id,
    name: `Agente prova ${TAG}`,
    tone: "cordial",
    enable_router_continuity: false,
    instruction: "Prova fictícia, este agente fica pausado e não atende ninguém.",
    qualification: "Prova fictícia, sem critério real de qualificação.",
    channel_session_id: sessao,
    pipeline_id: etapas[0].pipeline_id,
    stage_id: etapas[0].id,
    qualified_stage_id: (etapasDoFunil[1] ?? etapas[0]).id,
  };
  const chamar = () =>
    pagina.evaluate(async (b) => {
      const r = await fetch("/api/v1/prospecting/agents/prepare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
      return { status: r.status, corpo: await r.json().catch(() => null) };
    }, corpo);
  const primeira = await chamar();
  criados.agente = primeira.corpo?.data?.agent?.id ?? primeira.corpo?.error?.details?.agent_id;
  medir("prospecção: primeira preparação", 200, primeira.status);
  if (primeira.status !== 200) console.info("primeira:", JSON.stringify(primeira.corpo?.error?.message ?? null));
  const segunda = await chamar();
  medir("prospecção: a repetição não dá 409", 200, segunda.status);
  if (segunda.status !== 200) console.info("segunda:", JSON.stringify(segunda.corpo?.error?.message ?? null));
  if (criados.agente) {
    const ag = await umaLinha("ai_agents", criados.agente, "published_version_id, paused_at");
    medir("prospecção: o agente segue sem publicar", null, ag?.published_version_id);
    medir("prospecção: o agente segue pausado", true, Boolean(ag?.paused_at));
  }
} catch (erro) {
  medir("a prova chegou ao fim", true, String(erro?.message ?? erro).slice(0, 300));
} finally {
  await navegador.close();
  const limpeza = await limpar();
  console.info("limpeza:", JSON.stringify(limpeza));
  nota(`prova 9932: limpeza ${JSON.stringify(limpeza)}`);
  const falhas = passos.filter((p) => !p.ok).length;
  writeFileSync(join(SAIDA, "registro-event-log-e-agente.json"), `${JSON.stringify({ data: new Date().toISOString(), base: BASE, imagem: "b7f2627", passos, limpeza }, null, 2)}\n`);
  console.info(`${passos.length - falhas} de ${passos.length} passaram`);
  process.exitCode = falhas ? 1 : 0;
}
