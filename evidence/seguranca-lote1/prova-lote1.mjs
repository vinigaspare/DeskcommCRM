#!/usr/bin/env node
// Prova no ar do lote 1 de segurança no crm-teste (imagem 93a2451, migrations 9947 a 9949):
// mídia da mensagem só pelo servidor, token do WAHA só abre sessão do WAHA, onboarding só por
// admin, chat do site com visitante sem prova e aprovação do store/redact pela plataforma.
// Empresas p44-* e contas p44.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem sai,
// nenhuma sessão WAHA é criada e o WAHA não é chamado.
// Segredos só em memória: nada aqui imprime chave, senha, token ou cookie.
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { createClient } = require("@supabase/supabase-js");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });

function doServidor(arquivo, so) {
  const cmd = so ? `sudo grep -m1 '^${so}=' /opt/stack/crm-teste/${arquivo}` : `sudo cat /opt/stack/crm-teste/${arquivo}`;
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", cmd], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return Object.fromEntries(
    txt
      .split("\n")
      .filter((l) => /^[A-Z_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, "")]),
  );
}
const maestro = doServidor(".env.maestro");
const segredos = doServidor(".env.segredos");
const URL_SB = maestro.NEXT_PUBLIC_SUPABASE_URL;
const ANON = maestro.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? segredos.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) throw new Error("chave anon não encontrada pelo nome");
const svc = createClient(URL_SB, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = {
  dona: "p44.dona@exemplo.test",
  gerente: "p44.gerente@exemplo.test",
  atendente: "p44.atendente@exemplo.test",
  viewer: "p44.viewer@exemplo.test",
  adminb: "p44.adminb@exemplo.test",
  plataforma: "p44.plataforma@exemplo.test",
};

const passos = [];
const naoProvado = [];
const prints = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: ${JSON.stringify(medido)}`);
}
async function exigir(p, onde) {
  const { data, error } = await p;
  if (error) throw new Error(`${onde}: ${error.message}`);
  return data;
}
async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const minhas = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  for (const u of minhas) {
    const pa = await svc.from("platform_admins").delete().eq("user_id", u.id).select("user_id");
    if (pa.data?.length) r[`pa:${u.email}`] = pa.error?.message ?? "apagada";
  }
  const { data: marcadas } = await svc.from("organizations").select("id").like("slug", "p44-%");
  for (const o of marcadas ?? []) r[`org:${o.id.slice(0, 6)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  for (const u of minhas) {
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}
const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));

const navegador = await chromium.launch();
const errosJs = [];
const respostas5xx = [];
async function contexto(chave) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave} ${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
  p.on("response", (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 500 && !r.url().includes("/revalidate")) respostas5xx.push(`${r.status()} ${r.url().replace(BASE, "").split("?")[0]}`);
  });
  return { ctx, p };
}
async function logado(chave) {
  const { ctx, p } = await contexto(chave);
  await p.goto(`${BASE}/login`);
  await p.locator("#email").fill(CONTAS[chave]);
  await p.locator("#password").fill(SENHA);
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, p };
}
const print = async (p, nome) => {
  await p.screenshot({ path: join(SAIDA, `${nome}.png`) });
  prints.push(`${nome}.png`);
};
const abrir = async (p, rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
};
// Chamada da própria tela: mesma origem, cookie da sessão, JSON.
const api = (p, metodo, rota, corpo) =>
  p.evaluate(async ([m, r, c]) => {
    const res = await fetch(r, { method: m, headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: c ? JSON.stringify(c) : undefined });
    let j = null;
    try { j = await res.json(); } catch {}
    return { status: res.status, code: j?.error?.code ?? null, data: j?.data ?? null };
  }, [metodo, rota, corpo]);
