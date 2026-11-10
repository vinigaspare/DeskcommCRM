#!/usr/bin/env node
// Prova no ar do lote 2 de segurança no crm-teste (imagem afe9d28, migrations 9951 a 9953):
// captação com teto de corpo, limite por remetente e prova de origem; bloqueio de login por
// conta e origem; teto do código de recuperação; teto do canal do chat do site; e-mail parado
// só pelo servidor; teto de turnos de IA; duração da ligação; anotação de memória vira proposta;
// cadastro só por convite.
// Empresas p45-* e contas p45.*@exemplo.test temporárias, dados fictícios. Nenhuma mensagem sai,
// nenhuma sessão WAHA é criada, o WAHA não é chamado, nenhum e-mail sai (a instalação não tem
// envio configurado) e nenhum provedor de IA é chamado (os agentes de prova ficam desligados).
// Segredos só em memória: nada aqui imprime chave, senha, token, segredo de fonte ou cookie.
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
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
const SEGREDO_INTERNO = doServidor(".env", "INTERNAL_SECRET").INTERNAL_SECRET;
const URL_SB = maestro.NEXT_PUBLIC_SUPABASE_URL;
const ANON = maestro.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? segredos.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) throw new Error("chave anon não encontrada pelo nome");
const svc = createClient(URL_SB, segredos.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const SENHA = `P${randomBytes(18).toString("base64url")}!9`;
const SUFIXO = randomBytes(3).toString("hex");
const CONTAS = {
  dona: "p45.dona@exemplo.test",
  gerente: "p45.gerente@exemplo.test",
  atendente: "p45.atendente@exemplo.test",
  trava: "p45.trava@exemplo.test",
  recupera: "p45.recupera@exemplo.test",
};

const passos = [];
const naoProvado = [];
const prints = [];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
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
// Os contadores do produto são de janela FIXA (o começo é múltiplo da janela). Uma rajada que
// atravessa a virada zera no meio e mede nada: espera a janela seguinte quando falta pouco.
async function alinhar(janelaSeg, precisaSeg, rotulo) {
  const agora = Date.now() / 1000;
  const resto = janelaSeg - (agora % janelaSeg);
  if (resto < precisaSeg) {
    console.log(`(esperando ${Math.ceil(resto + 1)}s a virada da janela de ${janelaSeg}s para ${rotulo})`);
    await espera((resto + 1.5) * 1000);
  }
}
async function limpar() {
  const r = {};
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const minhas = (lista?.users ?? []).filter((u) => Object.values(CONTAS).includes(u.email));
  const { data: marcadas } = await svc.from("organizations").select("id").like("slug", "p45-%");
  for (const o of marcadas ?? []) {
    const tk = await svc.from("api_tokens").delete().eq("organization_id", o.id).select("id");
    if (tk.data?.length) r[`tokens:${o.id.slice(0, 6)}`] = tk.data.length;
    r[`org:${o.id.slice(0, 6)}`] = (await svc.from("organizations").delete().eq("id", o.id)).error?.message ?? "ok";
  }
  for (const u of minhas) {
    await svc.from("user_recovery_codes").delete().eq("user_id", u.id);
    await svc.from("user_organizations").delete().eq("user_id", u.id);
    r[u.email] = (await svc.auth.admin.deleteUser(u.id)).error?.message ?? "apagada";
  }
  return r;
}
const contarSaidaTotal = async () => {
  const { count, error } = await svc.from("messages").select("id", { count: "exact", head: true }).eq("direction", "outbound");
  return error ? `erro: ${error.message}` : count;
};

const inicio = new Date().toISOString();
const sobra = await limpar();
if (Object.keys(sobra).length) console.log("sobra de rodada anterior:", JSON.stringify(sobra));
const saidaNoComeco = await contarSaidaTotal();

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
// Rota pública, de fora, sem cookie. `corpo` em string vai cru (é o que a assinatura cobre).
async function publico(metodo, rota, corpo, cabecalhos = {}, extra = {}) {
  const res = await fetch(`${BASE}${rota}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", ...cabecalhos },
    body: corpo === undefined ? undefined : typeof corpo === "string" || corpo instanceof ReadableStream ? corpo : JSON.stringify(corpo),
    ...extra,
  });
  if (res.status >= 500) respostas5xx.push(`${res.status} ${rota.split("?")[0].replace(/[A-Za-z0-9_-]{20,}/g, "<chave>")} (fetch)`);
  let j = null;
  try { j = await res.json(); } catch {}
  return { status: res.status, j };
}
async function sessaoRest(chave) {
  const c = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await exigir(c.auth.signInWithPassword({ email: CONTAS[chave], password: SENHA }), `sessão REST ${chave}`);
  return c;
}
const contar = async (tabela, filtro, sel = "id") => {
  let q = svc.from(tabela).select(sel, { count: "exact", head: true });
  for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`contar ${tabela}: ${error.message}`);
  return count;
};
// TOTP (RFC 6238) local, para cadastrar o fator da conta de prova sem app externo.
function base32(s) {
  const alf = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) {
    const v = alf.indexOf(c);
    if (v >= 0) bits += v.toString(2).padStart(5, "0");
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(segredo) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", base32(segredo)).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
const hashDoCodigo = (codigo) => `\\x${createHmac("sha256", SEGREDO_INTERNO).update(`recovery-code:v2:${codigo}`).digest("hex")}`;
const codigoAleatorio = () => {
  const alf = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(randomBytes(8), (b) => alf[b % alf.length]).join("");
};

// Quais itens rodar (SO=4b,5,6 roda só esses). Padrão: todos.
const SO = (process.env.SO ?? "1,2,3,4,4b,5,6,7,8,9").split(",").map((s) => s.trim());
const rodar = (k) => SO.includes(k);
let falhaGeral = null;
const ids = {};
const orgs = {};
let resumo = null;
try {
  const { data: todos } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const idBeta = todos.users.find((u) => u.email === "beta@exemplo.test")?.id;
  const BETA = (await exigir(svc.from("user_organizations").select("organization_id").eq("user_id", idBeta).limit(1).single(), "beta")).organization_id;
  const molde = await exigir(svc.from("organizations").select("status, settings, interface_settings, onboarded_at").eq("id", BETA).single(), "molde");
  orgs.a = (await exigir(svc.from("organizations").insert({ display_name: `Empresa de prova p45 ${SUFIXO}`, legal_name: `Empresa de prova p45 ${SUFIXO}`, slug: `p45-a-${SUFIXO}`, ...molde }).select("id").single(), "org A")).id;
  const nomes = { dona: "Dona de Prova", gerente: "Gerente de Prova", atendente: "Atendente de Prova", trava: "Conta Travada de Prova", recupera: "Conta de Recuperacao de Prova" };
  for (const [k, email] of Object.entries(CONTAS)) {
    ids[k] = (await exigir(svc.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: nomes[k] } }), `conta ${k}`)).user.id;
  }
  const aceito = new Date(Date.now() - 3 * 3600e3).toISOString();
  const vinculo = (k, role) => exigir(svc.from("user_organizations").insert({ organization_id: orgs.a, user_id: ids[k], role, accepted_at: aceito, via_agencia: false }), `vínculo ${k}`);
  await vinculo("dona", "admin");
  await vinculo("gerente", "manager");
  await vinculo("atendente", "agent");
  await vinculo("trava", "agent");
  await vinculo("recupera", "agent");

  medir(
    "preparo: a empresa de prova nasce sem agente de IA, sem automação e sem canal",
    [0, 0, 0],
    [await contar("ai_agents", { organization_id: orgs.a }), await contar("automation_rules", { organization_id: orgs.a }), await contar("channel_sessions", { organization_id: orgs.a })],
  );

  let pipe = (await exigir(svc.from("crm_pipelines").select("id").eq("organization_id", orgs.a).limit(1), "funil"))[0]?.id;
  if (!pipe) pipe = (await exigir(svc.from("crm_pipelines").insert({ organization_id: orgs.a, name: "Funil de prova", slug: "prova" }).select("id").single(), "funil novo")).id;
  let etapa = (await exigir(svc.from("crm_stages").select("id").eq("pipeline_id", pipe).limit(1), "etapa"))[0]?.id;
  if (!etapa) etapa = (await exigir(svc.from("crm_stages").insert({ organization_id: orgs.a, pipeline_id: pipe, name: "Novo", slug: "novo", position: 1000 }).select("id").single(), "etapa nova")).id;

  // 9. Cadastro só por convite (visitante, sem conta).
  if (rodar("9")) {
    const { ctx, p } = await contexto("visitante");
    await abrir(p, "/signup");
    const texto = (await p.locator("body").innerText().catch(() => "")) ?? "";
    const temFormulario = (await p.locator('input[type="password"]').count()) > 0;
    medir("cadastro: o visitante em /signup não vê formulário de senha e lê a recusa por convite", "sem formulário, com texto de convite", { rota: new URL(p.url()).pathname, temFormulario, trecho: texto.replace(/\s+/g, " ").slice(0, 220) }, (m) => !m.temFormulario && /convite/i.test(m.trecho));
    await print(p, "9-cadastro-visto-pelo-visitante");
    await ctx.close();
  }

  // 1. Captação: teto de corpo, prova de origem e limite por remetente.
  if (rodar("1")) {
    const SEGREDO_DA_FONTE = randomBytes(24).toString("hex");
    const fonte = async (nome, segredo) => {
      const extra = segredo ? { secret_encrypted: await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: segredo }), "cifra da fonte") } : {};
      return exigir(svc.from("webhook_sources").insert({ organization_id: orgs.a, name: nome, path_token: randomBytes(16).toString("hex"), default_pipeline_id: pipe, default_stage_id: etapa, is_active: true, created_by_user_id: ids.dona, ...extra }).select("id, path_token").single(), `fonte ${nome}`);
    };
    const S1 = await fonte("Formulario sem assinatura p45", null);
    const S2 = await fonte("Formulario assinado p45", SEGREDO_DA_FONTE);
    const S3 = await fonte("Formulario do limite p45", null);
    const rota = (s) => `/api/v1/webhooks/in/${s.path_token}`;
    const contagens = async () => ({
      contatos: await contar("contacts", { organization_id: orgs.a }),
      negocios: await contar("crm_leads", { organization_id: orgs.a }),
      arquivo: await contar("webhook_events_log", { organization_id: orgs.a }),
    });

    // (a) corpo de 300 KB.
    {
      const antes = await contagens();
      const grande = JSON.stringify({ nome: "Corpo Grande", telefone: "+5511900004599", lixo: "a".repeat(300 * 1024) });
      const r1 = await publico("POST", rota(S1), grande);
      medir("captação (a): POST de 300 KB com tamanho declarado responde 413 payload_too_large", [413, "payload_too_large"], [r1.status, r1.j?.error?.code ?? null]);
      const pedacos = Array.from({ length: 10 }, () => new TextEncoder().encode("a".repeat(30 * 1024)));
      const fluxo = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"nome":"Corpo em Fluxo","lixo":"')); for (const x of pedacos) c.enqueue(x); c.enqueue(new TextEncoder().encode('"}')); c.close(); } });
      const r2 = await publico("POST", rota(S1), fluxo, {}, { duplex: "half" });
      medir("captação (a): o mesmo tamanho em fluxo, sem tamanho declarado, também responde 413", 413, r2.status);
      await espera(1500);
      const depois = await contagens();
      medir("captação (a): nada útil nasceu (contatos, negócios, arquivo de recebimento)", antes, depois);
      const rastro = await exigir(svc.from("webhook_lead_captures").select("outcome, reject_reason").eq("organization_id", orgs.a).eq("webhook_source_id", S1.id), "rastro 413");
      medir("captação (a): só o rastro da recusa na tela Leads recebidos (no máximo uma linha por minuto)", [{ outcome: "recusado", reject_reason: "corpo_grande_demais" }], rastro);
    }

    // (b), (c), (d) consentimento: dois sinais, o de rastreio (campo consentimento_marketing do
    // formulário genérico) e o de mensagem (contacts.consent, formato Respondi).
    const agora = new Date().toISOString();
    const recusaMsg = { marketing: { granted_at: null, declined_at: agora, source: "webhook:respondi", version: "p45form" }, transactional: { granted_at: null, source: null, version: null }, profiling: { granted_at: null, source: null, version: null } };
    const concessaoMsg = { marketing: { granted_at: agora, source: "webhook:respondi", version: "p45form" }, transactional: { granted_at: null, source: null, version: null }, profiling: { granted_at: null, source: null, version: null } };
    const contato = async (nome, fone, rastreio, consent) =>
      (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: nome, phone_number: fone, source: "webhook", source_metadata: { rastreio_consentimento: rastreio, rastreio_consentimento_em: agora }, consent }).select("id").single(), `contato ${nome}`)).id;
    const X = await contato("Contato que recusou de prova", "+5511900004501", "recusado", recusaMsg);
    const Y = await contato("Contato que aceitou de prova", "+5511900004502", "aceito", concessaoMsg);
    const Z = await contato("Contato do envio assinado de prova", "+5511900004503", "recusado", recusaMsg);
    const generico = (nome, fone, sinal) => JSON.stringify({ nome, telefone: fone, consentimento_marketing: sinal });
    const respondi = (nome, fone, resposta) => JSON.stringify({ form: { form_id: "p45form", form_name: "Formulario de prova p45" }, respondent: { respondent_id: `p45-${randomUUID()}`, answers: { "Qual é o seu nome?": nome, "Qual é o melhor WhatsApp para falarmos sobre essa análise?": fone, "Autorização de contato": resposta } } });
    const estado = async (id) => {
      const c = await exigir(svc.from("contacts").select("source_metadata, consent").eq("id", id).single(), "estado do contato");
      return { rastreio: c.source_metadata?.rastreio_consentimento ?? null, mensagemConcedida: Boolean(c.consent?.marketing?.granted_at), recusaGravada: Boolean(c.consent?.marketing?.declined_at) };
    };
    const assinado = (corpo) => ({ "x-deskcomm-signature": createHmac("sha256", SEGREDO_DA_FONTE).update(corpo).digest("hex") });

    const b1 = await publico("POST", rota(S1), generico("Contato que recusou de prova", "+5511900004501", "sim"));
    const b2 = await publico("POST", rota(S1), respondi("Contato que recusou de prova", "+5511900004501", "Sim, autorizo"));
    medir("captação (b): os dois envios sem assinatura que tentam conceder são aceitos como captação", true, b1.status < 300 && b2.status < 300 ? true : [b1.status, b2.status]);
    medir("captação (b): o contato que recusou segue recusado no rastreio e sem concessão de mensagem", { rastreio: "recusado", mensagemConcedida: false, recusaGravada: true }, await estado(X));

    const c1 = await publico("POST", rota(S1), generico("Contato que aceitou de prova", "+5511900004502", "nao"));
    const c2 = await publico("POST", rota(S1), respondi("Contato que aceitou de prova", "+5511900004502", "Não"));
    medir("captação (c): os dois envios sem assinatura com recusa são aceitos", true, c1.status < 300 && c2.status < 300 ? true : [c1.status, c2.status]);
    medir("captação (c): a recusa sem assinatura vale, no rastreio e na mensagem", { rastreio: "recusado", mensagemConcedida: false, recusaGravada: true }, await estado(Y));

    const semAss = await publico("POST", rota(S2), generico("Contato do envio assinado de prova", "+5511900004503", "sim"));
    medir("captação (d, controle): a fonte com segredo recusa o envio sem assinatura (401)", 401, semAss.status);
    const d1c = generico("Contato do envio assinado de prova", "+5511900004503", "sim");
    const d2c = respondi("Contato do envio assinado de prova", "+5511900004503", "Sim, autorizo");
    const d1 = await publico("POST", rota(S2), d1c, assinado(d1c));
    const d2 = await publico("POST", rota(S2), d2c, assinado(d2c));
    medir("captação (d): os dois envios assinados são aceitos", true, d1.status < 300 && d2.status < 300 ? true : [d1.status, d2.status]);
    medir("captação (d): o envio assinado concede, no rastreio e na mensagem", { rastreio: "aceito", mensagemConcedida: true }, await estado(Z), (m) => m.rastreio === "aceito" && m.mensagemConcedida === true);

    // (e) 61 envios do mesmo remetente num minuto. Corpo que não é JSON: o balde do remetente é
    // cobrado antes de ler o corpo, e a resposta 400 não cria contato, negócio nem arquivo.
    // Cada envio traz um X-Forwarded-For forjado diferente, que a régua do salto da borda ignora.
    {
      const antes = await contagens();
      await alinhar(60, 50, "a rajada de 61 envios");
      const status = [];
      for (let i = 1; i <= 61; i++) {
        const r = await publico("POST", rota(S3), "isto nao e json", { "X-Forwarded-For": `198.51.100.${i}` });
        status.push(r.status);
        if (i === 61) medir("captação (e): o 61º envio do mesmo remetente no minuto é recusado com 429 rate_limited", [429, "rate_limited"], [r.status, r.j?.error?.code ?? null]);
      }
      medir("captação (e): os 60 primeiros passaram do limite (400 do corpo inválido) mesmo com IP forjado variando", true, status.slice(0, 60).every((s) => s === 400) ? true : [...new Set(status.slice(0, 60))]);
      await espera(1500);
      medir("captação (e): a rajada não criou contato, negócio nem arquivo de recebimento", antes, await contagens());
      const rastro = await exigir(svc.from("webhook_lead_captures").select("reject_reason").eq("organization_id", orgs.a).eq("webhook_source_id", S3.id), "rastro 429");
      medir("captação (e): a recusa deixou uma linha limite_de_envios em Leads recebidos", [{ reject_reason: "limite_de_envios" }], rastro);
    }
  }

  // 4. Chat do site: teto por IP que o X-Forwarded-For não contorna, e teto do canal.
  if (rodar("4") || rodar("4b")) {
    const segredoCifrado = await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: randomBytes(32).toString("hex") }), "cifra");
    const canal = await exigir(
      svc.from("channel_sessions").insert({
        organization_id: orgs.a, provider: "site", display_name: "Chat do site de prova", status: "WORKING", webhook_secret_encrypted: segredoCifrado,
        metadata: { ai_gate: "allowlist", ai_gate_mode: "pre_go_live", ai_test_phone_numbers: [], site: { titulo: "Fale com a gente", boasVindas: "Oi! Prova p45.", cor: "#2563eb" } },
        created_by: ids.dona,
      }).select("id, webhook_path_token").single(),
      "canal do site",
    );
    ids.canal = canal.id;
    const CHAVE = canal.webhook_path_token;
    const form = { nome: "Visitante de Prova p45", telefone: "(11) 90000-4545" };
    if (rodar("4")) {
    await alinhar(60, 30, "os 6 pedidos do chat do site");
    const r = [];
    for (let i = 1; i <= 6; i++) r.push((await publico("POST", `/api/v1/webhooks/site/${CHAVE}/conversa`, form, { "X-Forwarded-For": `203.0.113.${i}` })).status);
    medir("site: com X-Forwarded-For forjado diferente em cada pedido, os 5 primeiros abrem e o 6º é recusado com 429 (teto por IP de 5)", [201, 201, 201, 201, 201, 429], r);
    const chaves = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo docker exec crm-teste-redis-1 redis-cli --scan --pattern 'site:conversa:${CHAVE}:*' | wc -l`], { encoding: "utf8" }).trim();
    medir("site: os baldes deste canal estão no Redis da instalação (um por IP e um do canal)", true, Number(chaves) >= 2 ? true : chaves);
    }
    if (rodar("4b")) {

    // O teto do canal (60 por minuto, todos os visitantes) só se alcança de 13 origens reais
    // diferentes. Daqui há uma só, então o balde do canal recebe 59 aberturas de outros visitantes
    // simuladas direto no Redis do crm-teste (chave deste canal de prova, expira em 60 s), no
    // minuto do servidor. Com o balde do IP em 1 e 2, a 60ª abertura do canal passa e a 61ª é
    // recusada só pelo teto do canal.
    const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro",
      // Sempre no minuto SEGUINTE do servidor: balde do IP e do canal começam vazios.
      `s=$(date +%S); s=\${s#0}; sleep $((61-s)); w=$(( $(date +%s) / 60 )); k="site:conversa:${CHAVE}:canal:$w"; sudo docker exec crm-teste-redis-1 redis-cli INCRBY "$k" 59 >/dev/null; sudo docker exec crm-teste-redis-1 redis-cli EXPIRE "$k" 60 >/dev/null; sudo docker exec crm-teste-redis-1 redis-cli GET "$k"`], { encoding: "utf8" }).trim();
    const s1 = (await publico("POST", `/api/v1/webhooks/site/${CHAVE}/conversa`, form, { "X-Forwarded-For": "203.0.113.200" })).status;
    const s2 = (await publico("POST", `/api/v1/webhooks/site/${CHAVE}/conversa`, form, { "X-Forwarded-For": "203.0.113.201" })).status;
    medir("site: com o canal em 59 no minuto, a 60ª abertura passa e a 61ª é recusada com 429 pelo teto do canal", ["59", 201, 429], [saida, s1, s2]);
    const convs = await contar("conversations", { organization_id: orgs.a, channel_session_id: ids.canal });
    const vis = await contar("site_chat_visitors", { organization_id: orgs.a, channel_session_id: ids.canal });
    medir("site: uma conversa no canal (mesmo telefone, a ficha é reaproveitada) e um visitante por abertura aceita", "1 conversa, 1 visitante", { conversas: convs, visitantes: vis }, (m) => m.conversas === 1 && m.visitantes === 1);
    resumo = { ...(resumo ?? {}), conversasDoSite: convs, visitantesDoSite: vis };
    }
  }

  // 2. Login com bloqueio por conta e origem.
  if (rodar("2")) {
    await alinhar(300, 120, "as 6 tentativas de login");
    const { ctx, p } = await contexto("trava");
    await abrir(p, "/login");
    const tentar = async (senha) => {
      await p.locator("#email").fill(CONTAS.trava);
      await p.locator("#password").fill(senha);
      await Promise.all([
        p.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/login"), { timeout: 30000 }).catch(() => null),
        p.getByRole("button", { name: "Entrar", exact: true }).click(),
      ]);
      await p.waitForTimeout(800);
      return ((await p.getByRole("alert").first().innerText().catch(() => "")) ?? "").trim();
    };
    const textos = [];
    for (let i = 1; i <= 5; i++) textos.push(await tentar(`Errada${i}${SUFIXO}`));
    medir("login: as 5 senhas erradas mostram senha incorreta", true, textos.every((t) => t.includes("Email ou senha incorretos")) ? true : textos);
    const sexta = await tentar(SENHA);
    medir("login: na 6ª, com a senha CERTA, segue recusado com a mensagem de espera e fica em /login", ["Muitas tentativas. Aguarde alguns minutos.", true], [sexta, new URL(p.url()).pathname.startsWith("/login")]);
    await print(p, "2a-login-bloqueado-com-a-senha-certa");
    await ctx.close();
    const direto = createClient(URL_SB, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const certa = await direto.auth.signInWithPassword({ email: CONTAS.trava, password: SENHA });
    medir("login (controle): a senha usada na 6ª é a certa (o provedor de autenticação aceita direto)", true, !certa.error && Boolean(certa.data?.user));
    await direto.auth.signOut({ scope: "local" }).catch(() => {});
    const { ctx: c2, p: p2 } = await logado("gerente");
    medir("login (controle): outra conta de prova entra normalmente da mesma máquina", true, new URL(p2.url()).pathname.startsWith("/app"));
    await print(p2, "2b-login-controle-outra-conta-entra");
    await c2.close();
  }

  // 3. Código de recuperação: conta com fator TOTP e 10 códigos, 6 tentativas erradas.
  if (rodar("3")) {
    let fatorOk = false;
    try {
      const c = await sessaoRest("recupera");
      const ins = await exigir(c.auth.mfa.enroll({ factorType: "totp", friendlyName: `p45-${SUFIXO}` }), "cadastro do fator");
      await exigir(c.auth.mfa.challengeAndVerify({ factorId: ins.id, code: totp(ins.totp.secret) }), "verificação do fator");
      await c.auth.signOut({ scope: "local" }).catch(() => {});
      fatorOk = true;
    } catch (e) {
      naoProvado.push(`recuperação: o fator TOTP da conta de prova não foi cadastrado (${String(e.message).slice(0, 120)}); os códigos foram gravados mesmo assim`);
    }
    const codigos = Array.from({ length: 10 }, codigoAleatorio);
    await exigir(svc.from("user_recovery_codes").insert(codigos.map((k) => ({ user_id: ids.recupera, code_hash: hashDoCodigo(k) }))), "códigos");
    const fatores = (await svc.auth.admin.mfa.listFactors({ userId: ids.recupera })).data?.factors ?? [];
    medir("recuperação (preparo): a conta tem fator verificado e 10 códigos sem uso", [true, 10], [fatores.some((f) => f.status === "verified"), await contar("user_recovery_codes", { user_id: ids.recupera })]);

    await alinhar(3600, 300, "as 6 tentativas de código");
    const desde = new Date().toISOString();
    const { ctx, p } = await contexto("recupera");
    await abrir(p, "/login/recovery");
    const tentar = async (codigo) => {
      await p.locator("#email").fill(CONTAS.recupera);
      await p.locator("#recovery-code").fill(codigo);
      await Promise.all([
        p.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/login"), { timeout: 30000 }).catch(() => null),
        p.getByRole("button", { name: "Recuperar acesso" }).click(),
      ]);
      await p.waitForTimeout(800);
      return ((await p.getByRole("alert").first().innerText().catch(() => "")) ?? "").trim();
    };
    const textos = [];
    for (let i = 1; i <= 5; i++) {
      let errado = codigoAleatorio();
      while (codigos.includes(errado)) errado = codigoAleatorio();
      textos.push(await tentar(errado));
      if (i === 1) await print(p, "3a-recuperacao-codigo-errado");
    }
    medir("recuperação: as 5 tentativas erradas mostram código inválido", true, textos.every((t) => t.includes("Código inválido ou já utilizado")) ? true : textos);
    let sextoErrado = codigoAleatorio();
    while (codigos.includes(sextoErrado)) sextoErrado = codigoAleatorio();
    const sexta = await tentar(sextoErrado);
    medir("recuperação: a 6ª tentativa errada da mesma origem é recusada pelo teto", "Muitas tentativas. Aguarde alguns minutos.", sexta);
    await print(p, "3b-recuperacao-teto-na-sexta");
    await ctx.close();
    await espera(3000);
    const falhas = await exigir(svc.from("api_audit_log").select("action, metadata").eq("action", "auth.recovery_code_failed").eq("actor_user_id", ids.recupera).gte("created_at", desde), "auditoria das falhas");
    const hash = createHash("sha256").update(CONTAS.recupera).digest("hex");
    medir("recuperação: cada falha gravou auth.recovery_code_failed (5 linhas, motivo codigo_invalido, e-mail só em hash)", [5, true], [falhas.length, falhas.every((f) => f.metadata?.motivo === "codigo_invalido" && f.metadata?.email_hash === hash && !JSON.stringify(f.metadata).includes(CONTAS.recupera))]);
    const barradas = await svc.from("api_audit_log").select("id", { count: "exact", head: true }).eq("action", "auth.recovery_code_rate_limited").eq("metadata->>email_hash", hash).gte("created_at", desde);
    medir("recuperação: a 6ª gravou auth.recovery_code_rate_limited", 1, barradas.error ? `erro: ${barradas.error.message}` : barradas.count);
    const fatoresDepois = (await svc.auth.admin.mfa.listFactors({ userId: ids.recupera })).data?.factors ?? [];
    const usados = await svc.from("user_recovery_codes").select("id", { count: "exact", head: true }).eq("user_id", ids.recupera).not("used_at", "is", null);
    medir("recuperação: depois das 6 tentativas o fator segue e nenhum código foi gasto", [fatorOk, 0], [fatoresDepois.some((f) => f.status === "verified"), usados.count]);
    naoProvado.push("recuperação: o acerto (que remove o fator, encerra sessões e avisa por e-mail) não foi exercido, de propósito");
  }

  // 5. E-mail parado só pelo servidor. A caixa não tem senha gravada: a leitura de e-mail
  // (`montarCaixa`) devolve nulo e nunca conecta a servidor de e-mail nenhum.
  if (rodar("5")) {
    const cifraDaCaixa = await exigir(svc.rpc("fn_encrypt_oauth", { plaintext: randomBytes(32).toString("hex") }), "cifra da caixa");
    const caixa = await exigir(svc.from("channel_sessions").insert({ organization_id: orgs.a, provider: "email", display_name: "E-mail de prova p45", status: "WORKING", webhook_secret_encrypted: cifraDaCaixa, email_address: `p45-caixa-${SUFIXO}@exemplo.test`, created_by: ids.dona }).select("id").single(), "caixa de e-mail");
    ids.caixa = caixa.id;
    const contato = (await exigir(svc.from("contacts").insert({ organization_id: orgs.a, name: "Remetente sem prova de dominio", email: `p45-remetente-${SUFIXO}@exemplo.test`, source: "email" }).select("id").single(), "contato do e-mail")).id;
    const conv = String(await exigir(svc.rpc("fn_upsert_wa_conversation", { p_org: orgs.a, p_contact: contato, p_session: ids.caixa }), "conversa"));
    const PARADO = new Date(Date.now() - 600e3).toISOString();
    await exigir(svc.from("conversations").update({ channel: "email", assigned_to_user_id: ids.atendente, assigned_at: new Date().toISOString(), email_parado_em: PARADO }).eq("organization_id", orgs.a).eq("id", conv), "conversa parada");

    const restAt = await sessaoRest("atendente");
    const vista = await restAt.from("conversations").select("id").eq("id", conv);
    medir("e-mail (a): o atendente enxerga a conversa pela REST (a recusa não é de RLS)", 1, vista.error ? `erro: ${vista.error.message}` : vista.data.length);
    const limpa = await restAt.from("conversations").update({ email_parado_em: null }).eq("id", conv).select("id");
    medir("e-mail (a): a REST com a sessão do atendente recusa limpar email_parado_em (42501 do gatilho)", ["42501", true], [limpa.error?.code ?? null, (limpa.error?.message ?? "").includes("email_parado_so_pelo_servidor")]);
    const troca = await restAt.from("conversations").update({ email_parado_em: new Date().toISOString() }).eq("id", conv).select("id");
    medir("e-mail (a): e recusa trocar a data", "42501", troca.error?.code ?? null);
    await restAt.auth.signOut({ scope: "local" }).catch(() => {});
    const aindaParada = await exigir(svc.from("conversations").select("email_parado_em").eq("id", conv).single(), "parada");
    medir("e-mail (a): a conversa segue parada", true, aindaParada.email_parado_em !== null);

    {
      const { ctx, p } = await logado("atendente");
      await abrir(p, `/app/inbox/${conv}`);
      const faixa = p.getByTestId("email-parado");
      await faixa.waitFor({ timeout: 20000 }).catch(() => {});
      const visivel = await faixa.isVisible().catch(() => false);
      medir("e-mail (c, controle): o atendente vê a faixa e não vê o botão de reabrir", [true, 0], [visivel, await p.getByRole("button", { name: "Reabrir o e-mail" }).count()]);
      if (!visivel) naoProvado.push("e-mail (c): a faixa não apareceu para o atendente; o botão ausente sozinho não distingue papel");
      await print(p, "5a-email-parado-visto-pelo-atendente");
      const rota = await api(p, "DELETE", `/api/v1/conversations/${conv}/parada-do-email`);
      medir("e-mail (c, controle): a rota de reabrir recusa o atendente", 403, rota.status);
      await ctx.close();
    }
    {
      const { ctx, p } = await logado("gerente");
      await abrir(p, `/app/inbox/${conv}`);
      const faixa = p.getByTestId("email-parado");
      await faixa.waitFor({ timeout: 20000 }).catch(() => {});
      const botao = p.getByRole("button", { name: "Reabrir o e-mail" });
      medir("e-mail (b): o gerente vê a faixa e o botão de reabrir", [true, true], [await faixa.isVisible().catch(() => false), await botao.isVisible().catch(() => false)]);
      await print(p, "5b-email-parado-gerente-antes");
      await botao.click().catch(() => {});
      await faixa.waitFor({ state: "hidden", timeout: 20000 }).catch(() => {});
      await p.waitForTimeout(1000);
      medir("e-mail (b): depois do clique a faixa some da tela", false, await faixa.isVisible().catch(() => false));
      await print(p, "5c-email-parado-gerente-depois");
      await ctx.close();
    }
    const reaberta = await exigir(svc.from("conversations").select("email_parado_em").eq("id", conv).single(), "reaberta");
    const aud = await exigir(svc.from("api_audit_log").select("actor_user_id, resource_id").eq("organization_id", orgs.a).eq("action", "email_channel.sender_unstopped"), "auditoria");
    medir("e-mail (b): email_parado_em voltou a nulo e há uma linha email_channel.sender_unstopped do gerente", [null, 1, true], [reaberta.email_parado_em, aud.length, aud[0]?.actor_user_id === ids.gerente && aud[0]?.resource_id === conv]);
    medir("e-mail: nenhuma mensagem saiu pela conversa", 0, await contar("messages", { organization_id: orgs.a, conversation_id: conv }));
  }

  // 6. Teto de turnos de IA por contato.
  if (rodar("6")) {
    const { ctx, p } = await logado("dona");
    await abrir(p, "/app/ai/usage");
    await p.getByRole("button", { name: "Editar limite" }).click();
    const campo = p.locator("#turnos-por-contato");
    await campo.waitFor({ timeout: 15000 });
    medir("turnos: o admin vê o campo com 60", "60", await campo.inputValue());
    await print(p, "6a-teto-de-turnos-60");
    await campo.fill("45");
    const dialogo = p.getByRole("dialog");
    await Promise.all([
      p.waitForResponse((r) => r.url().includes("/api/v1/ai/budget") && r.request().method() === "PATCH", { timeout: 30000 }).catch(() => null),
      dialogo.getByRole("button", { name: "Salvar" }).click(),
    ]);
    await dialogo.waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(1000);
    const linha = await exigir(svc.from("ai_budgets").select("max_ai_turns_per_contact_day").eq("organization_id", orgs.a).maybeSingle(), "orçamento");
    medir("turnos: depois de salvar, ai_budgets.max_ai_turns_per_contact_day é 45", 45, linha?.max_ai_turns_per_contact_day ?? null);
    await p.getByRole("button", { name: "Editar limite" }).click();
    await campo.waitFor({ timeout: 15000 });
    medir("turnos: o diálogo reabre mostrando 45", "45", await campo.inputValue());
    await print(p, "6b-teto-de-turnos-45-salvo");
    const salvar = p.getByRole("dialog").getByRole("button", { name: "Salvar" });
    await campo.fill("0");
    const com0 = await salvar.isDisabled();
    await campo.fill("10001");
    const com10001 = await salvar.isDisabled();
    medir("turnos: com 0 e com 10001 o Salvar fica desligado", [true, true], [com0, com10001]);
    await print(p, "6c-teto-de-turnos-fora-do-intervalo");
    await p.keyboard.press("Escape");
    const r0 = await api(p, "PATCH", "/api/v1/ai/budget", { max_ai_turns_per_contact_day: 0 });
    const r1 = await api(p, "PATCH", "/api/v1/ai/budget", { max_ai_turns_per_contact_day: 10001 });
    medir("turnos: a rota recusa 0 e 10001 do admin com 422", [422, 422], [r0.status, r1.status]);
    await ctx.close();
    const auds = await contar("api_audit_log", { organization_id: orgs.a, actor_user_id: ids.dona, resource_type: "ai_budget" }).catch(() => null);
    console.log("linhas de auditoria do orçamento pela dona:", auds);
  }
  if (rodar("6")) {
    const { ctx, p } = await logado("atendente");
    await abrir(p, "/app/ai/usage");
    const rota = new URL(p.url()).pathname;
    await print(p, "6d-teto-de-turnos-atendente-sem-acesso");
    const r = await api(p, "PATCH", "/api/v1/ai/budget", { max_ai_turns_per_contact_day: 50 });
    medir("turnos (controle): o atendente vai para /403 na tela e a rota recusa o PATCH com 403", ["/403", 403], [rota, r.status]);
    await ctx.close();
    const linha = await exigir(svc.from("ai_budgets").select("max_ai_turns_per_contact_day").eq("organization_id", orgs.a).maybeSingle(), "orçamento");
    medir("turnos: depois das recusas o valor segue 45", 45, linha?.max_ai_turns_per_contact_day ?? null);
  }

  // 7. Duração da ligação, num agente de voz desligado.
  if (rodar("7")) {
    const voz = await exigir(svc.from("ai_agents").insert({ organization_id: orgs.a, name: "Agente de voz de prova p45", system_prompt: "Agente de prova desligado. Nao atende.", channel: "voice", is_active: false, kind: "rag_bot", created_by: ids.dona }).select("id").single(), "agente de voz");
    ids.voz = voz.id;
    const { ctx, p } = await logado("dona");
    await abrir(p, `/app/ai/agents/${ids.voz}`);
    await p.getByRole("tab", { name: "Voz" }).click();
    const campo = p.locator("#voice-max-minutes");
    await campo.waitFor({ timeout: 15000 });
    medir("voz: o admin vê a duração máxima com 15", "15", await campo.inputValue());
    await print(p, "7a-duracao-da-ligacao-15");
    await campo.fill("20");
    await Promise.all([
      p.waitForResponse((r) => r.url().includes(`/api/v1/ai/agents/${ids.voz}`) && ["PATCH", "PUT"].includes(r.request().method()), { timeout: 30000 }).catch(() => null),
      p.getByRole("button", { name: "Salvar", exact: true }).first().click(),
    ]);
    await p.waitForTimeout(1500);
    await print(p, "7b-duracao-da-ligacao-20-salva");
    await ctx.close();
    const a = await exigir(svc.from("ai_agents").select("config, is_active").eq("id", ids.voz).single(), "agente depois");
    medir("voz: config.voice_max_minutes ficou 20 e o agente segue desligado", [20, false], [a.config?.voice_max_minutes ?? null, a.is_active]);
  }

  // 8. Anotação de memória vira proposta (MCP real com token dsk_ de prova) e a aprovação.
  if (rodar("8")) {
    const ag = await exigir(svc.from("ai_agents").insert({ organization_id: orgs.a, name: "Assistente de prova p45", system_prompt: "Assistente de prova desligado.", channel: "whatsapp", is_active: false, kind: "mcp_agent", created_by: ids.dona }).select("id").single(), "agente das propostas");
    ids.assistente = ag.id;
    const prefix = `dsk_p45_${randomBytes(3).toString("hex")}`;
    const bearer = `${prefix}_${randomBytes(32).toString("base64url")}`;
    const tk = await exigir(svc.from("api_tokens").insert({
      organization_id: orgs.a, created_by: ids.dona, name: `Token de prova p45 ${SUFIXO}`, prefix,
      token_hash: `\\x${createHash("sha256").update(bearer).digest("hex")}`,
      scopes: ["mcp:read", "mcp:write", "role:manager"], expires_at: new Date(Date.now() + 3600e3).toISOString(), tipo: "integracao",
    }).select("id").single(), "token");
    ids.token = tk.id;
    const memAntes = await contar("org_memory_entries", { organization_id: orgs.a });
    const TITULO = `Regra de prova p45 ${SUFIXO}`;
    const CORPO = `Prova p45: em pedido de troca, conferir a nota fiscal antes de responder (${SUFIXO}).`;
    const res = await fetch(`${BASE}/api/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4501, method: "tools/call", params: { name: "crm_save_org_memory", arguments: { titulo: TITULO, corpo: CORPO } } }) });
    if (res.status >= 500) respostas5xx.push(`${res.status} /api/mcp (fetch)`);
    const texto = await res.text();
    const linha = texto.split("\n").find((l) => l.startsWith("data:"));
    let corpo = null;
    try { corpo = JSON.parse(linha ? linha.slice(5).trim() : texto); } catch {}
    const conteudo = corpo?.result?.content?.[0]?.text ?? "";
    let resultado = null;
    try { resultado = JSON.parse(conteudo); } catch {}
    medir("memória: o MCP da instalação responde à ferramenta com proposta pendente, sem erro", [200, false, "pendente"], [res.status, Boolean(corpo?.error || corpo?.result?.isError), resultado?.proposta?.status ?? conteudo.slice(0, 160)]);
    const propostas = await exigir(svc.from("flywheel_distiller_proposals").select("id, type, content, evidence, applied_at").eq("organization_id", orgs.a), "propostas");
    medir("memória: nasceu uma proposta org_memory_entry pendente com a origem da ferramenta", [1, "org_memory_entry", null, "crm_save_org_memory", TITULO], [propostas.length, propostas[0]?.type, propostas[0]?.applied_at ?? null, propostas[0]?.evidence?.origem, propostas[0]?.evidence?.titulo]);
    medir("memória: nenhuma entrada nasceu na memória da empresa", [0, 0], [memAntes, await contar("org_memory_entries", { organization_id: orgs.a })]);
    await svc.from("api_tokens").delete().eq("id", ids.token);
    const restam = await contar("api_tokens", { organization_id: orgs.a });
    medir("memória: o token de prova foi apagado logo depois do uso", 0, restam);
    if (restam === 0) delete ids.token;

    const { ctx, p } = await logado("dona");
    await abrir(p, `/app/ai/agents/${ids.assistente}`);
    await p.getByRole("tab", { name: "Propostas" }).click();
    const item = p.getByTestId("proposal-item").filter({ hasText: CORPO });
    await item.waitFor({ timeout: 20000 }).catch(() => {});
    const botao = item.getByRole("button", { name: "Aplicar como memória da org" });
    medir("memória: a proposta aparece pendente na tela de Propostas com o botão de aplicar", [true, true], [await item.isVisible().catch(() => false), await botao.isVisible().catch(() => false)]);
    await print(p, "8a-proposta-de-memoria-pendente");
    await Promise.all([
      p.waitForResponse((r) => r.url().includes("/proposals/") && r.url().includes("/apply"), { timeout: 30000 }).catch(() => null),
      botao.click().catch(() => {}),
    ]);
    await p.waitForTimeout(2000);
    await print(p, "8b-proposta-de-memoria-aplicada");
    const entradas = await exigir(svc.from("org_memory_entries").select("title, body, status, source, proposal_id, created_by").eq("organization_id", orgs.a), "entradas");
    medir("memória: depois de aprovar há uma entrada ativa, origem agent, com o título da IA e o autor da aprovação", [1, "active", "agent", TITULO, CORPO, propostas[0]?.id, ids.dona], [entradas.length, entradas[0]?.status, entradas[0]?.source, entradas[0]?.title, entradas[0]?.body, entradas[0]?.proposal_id, entradas[0]?.created_by]);
    const aplicada = await exigir(svc.from("flywheel_distiller_proposals").select("applied_at").eq("id", propostas[0]?.id).single(), "proposta aplicada");
    medir("memória: a proposta ficou aplicada", true, aplicada.applied_at !== null);
    await abrir(p, "/app/ai/memory");
    const naTela = await p.getByText(TITULO).first().isVisible().catch(() => false);
    medir("memória: a entrada aparece na tela de memória da empresa", true, naTela);
    await print(p, "8c-memoria-ativa-na-tela");
    await ctx.close();
  }

  // Rastros de IA e envio nas empresas de prova, antes de apagar.
  const llm = await svc.from("llm_calls").select("id", { count: "exact", head: true }).eq("organization_id", orgs.a);
  const turnos = await svc.from("agent_turn_traces").select("id", { count: "exact", head: true }).eq("organization_id", orgs.a);
  resumo = {
    ...(resumo ?? {}),
    mensagens: await contar("messages", { organization_id: orgs.a }),
    saida: await contar("messages", { organization_id: orgs.a, direction: "outbound" }),
    chamadasDeIa: llm.error ? `erro: ${llm.error.message}` : llm.count,
    turnosDeIa: turnos.error ? `erro: ${turnos.error.message}` : turnos.count,
    automacoes: await contar("automation_rules", { organization_id: orgs.a }),
  };
  medir("envio e IA: nenhuma mensagem de saída, chamada de IA ou turno de IA na empresa de prova", [0, 0, 0], [resumo.saida, resumo.chamadasDeIa, resumo.turnosDeIa]);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const limpeza = await limpar();
  const { data: lista } = await svc.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const restamContas = (lista?.users ?? []).filter((u) => u.email?.startsWith("p45.")).length;
  const restamOrgs = (await svc.from("organizations").select("id").like("slug", "p45-%")).data?.length ?? null;
  const restamTokens = (await svc.from("api_tokens").select("id").like("prefix", "dsk_p45_%")).data?.length ?? null;
  const restamCodigos = ids.recupera ? (await svc.from("user_recovery_codes").select("id").eq("user_id", ids.recupera)).data?.length ?? null : 0;
  const restam = restamContas + (restamOrgs ?? 0) + (restamTokens ?? 0) + (restamCodigos ?? 0);
  const saidaNoFim = await contarSaidaTotal();
  const { count: saidaNaJanela } = await svc.from("messages").select("id", { count: "exact", head: true }).gte("created_at", inicio).eq("direction", "outbound");
  writeFileSync(join(SAIDA, "registro.json"), JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, passos, naoProvado, prints, errosJs, respostas5xx, falhaGeral, resumoDasEmpresasDeProva: resumo, saidaNoBancoNoComeco: saidaNoComeco, saidaNoBancoNoFim: saidaNoFim, saidaNaJanelaDepoisDaLimpeza: saidaNaJanela ?? null, restam }, null, 2));
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}, restam ${restam} (contas ${restamContas}, empresas ${restamOrgs}, tokens ${restamTokens}, códigos ${restamCodigos})`);
  console.log("empresa de prova (apagada na limpeza):", JSON.stringify(resumo));
  console.log("mensagens de saída no banco inteiro: começo", saidaNoComeco, "fim", saidaNoFim, "| criadas na janela, depois da limpeza:", saidaNaJanela ?? null);
  console.log("limpeza:", JSON.stringify(limpeza).slice(0, 500));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("não provado:", JSON.stringify(naoProvado));
}