// Rota pública, de fora, sem cookie.
async function publico(metodo, rota, corpo, cabecalhos = {}) {
  const res = await fetch(`${BASE}${rota}`, { method: metodo, headers: { "Content-Type": "application/json", ...cabecalhos }, body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
  if (res.status >= 500) respostas5xx.push(`${res.status} ${rota.split("?")[0]} (fetch)`);
  let j = null;
  try { j = await res.json(); } catch {}
  return { status: res.status, j };
}
async function sessaoRest(chave) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await exigir(c.auth.signInWithPassword({ email: CONTAS[chave], password: SENHA }), `sessão REST ${chave}`);
  return c;
}
const contar = async (tabela, filtro) => {
  let q = svc.from(tabela).select("id", { count: "exact", head: true });
  for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`contar ${tabela}: ${error.message}`);
  return count;
};

let falhaGeral = null;
const ids = {};
const orgs = {};
let resumoMensagens = null;
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  orgs.a = (await exigir(svc.from("organizations").insert({ display_name: `Empresa A de prova ${SUFIXO}`, legal_name: `Empresa A de prova ${SUFIXO}`, slug: `p44-a-${SUFIXO}`, ...molde }).select("id").single(), "org A")).id;
  orgs.bNome = `Empresa B de prova ${SUFIXO}`;
  orgs.b = (await exigir(svc.from("organizations").insert({ display_name: orgs.bNome, legal_name: orgs.bNome, slug: `p44-b-${SUFIXO}`, ...molde, onboarded_at: null, onboarding_state: {} }).select("id").single(), "org B")).id;
  const nomes = { dona: "Dona de Prova", gerente: "Gerente de Prova", atendente: "Atendente de Prova", viewer: "Leitor de Prova", adminb: "Admin B de Prova", plataforma: "Plataforma de Prova" };
  for (const [k, email] of Object.entries(CONTAS)) {
    ids[k] = (await exigir(svc.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: nomes[k] } }), `conta ${k}`)).user.id;
  }
  const aceito = new Date(Date.now() - 3 * 3600e3).toISOString();
  const vinculo = (org, k, role) => exigir(svc.from("user_organizations").insert({ organization_id: org, user_id: ids[k], role, accepted_at: aceito, via_agencia: false }), `vínculo ${k}`);
  await vinculo(orgs.a, "dona", "admin");
  await vinculo(orgs.a, "gerente", "manager");
  await vinculo(orgs.a, "atendente", "agent");
  await vinculo(orgs.b, "viewer", "viewer");
  await vinculo(orgs.b, "adminb", "admin");
  await exigir(svc.from("platform_admins").insert({ user_id: ids.plataforma, granted_by: ids.plataforma, scope: "full", mfa_required: false, reason: "conta temporaria da prova p44" }), "platform admin");

  const agentesA = await contar("ai_agents", { organization_id: orgs.a });
  medir("preparo: a empresa A não tem agente de IA (nenhum turno de IA possível)", 0, agentesA);

  // Canal do chat do site na empresa A, como a rota da tela cria (pelo service role).
  const segredoCifrado = await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: randomBytes(32).toString("hex") }), "cifra");
  const canal = await exigir(
    svc.from("channel_sessions").insert({
      organization_id: orgs.a,
      provider: "site",
      display_name: "Chat do site",
      status: "WORKING",
      webhook_secret_encrypted: segredoCifrado,
      metadata: { ai_gate: "allowlist", ai_gate_mode: "pre_go_live", ai_test_phone_numbers: [], site: { titulo: "Fale com a gente", boasVindas: "Oi! Prova p44.", cor: "#2563eb" } },
      created_by: ids.dona,
    }).select("id, webhook_path_token").single(),
    "canal do site",
  );
  ids.canal = canal.id;
  const CHAVE = canal.webhook_path_token;
  const conversaNoSite = async (contato, atendente) => {
    const conv = String(await exigir(svc.rpc("fn_upsert_wa_conversation", { p_org: orgs.a, p_contact: contato, p_session: ids.canal }), "conversa"));
    await exigir(svc.from("conversations").update({ channel: "site", ...(atendente ? { assigned_to_user_id: atendente, assigned_at: new Date().toISOString() } : {}) }).eq("organization_id", orgs.a).eq("id", conv), "canal da conversa");
    return conv;
  };

  // 1. Mídia da mensagem só pelo servidor (gatilho da 9947).
  {
    const contato = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Contato da Midia de Prova", phone_number: "+5511900000045", source: "site" }).select("id").single(), "contato mídia")).id;
    const conv = await conversaNoSite(contato, ids.atendente);
    const ORIGINAL = "https://exemplo.test/p44-original.jpg";
    const msg = (await exigir(svc.from("messages").insert({
      organization_id: orgs.a, conversation_id: conv, contact_id: contato, channel_session_id: ids.canal,
      external_id: `p44:${randomUUID()}`, direction: "inbound", sent_via: "external_device", status: "delivered",
      type: "image", body: null, media_url: ORIGINAL, media_mime: "image/jpeg", media_storage_path: null, sent_at: new Date().toISOString(),
    }).select("id").single(), "mensagem de mídia")).id;

    const restAt = await sessaoRest("atendente");
    const vista = await restAt.from("messages").select("id").eq("id", msg);
    medir("mídia: o atendente enxerga a mensagem pela REST (a recusa não é de RLS de leitura)", 1, vista.error ? `erro: ${vista.error.message}` : vista.data.length);
    const troca = await restAt.from("messages").update({ media_url: "https://exemplo.test/p44-trocada.jpg" }).eq("id", msg).select("id");
    medir("mídia: a REST com a sessão do atendente recusa trocar media_url (42501 do gatilho)", ["42501", true], [troca.error?.code ?? null, (troca.error?.message ?? "").includes("midia_da_mensagem_so_pelo_servidor")]);
    const caminho = await restAt.from("messages").update({ media_storage_path: `${orgs.a}/p44.jpg` }).eq("id", msg).select("id");
    medir("mídia: a REST com a sessão do atendente recusa trocar media_storage_path", ["42501", true], [caminho.error?.code ?? null, (caminho.error?.message ?? "").includes("midia_da_mensagem_so_pelo_servidor")]);
    const depois = await exigir(svc.from("messages").select("media_url, media_storage_path").eq("id", msg).single(), "mensagem depois");
    medir("mídia: depois das duas tentativas a mensagem segue com a mídia original", [ORIGINAL, null], [depois.media_url, depois.media_storage_path]);
    const antesIns = await contar("messages", { organization_id: orgs.a });
    const ins = await restAt.from("messages").insert({
      organization_id: orgs.a, conversation_id: conv, contact_id: contato, channel_session_id: ids.canal,
      external_id: `p44:${randomUUID()}`, direction: "inbound", sent_via: "external_device", status: "delivered",
      type: "image", media_url: "https://exemplo.test/p44-injetada.jpg", sent_at: new Date().toISOString(),
    }).select("id");
    medir("mídia: a REST com a sessão do atendente recusa inserir mensagem de entrada com media_url", ["42501", true], [ins.error?.code ?? null, (ins.error?.message ?? "").includes("midia_da_mensagem_so_pelo_servidor")]);
    medir("mídia: nenhuma mensagem nasceu da tentativa", antesIns, await contar("messages", { organization_id: orgs.a }));
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});
    const NOVA = "https://exemplo.test/p44-pelo-servidor.jpg";
    const pelaChave = await svc.from("messages").update({ media_url: NOVA }).eq("id", msg).select("media_url");
    medir("mídia (controle): o service role troca media_url da mesma mensagem", [null, NOVA], [pelaChave.error?.message ?? null, pelaChave.data?.[0]?.media_url ?? null]);
  }

  // 2. Token do WAHA só abre sessão do WAHA.
  {
    const contatosAntes = await contar("contacts", { organization_id: orgs.a });
    const msgsAntes = await contar("messages", { organization_id: orgs.a });
    const corpo = { event: "message", session: "p44-prova", payload: { id: `false_000000000000@c.us_P44${SUFIXO}`, from: "000000000000@c.us", fromMe: false, body: "prova p44", timestamp: Math.floor(Date.now() / 1000) } };
    const peloSite = await publico("POST", `/api/v1/webhooks/waha/${CHAVE}`, corpo);
    medir("waha: POST sem assinatura com a chave do chat do site responde token desconhecido", [404, "not_found"], [peloSite.status, peloSite.j?.error?.code ?? null]);
    const aleatorio = await publico("POST", `/api/v1/webhooks/waha/${randomBytes(16).toString("hex")}`, corpo);
    medir("waha (controle): um token inventado responde igual", [404, "not_found"], [aleatorio.status, aleatorio.j?.error?.code ?? null]);
    const comoSite = await publico("GET", `/api/v1/webhooks/site/${CHAVE}/mensagens`);
    medir("waha (controle): a mesma chave é uma chave de site válida (a rota do site pede o visitante)", 401, comoSite.status);
    medir("waha: nada nasceu na empresa (contatos, mensagens, arquivo de eventos)", [contatosAntes, msgsAntes, 0], [await contar("contacts", { organization_id: orgs.a }), await contar("messages", { organization_id: orgs.a }), await contar("webhook_events_log", { organization_id: orgs.a })]);
  }

  // 4. Chat do site, visitante sem prova.
  {
    const contato = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Cliente Antigo de Prova", phone_number: "+5511900000044", source: "site" }).select("id").single(), "contato antigo")).id;
    const conv = await conversaNoSite(contato, ids.atendente);
    const ANTIGA = `Mensagem antiga de prova ${SUFIXO}`;
    await exigir(svc.from("messages").insert({
      organization_id: orgs.a, conversation_id: conv, contact_id: contato, channel_session_id: ids.canal,
      external_id: `p44:${randomUUID()}`, direction: "inbound", sent_via: "external_device", status: "delivered",
      type: "text", body: ANTIGA, sent_at: new Date(Date.now() - 86400e3).toISOString(),
    }), "mensagem antiga");
    let pipe = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", orgs.a).limit(1), "funil"))[0]?.id;
    if (!pipe) pipe = (await exigir(svc.from("crm_pipelines").insert({ organization_id: orgs.a, name: "Funil de prova", slug: "prova" }).select("id").single(), "funil novo")).id;
    let etapa = (await exigir(svc.from("crm_stages").select("id").eq("pipeline_id", pipe).limit(1), "etapa"))[0]?.id;
    if (!etapa) etapa = (await exigir(svc.from("crm_stages").insert({ organization_id: orgs.a, pipeline_id: pipe, name: "Novo", slug: "novo", position: 1000 }).select("id").single(), "etapa nova")).id;
    await exigir(svc.from("crm_leads").insert({ organization_id: orgs.a, pipeline_id: pipe, stage_id: etapa, title: "Negocio de prova p44", contact_id: contato, status: "open" }), "negócio");
    await new Promise((r) => setTimeout(r, 1500));

    const aberta = await publico("POST", `/api/v1/webhooks/site/${CHAVE}/conversa`, { nome: "Visitante de Prova", telefone: "(11) 90000-0044" });
    medir("site: o formulário com o telefone da ficha antiga abre a conversa", 201, aberta.status);
    const SEGREDO = aberta.j?.visitante;
    if (!SEGREDO) throw new Error("sem segredo do visitante");
    const vis = await exigir(svc.from("site_chat_visitors").select("conversation_id, contact_id, ficha_existente, parado_em").eq("organization_id", orgs.a).eq("channel_session_id", ids.canal), "visitante");
    medir("site: o visitante caiu na ficha e conversa que já existiam, marcado ficha_existente", [1, true, true, true], [vis.length, vis[0]?.conversation_id === conv, vis[0]?.contact_id === contato, vis[0]?.ficha_existente]);
    const lidas = await publico("GET", `/api/v1/webhooks/site/${CHAVE}/mensagens`, undefined, { "x-visitante": SEGREDO });
    medir("site (a): o GET de mensagens do visitante não traz a mensagem antiga", [200, 0, false], [lidas.status, lidas.j?.mensagens?.length ?? null, JSON.stringify(lidas.j ?? {}).includes(ANTIGA)]);
    const parar = await publico("POST", `/api/v1/webhooks/site/${CHAVE}/mensagens`, { texto: "parar" }, { "x-visitante": SEGREDO });
    medir("site (b): o visitante manda parar", 201, parar.status);
    const ficha = await exigir(svc.from("contacts").select("is_blocked").eq("id", contato).single(), "ficha");
    const abertos = await exigir(svc.from("crm_leads").select("status").eq("organization_id", orgs.a).eq("contact_id", contato), "negócios");
    const parada = await exigir(svc.from("site_chat_visitors").select("parado_em").eq("organization_id", orgs.a).eq("conversation_id", conv), "parada");
    medir("site (b): a ficha segue sem bloqueio, o negócio segue aberto e o chat do site ficou parado", [false, ["open"], true], [ficha.is_blocked, abertos.map((l) => l.status), parada.every((v) => v.parado_em !== null) && parada.length === 1]);
    const lidas2 = await publico("GET", `/api/v1/webhooks/site/${CHAVE}/mensagens`, undefined, { "x-visitante": SEGREDO });
    medir("site (b): depois do parar o visitante vê só o que ele mesmo mandou", [["parar"], false], [(lidas2.j?.mensagens ?? []).map((m) => m.texto), JSON.stringify(lidas2.j ?? {}).includes(ANTIGA)]);

    // Controle: o atendente vê a faixa e não vê o botão.
    {
      const { ctx, p } = await logado("atendente");
      await abrir(p, `/app/inbox/${conv}`);
      const faixa = p.getByTestId("chat-do-site-parado");
      await faixa.waitFor({ timeout: 20000 }).catch(() => {});
      const visivel = await faixa.isVisible().catch(() => false);
      const botao = await p.getByRole("button", { name: "Reabrir o chat do site" }).count();
      medir("site (c, controle): o atendente vê a faixa de chat parado e não vê o botão de reabrir", [true, 0], [visivel, botao]);
      if (!visivel) naoProvado.push("site (c, controle): a faixa não apareceu para o atendente; o botão ausente sozinho não distingue papel de conversa fora do escopo");
      await print(p, "4a-faixa-vista-pelo-atendente");
      const reabrirAt = await api(p, "DELETE", `/api/v1/conversations/${conv}/parada-do-site`);
      medir("site (c, controle): a rota de reabrir recusa o atendente", 403, reabrirAt.status);
      await ctx.close();
    }
    {
      const { ctx, p } = await logado("gerente");
      await abrir(p, `/app/inbox/${conv}`);
      const faixa = p.getByTestId("chat-do-site-parado");
      await faixa.waitFor({ timeout: 20000 }).catch(() => {});
      const botao = p.getByRole("button", { name: "Reabrir o chat do site" });
      medir("site (c): o gerente vê a faixa e o botão de reabrir", [true, true], [await faixa.isVisible().catch(() => false), await botao.isVisible().catch(() => false)]);
      await print(p, "4b-faixa-antes-de-reabrir-gerente");
      await botao.click();
      await faixa.waitFor({ state: "hidden", timeout: 20000 }).catch(() => {});
      await p.waitForTimeout(1000);
      medir("site (c): depois do clique a faixa some da tela", false, await faixa.isVisible().catch(() => false));
      await print(p, "4c-faixa-depois-de-reabrir-gerente");
      await ctx.close();
    }
    const reaberta = await exigir(svc.from("site_chat_visitors").select("parado_em").eq("organization_id", orgs.a).eq("conversation_id", conv), "reaberta");
    const audReabrir = await exigir(svc.from("api_audit_log").select("actor_user_id, resource_id").eq("organization_id", orgs.a).eq("action", "site_chat.visitor_unstopped"), "auditoria reabrir");
    medir("site (c): parado_em voltou a nulo e há uma linha site_chat.visitor_unstopped do gerente", [[null], 1, true], [reaberta.map((v) => v.parado_em), audReabrir.length, audReabrir[0]?.actor_user_id === ids.gerente]);
    const audParar = await contar("api_audit_log", { organization_id: orgs.a, action: "site_chat.visitor_stopped" });
    medir("site (b): há uma linha site_chat.visitor_stopped", 1, audParar);
  }

  // 3. Onboarding só por admin (empresa B, onboarded_at nulo).
  {
    const antes = await exigir(svc.from("organizations").select("display_name, onboarding_state, onboarded_at").eq("id", orgs.b).single(), "org B antes");
    const convitesAntes = await contar("team_invites", { organization_id: orgs.b });
    {
      const { ctx, p } = await logado("viewer");
      await abrir(p, "/onboarding");
      const rota = new URL(p.url()).pathname;
      await abrir(p, "/onboarding/welcome");
      medir("onboarding: o viewer chega à tela de boas-vindas", true, new URL(p.url()).pathname === "/onboarding/welcome");
      await p.locator("#display_name").fill("Nome trocado pelo viewer");
      await p.locator('form input[type="checkbox"]').check();
      await p.getByRole("button", { name: "Continuar" }).click();
      const toast = p.getByText(/Falha: forbidden_role/);
      await toast.first().waitFor({ timeout: 20000 }).catch(() => {});
      medir("onboarding: a recusa aparece na tela para o viewer", true, await toast.first().isVisible().catch(() => false));
      await print(p, "3a-onboarding-viewer-recusado");
      console.log("viewer: /onboarding levou a", rota);
      await ctx.close();
    }
    const depoisViewer = await exigir(svc.from("organizations").select("display_name, onboarding_state, onboarded_at").eq("id", orgs.b).single(), "org B depois viewer");
    medir("onboarding: o banco não mudou (nome, onboarding_state, convites)", [antes.display_name, antes.onboarding_state, convitesAntes], [depoisViewer.display_name, depoisViewer.onboarding_state, await contar("team_invites", { organization_id: orgs.b })]);
    {
      const { ctx, p } = await logado("adminb");
      await abrir(p, "/onboarding/welcome");
      const NOVO = `Empresa B configurada ${SUFIXO}`;
      await p.locator("#display_name").fill(NOVO);
      await p.locator('form input[type="checkbox"]').check();
      await p.getByRole("button", { name: "Continuar" }).click();
      await p.waitForURL((u) => u.pathname !== "/onboarding/welcome", { timeout: 30000 }).catch(() => {});
      await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await print(p, "3b-onboarding-admin-gravou");
      const depoisAdmin = await exigir(svc.from("organizations").select("display_name, onboarding_state").eq("id", orgs.b).single(), "org B depois admin");
      medir("onboarding (controle): o admin grava as boas-vindas e segue para o próximo passo", [NOVO, true, true], [depoisAdmin.display_name, Boolean(depoisAdmin.onboarding_state?.welcome?.accepted_at), new URL(p.url()).pathname !== "/onboarding/welcome"]);
      await ctx.close();
    }
  }

  // 5. Aprovação do store/redact pela plataforma.
  {
    const pedido = (await exigir(svc.from("lgpd_requests").insert({
      organization_id: orgs.a, request_type: "store_redact", source: "nuvemshop", scope: "tenant", status: "received",
      due_at: new Date(Date.now() + 15 * 86400e3).toISOString(), request_payload: { prova: "p44" },
    }).select("id").single(), "pedido lgpd")).id;
    {
      const { ctx, p } = await logado("dona");
      await abrir(p, `/app/lgpd/requests/${pedido}`);
      const aguardando = p.getByText("Aguardando o administrador da instalação");
      await aguardando.first().waitFor({ timeout: 20000 }).catch(() => {});
      medir("lgpd: a tela da empresa mostra aguardando o administrador da instalação, sem botão de aprovar", [true, 0], [await aguardando.first().isVisible().catch(() => false), await p.getByRole("button", { name: /Aprovar/ }).count()]);
      await print(p, "5a-lgpd-tela-da-empresa");
      const aprovar = await api(p, "POST", `/api/v1/lgpd/requests/${pedido}/approve`, { approved_reason: "tentativa da prova p44 pela empresa" });
      medir("lgpd: a rota de aprovar da empresa recusa o store_redact", [403, "forbidden"], [aprovar.status, aprovar.code]);
      await ctx.close();
    }
    const pendentes = await exigir(svc.from("lgpd_requests").select("id, due_at").eq("request_type", "store_redact").eq("status", "received").order("due_at", { ascending: true }), "pendentes");
    {
      const { ctx, p } = await logado("plataforma");
      await abrir(p, "/admin/lgpd");
      const aviso = p.getByText(/aguarda(m)? a sua aprovação/);
      await aviso.first().waitFor({ timeout: 20000 }).catch(() => {});
      const texto = (await aviso.first().innerText().catch(() => "")) ?? "";
      const primeiroEhONosso = pendentes[0]?.id === pedido;
      medir(
        "lgpd: o painel da plataforma avisa no topo o pedido pendente com os dias até o prazo",
        "visível, com contagem e dias",
        { visivel: await aviso.first().isVisible().catch(() => false), pendentesNaInstancia: pendentes.length, texto },
        (m) => m.visivel && /\d+d restantes|vence hoje/.test(m.texto) && (pendentes.length === 1 ? m.texto.startsWith("1 pedido") : m.texto.startsWith(`${pendentes.length} pedidos`)) && (!primeiroEhONosso || m.texto.includes(`Empresa A de prova ${SUFIXO}`)),
      );
      await print(p, "5b-lgpd-aviso-na-plataforma");
      await abrir(p, `/admin/lgpd/requests/${pedido}`);
      await print(p, "5c-lgpd-pedido-na-plataforma-sem-aprovar");
      await ctx.close();
    }
    await new Promise((r) => setTimeout(r, 5000));
    const estado = await exigir(svc.from("lgpd_requests").select("status").eq("id", pedido).single(), "estado do pedido");
    const anonimizados = await contar("contacts", { organization_id: orgs.a, is_anonymized: true });
    medir("lgpd: sem aprovação da plataforma o pedido segue received e nenhum contato da empresa foi anonimizado", ["received", 0], [estado.status, anonimizados]);
    naoProvado.push("lgpd: a aprovação pela plataforma não foi exercida (decisão do briefing: não aprovar); a execução do worker só depois da aprovação não foi medida no ar");
  }

  // Mensagens das empresas de prova, antes de apagar.
  const porOrg = {};
  for (const [k, id] of Object.entries({ a: orgs.a, b: orgs.b })) {
    porOrg[k] = { total: await contar("messages", { organization_id: id }), saida: await contar("messages", { organization_id: id, direction: "outbound" }) };
  }
  resumoMensagens = porOrg;
  medir("envio: nenhuma mensagem de saída nas empresas de prova", [0, 0], [porOrg.a.saida, porOrg.b.saida]);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p44.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p44-%")).data?.length ?? null;
  const restamPa = ids.plataforma ? (await svc.from("platform_admins").select("user_id").eq("user_id", ids.plataforma)).data?.length ?? 0 : 0;
  const restam = restamContas + (restamOrgs ?? 0) + restamPa;
  const { count: msgsFora } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio);
  const { count: saidaFora } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio).eq("direction", "outbound");
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, naoProvado, prints, errosJs, respostas5xx, falhaGeral, mensagensDasEmpresasDeProva: resumoMensagens, mensagensNaJanelaForaDaProva: msgsFora ?? null, saidaNaJanelaForaDaProva: saidaFora ?? null, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs}, platform_admins ${restamPa})`);
  console.log("mensagens das empresas de prova (apagadas na limpeza):", JSON.stringify(resumoMensagens));
  console.log("mensagens na janela depois da limpeza (instância inteira):", msgsFora ?? null, "de saída:", saidaFora ?? null);
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 500));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("não provado:", JSON.stringify(naoProvado));
}
