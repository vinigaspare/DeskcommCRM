#!/usr/bin/env node
// Prova no ar do item 17 do lote 6 (migration 9972) no crm-teste: os eventos que o CRM publicou
// no Google para um contato saem de lá quando o contato é anonimizado, e quando a agenda é
// desconectada saem ANTES de o token sair do banco.
//
// Não há agenda Google real conectada, e não pode haver: login no Google pede senha, que não
// digitamos, e a conta pessoal do Vinicius está fora. No lugar do Google fica um RECEPTOR HTTP
// real, processo separado dentro do contêiner do worker, ouvindo só em 127.0.0.1. O código real
// do worker chega a ele pela injeção de transporte que já existe no código; nada aqui chama o
// Google (duas travas no script do contêiner, e a contagem das tentativas vai ao registro).
//
// As rodadas agendadas do Google continuam ligadas no crm-teste (a Empresa Alfa tem agenda
// Google de verdade). Para elas nunca alcançarem a conexão fictícia com o Google real:
// - leitura (a cada minuto): a agenda fictícia nasce com o catálogo em dia e a leitura adiada
//   para amanhã, então a rodada não tem o que ler nela;
// - renovação (a cada 10 min): o token fictício vence amanhã, fora da janela de 15 min;
// - publicação e retirada (a cada 5 min): a prova inteira cabe entre duas rodadas. Começa 20 a
//   40 s depois da rodada, sem nenhuma chamada de cron do Google em voo no agendador; a
//   anonimização acontece logo, a retirada dela (que espera 1 min) é drenada antes da rodada
//   seguinte, e o desconectar tira o token. Se o relógio passar de 270 s, o freio apaga os
//   compromissos e a conexão fictícia (e com ela as retiradas) antes da rodada.
//
// Entra só com a conta de teste Beta do .contas-teste (lida na hora, só em memória). Nada aqui
// imprime senha, token, chave nem URL de banco.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });
const SCRIPT_CONTEINER = join(SAIDA, "prova-lote6-google-conteiner.ts.txt");
const SO_PRECONDICOES = process.env.SO_PRECONDICOES === "1";

const SUFIXO = randomBytes(3).toString("hex");
const PORTA = 18760;
const CONTA_DA_AGENDA = `p60-agenda-${SUFIXO}@example.test`;
const CONTATO_A = { nome: `p60 google ${SUFIXO}`, email: `p60-google-${SUFIXO}@example.test` };
const CONTATO_B = { nome: `p60 google ${SUFIXO} b`, email: `p60-google-${SUFIXO}-b@example.test` };
const TIPO = "Consulta"; // presencial: sem Meet, sem chamada à API do Meet

function contaDeTeste(prefixo) {
  const txt = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo cat /opt/stack/crm-teste/.contas-teste"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const campo = (k) => {
    const l = txt.split("\n").find((x) => x.startsWith(`${prefixo}_${k}=`));
    return l ? l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "") : null;
  };
  const email = campo("EMAIL");
  const senha = campo("SENHA");
  if (!email || !senha) throw new Error(`conta ${prefixo} não encontrada em .contas-teste`);
  return { email, senha };
}
const BETA = contaDeTeste("BETA");

const ARQ = "/app/.p60-google.ts";
const ARQ_RECEPTOR = "/app/.p60-google-receptor.ts";
const ssh = (cmd, opcoes = {}) => execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", cmd], { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 20 * 1024 * 1024, ...opcoes });
function copiarScripts() {
  for (const destino of [ARQ, ARQ_RECEPTOR]) {
    execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo docker exec -i crm-teste-worker-1 sh -c 'cat > ${destino}'`], { input: readFileSync(SCRIPT_CONTEINER), stdio: ["pipe", "ignore", "ignore"] });
  }
}
function apagarScripts() {
  try {
    ssh(`sudo docker exec crm-teste-worker-1 rm -f ${ARQ} ${ARQ_RECEPTOR}`);
  } catch {}
}
const b64 = (x) => Buffer.from(JSON.stringify(x ?? {})).toString("base64");
function noConteiner(modo, entrada) {
  const saida = ssh(`sudo docker exec -e P60_MODO=${modo} -e P60_ENTRADA=${b64({ porta: PORTA, calendario: CONTA_DA_AGENDA, ...entrada })} crm-teste-worker-1 sh -c 'cd /app && timeout 120 node --import tsx ${ARQ}'`);
  const linha = saida.split("\n").find((l) => l.startsWith("P60JSON:"));
  const j = linha ? JSON.parse(linha.slice(8)) : { falha: "sem saída do contêiner" };
  for (const h of j.tentativasExternasAoGoogle ?? []) tentativasExternas.push({ modo, host: h });
  if (j.falha) throw new Error(`contêiner (${modo}): ${j.falha}`);
  return j;
}
function iniciarReceptor() {
  ssh(`sudo docker exec -d -e P60_MODO=receptor -e P60_ENTRADA=${b64({ porta: PORTA })} crm-teste-worker-1 sh -c 'cd /app && exec node --import tsx ${ARQ_RECEPTOR} > /tmp/p60-receptor.out 2>&1'`);
}
function processosDoReceptor() {
  try {
    return ssh(`sudo docker exec crm-teste-worker-1 sh -c "ps -o pid,args | grep '[.]p60-google-receptor' | awk '{print \\$1}'"`).split("\n").map((x) => x.trim()).filter(Boolean);
  } catch {
    return [];
  }
}
function pararReceptor() {
  const pids = processosDoReceptor();
  if (pids.length) {
    try {
      ssh(`sudo docker exec crm-teste-worker-1 kill ${pids.join(" ")}`);
    } catch {}
  }
  return pids;
}
function cronDoGoogleEmVoo() {
  try {
    return ssh("sudo docker exec crm-teste-scheduler-1 ps -o args").split("\n").filter((l) => l.includes("agenda-google")).length;
  } catch {
    return -1;
  }
}
function imagemNoAr() {
  try {
    return ssh("sudo docker inspect -f '{{.Config.Image}}' crm-teste-app-1 crm-teste-worker-1 crm-teste-scheduler-1").trim().split("\n");
  } catch {
    return null;
  }
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const segundosNoCiclo = () => {
  const d = new Date();
  return (d.getUTCMinutes() % 5) * 60 + d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;
};

const passos = [];
const tentativasExternas = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: esperado ${JSON.stringify(esperado)} | medido ${JSON.stringify(medido)}`);
  return ok;
}
const linhasDoDiario = (d, metodo) => (d ?? []).filter((l) => l.metodo === metodo);

async function fecharAvisos(p) {
  for (let i = 0; i < 40; i++) {
    const n = await p.locator("[data-sonner-toast]").count();
    if (!n) return;
    await p.locator("[data-sonner-toast] [data-close-button]").first().click({ timeout: 1000 }).catch(() => {});
    await p.waitForTimeout(250);
  }
}
async function criarContato(p, c) {
  await p.goto(`${BASE}/app/contacts`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.getByRole("button", { name: "Adicionar contato" }).click();
  const dialogo = p.getByRole("dialog");
  await dialogo.locator("#name").fill(c.nome);
  await dialogo.locator("#email").fill(c.email);
  const [criou] = await Promise.all([
    p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/contacts" && r.request().method() === "POST", { timeout: 30000 }),
    dialogo.getByRole("button", { name: "Criar contato" }).click(),
  ]);
  const j = await criou.json().catch(() => null);
  await fecharAvisos(p);
  return { status: criou.status(), id: j?.data?.id ?? j?.data?.contact?.id ?? null, code: j?.error?.code ?? null };
}
// O compromisso. A rota da agenda da tela (POST /api/v1/agenda/agendamentos) recusou na primeira
// rodada com 422 agenda_fora_da_jornada: a conta Beta não publicou horários de atendimento, e
// publicar mudaria a configuração da Beta. Então nasce por INSERT mínimo no contêiner.
async function marcar(_p, contato, quando) {
  const titulo = `p60 google ${SUFIXO} ${contato === CONTATOS.a ? "a" : "b"}`;
  const r = noConteiner("compromisso", { org: ORG, tipo: TIPO_ID, contato, usuario: USUARIO, titulo, quando });
  return { status: r.id ? 201 : null, id: r.id ?? null, compromisso: r.compromisso ?? null };
}
async function anonimizarPelaTela(p, contatoId) {
  await p.goto(`${BASE}/app/contacts/${contatoId}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  const botao = p.getByRole("button", { name: "Anonimizar contato" });
  if (!(await botao.isVisible().catch(() => false))) await p.getByRole("button", { name: "Mais ações" }).click().catch(() => {});
  await botao.first().click();
  await p.locator("#anon-justif").fill("Prova p60 da retirada do Google (lote 6, item 17), contato fictício");
  await p.getByRole("button", { name: "Continuar" }).click();
  await p.locator("#anon-confirm").fill("ANONIMIZAR");
  const [r] = await Promise.all([
    p.waitForResponse((x) => new URL(x.url()).pathname === "/api/v1/lgpd/anonymize" && x.request().method() === "POST", { timeout: 60000 }),
    p.getByRole("button", { name: "Anonimizar permanentemente" }).click(),
  ]);
  const j = await r.json().catch(() => null);
  return { status: r.status(), action: j?.data?.action ?? null, code: j?.error?.code ?? null, em: new Date().toISOString() };
}
async function apagarContatoPelaTela(p, c, id) {
  await p.goto(`${BASE}/app/contacts`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await Promise.all([
    p.waitForResponse((r) => r.url().includes("/api/v1/contacts?") && r.url().includes("search="), { timeout: 20000 }).catch(() => null),
    p.getByPlaceholder("Buscar por nome, email ou telefone…").fill(c.email),
  ]);
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1000);
  const lixeira = p.getByRole("button", { name: `Excluir contato ${c.nome}`, exact: true });
  await lixeira.first().waitFor({ timeout: 20000 });
  await lixeira.first().click();
  const dialogo = p.getByRole("alertdialog");
  await dialogo.waitFor({ timeout: 20000 });
  const [apagou] = await Promise.all([
    p.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/contacts/${id}` && r.request().method() === "DELETE", { timeout: 30000 }),
    dialogo.getByRole("button", { name: "Excluir", exact: true }).click(),
  ]);
  return { status: apagou.status() };
}

const inicio = new Date().toISOString();
const imagens = imagemNoAr();
let ORG = null;
let USUARIO = null;
let TIPO_ID = null;
const CONTATOS = { a: null, b: null };
const COMPROMISSOS = { a: null, b: null };
let CONEXAO = null;
let paradaNoPreparo = null;
let falhaGeral = null;
let freio = null;
const estado = {};
const respostas = {};
const medidas = {};
const limpeza = {};
const errosJs = [];
const respostas5xx = [];
let navegador = null;
let pagina = null;
let T = null; // início do ciclo de 5 min em que a prova roda

function conferirRelogio(etapa) {
  if (T === null) return;
  const s = (Date.now() - T) / 1000;
  if (s > 270) throw Object.assign(new Error(`relógio: ${etapa} chegou a ${Math.round(s)} s do ciclo`), { freio: true });
}
function compromissosAte() {
  return [COMPROMISSOS.a, COMPROMISSOS.b].filter(Boolean);
}

copiarScripts();
try {
  // ───────────────────────── 1. Só leitura ─────────────────────────
  const e0 = noConteiner("estado", { email: BETA.email });
  estado.inicio = e0;
  ORG = e0.org;
  USUARIO = e0.usuario;
  TIPO_ID = (e0.tiposAtivos ?? []).find((t) => t.name === TIPO && t.location_kind === "in_person")?.id ?? null;
  const ok1 = medir("preparo: a conta Beta é administradora da Empresa Beta, vínculo único", [1, "admin", "Empresa Beta"], [(e0.vinculos ?? []).length, e0.vinculos?.[0]?.role ?? null, e0.nome]);
  const ok2 = medir(
    "preparo: a Empresa Beta não tem conexão de agenda Google, nem agenda conectada, evento externo, retirada, compromisso com Google ou compromisso p60",
    { conexoes: 0, agendasDasConexoes: 0, eventosExternos: 0, retiradas: 0, compromissosComGoogle: 0, compromissosP60: 0 },
    { conexoes: e0.agenda.conexoes, agendasDasConexoes: e0.agenda.agendasDasConexoes, eventosExternos: e0.agenda.eventosExternos, retiradas: e0.agenda.retiradas, compromissosComGoogle: e0.agenda.compromissosComGoogle, compromissosP60: e0.agenda.compromissosP60 },
  );
  const ok3 = medir("preparo: nenhuma retirada pendente na instalação, nenhuma regra de automação ativa na Beta, tipo Consulta presencial ativo", [0, 0, true], [e0.retiradasPendentesNaInstalacao, (e0.regrasAtivas ?? []).length, Boolean(TIPO_ID)]);
  const ok4 = medir("preparo: o código da 9972 está no contêiner (retiradas.ts e a tabela calendar_google_retiradas)", [true, true], [e0.codigoDaRetiradaNoConteiner, e0.tabelaDaRetirada]);
  console.log("  (agenda da Beta:", JSON.stringify(e0.agenda), "| LGPD da Beta:", JSON.stringify(e0.lgpd), "| conexões Google na instalação:", e0.conexoesNaInstalacao, "| imagens:", JSON.stringify(imagens), ")");
  if (!(ok1 && ok2 && ok3 && ok4)) paradaNoPreparo = "uma das conferências do preparo falhou; nada foi mudado";
  if (processosDoReceptor().length) paradaNoPreparo = "já existe um receptor p60 rodando no contêiner";

  if (paradaNoPreparo || SO_PRECONDICOES) {
    if (paradaNoPreparo) console.log("PAROU NO PREPARO:", paradaNoPreparo);
  } else {
    try {
      // ───────────────────────── 2. Receptor ─────────────────────────
      iniciarReceptor();
      await espera(4000);
      const d0 = noConteiner("diario", {});
      medidas.receptor = { processos: processosDoReceptor().length, diarioNoComeco: (d0.diario ?? []).length };
      if (!medir("receptor: um processo separado no contêiner do worker, ouvindo em 127.0.0.1, diário vazio", [1, 0], [medidas.receptor.processos, medidas.receptor.diarioNoComeco])) throw new Error("receptor não subiu");

      // ───────────────────────── 3. Contatos pela tela ─────────────────────────
      navegador = await chromium.launch();
      const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
      const p = await ctx.newPage();
      pagina = p;
      p.on("pageerror", (e) => errosJs.push(`${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
      p.on("response", (res) => {
        if (res.url().startsWith(BASE) && res.status() >= 500 && !res.url().includes("/revalidate")) respostas5xx.push(`${res.status()} ${res.url().replace(BASE, "").split("?")[0]}`);
      });
      await p.goto(`${BASE}/login`);
      await p.locator("#email").fill(BETA.email);
      await p.locator("#password").fill(BETA.senha);
      await p.getByRole("button", { name: "Entrar", exact: true }).click();
      await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
      await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      respostas.contatoA = await criarContato(p, CONTATO_A);
      respostas.contatoB = await criarContato(p, CONTATO_B);
      CONTATOS.a = respostas.contatoA.id;
      CONTATOS.b = respostas.contatoB.id;
      const c0 = noConteiner("contatos", { org: ORG, ids: [CONTATOS.a, CONTATOS.b].filter(Boolean) });
      if (
        !medir(
          "contatos: os dois contatos p60 criados pela tela (Adicionar contato › Criar contato), com o e-mail fictício e não anonimizados",
          [true, true, 2, [CONTATO_A.email, CONTATO_B.email].sort(), [false, false]],
          [respostas.contatoA.status < 300, respostas.contatoB.status < 300, (c0.contatos ?? []).length, (c0.contatos ?? []).map((c) => c.email).sort(), (c0.contatos ?? []).map((c) => c.anonimizado)],
        )
      )
        throw new Error("contatos não criados como esperado");

      // ───────────────────────── 4. Janela entre duas rodadas de publicação ─────────────────────────
      for (;;) {
        const s = segundosNoCiclo();
        const emVoo = s >= 20 && s <= 40 ? cronDoGoogleEmVoo() : null;
        if (s >= 20 && s <= 40 && emVoo === 0) {
          T = Date.now() - s * 1000;
          medidas.janela = { inicioDoCiclo: new Date(T).toISOString(), segundosNoCiclo: Math.round(s), cronsDoGoogleEmVoo: emVoo };
          break;
        }
        const falta = s < 20 ? 20 - s : 300 - s + 20;
        await espera(Math.max(1000, Math.min(falta * 1000, 20000)));
      }
      console.log("  (janela:", JSON.stringify(medidas.janela), ")");

      // ───────────────────────── 5. Compromisso, conexão fictícia e publicação ─────────────────────────
      const dia = new Date(Date.now() + 30 * 86_400_000);
      const quandoA = new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), 17, 0)).toISOString();
      const quandoB = new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), 18, 0)).toISOString();
      respostas.compromissoA = await marcar(p, CONTATOS.a, quandoA);
      COMPROMISSOS.a = respostas.compromissoA.id;
      if (!medir("compromisso A: nasceu por INSERT mínimo para o contato p60, 30 dias à frente, confirmado, sem identidade do Google", [201, true, null, null], [respostas.compromissoA.status, Boolean(COMPROMISSOS.a), respostas.compromissoA.compromisso?.google_event_id ?? null, respostas.compromissoA.compromisso?.google_connection_id ?? null])) throw new Error(`compromisso A não marcado (${JSON.stringify(respostas.compromissoA)})`);
      conferirRelogio("compromisso A");
      const con = noConteiner("conectar", { org: ORG, usuario: USUARIO, conta: CONTA_DA_AGENDA, sufixo: SUFIXO });
      CONEXAO = con.conexao;
      medidas.conexao = { conexao: con.estadoDaConexao, agenda: con.estadoDaAgenda };
      medir(
        "conexão fictícia: healthy, google_calendar, token de acesso cifrado presente, sem token de renovação, vence em ~1 dia; agenda principal de destino, owner, com catálogo em dia e leitura adiada para amanhã",
        ["healthy", "google_calendar", "presente", "ausente", true, true, "owner", true, true],
        [con.estadoDaConexao?.status, con.estadoDaConexao?.provider, con.estadoDaConexao?.tokenDeAcesso, con.estadoDaConexao?.tokenDeRenovacao, Date.parse(con.estadoDaConexao?.token_expires_at) > Date.now() + 23 * 3600_000, con.estadoDaAgenda?.is_destination, con.estadoDaAgenda?.access_role, Date.parse(con.estadoDaAgenda?.sync_next_attempt_at) > Date.now() + 23 * 3600_000, Date.parse(con.estadoDaAgenda?.catalog_checked_at) > Date.now() - 120_000],
      );
      conferirRelogio("conexão");
      const pubA = noConteiner("publicar", { org: ORG, compromisso: COMPROMISSOS.a });
      medidas.publicacaoA = pubA;
      const postA = linhasDoDiario(pubA.chamadasNoReceptor, "POST");
      const eventoA = pubA.depois?.google_event_id;
      medir(
        "publicação A: o executor real do cron (reconcileAppointment) publicou pelo receptor: GET do evento (404), GET da agenda, POST com sendUpdates=all e o id deskcommapp+id do compromisso; o compromisso ficou com conexão, agenda e id externo, etag do receptor, sem escrita pendente e revisão sincronizada",
        ["processed", ["GET", "GET", "POST"], 404, `deskcommapp${COMPROMISSOS.a.replace(/-/g, "")}`, "all", CONEXAO, CONTA_DA_AGENDA, true, null, true, "presente"],
        [pubA.resultado, (pubA.chamadasNoReceptor ?? []).map((l) => l.metodo), pubA.chamadasNoReceptor?.[0]?.resposta, eventoA, postA[0]?.query?.sendUpdates ?? null, pubA.depois?.google_connection_id, pubA.depois?.google_calendar_id, /^"p60-\d+"$/.test(pubA.depois?.google_etag ?? ""), pubA.depois?.google_pending_write, pubA.depois?.google_synced_local_revision === pubA.depois?.google_local_revision, postA[0]?.authorization],
      );
      medir("publicação A: a agenda fictícia continua com a leitura adiada para amanhã (a rodada de leitura do Google, a cada minuto, não tem o que ler nela)", true, (pubA.agendasDaConexao ?? []).length === 1 && Date.parse(pubA.agendasDaConexao[0].sync_next_attempt_at) > Date.now() + 23 * 3600_000);
      medir("publicação A: o receptor guardou o evento com o id que o CRM cunhou e o convite do contato p60 (1 convidado)", [eventoA, 1], [postA[0]?.eventoCriado ?? null, postA[0]?.convidados ?? null]);
      conferirRelogio("publicação A");

      // ───────────────────────── 6. Anonimização pela tela ─────────────────────────
      const nAntes = (noConteiner("diario", {}).diario ?? []).length;
      respostas.anonimizar = await anonimizarPelaTela(p, CONTATOS.a);
      const ap = noConteiner("apos-anonimizar", { org: ORG, compromissos: [COMPROMISSOS.a] });
      medidas.aposAnonimizar = ap;
      const ret = (ap.retiradas ?? []).filter((r) => r.appointment_id === COMPROMISSOS.a);
      const folgaS = ret[0] ? (Date.parse(ret[0].proxima_em) - Date.parse(ret[0].criada_em)) / 1000 : null;
      medir(
        "anonimização: pela tela (Anonimizar contato › Continuar › ANONIMIZAR › Anonimizar permanentemente) a rota respondeu 200 e o gatilho gravou UMA intenção em calendar_google_retiradas, com a conexão, a agenda e o id do evento publicado, motivo contato_anonimizado, pendente, com 1 min de folga",
        [200, 1, CONEXAO, CONTA_DA_AGENDA, eventoA, "contato_anonimizado", null, null, 0, 60],
        [respostas.anonimizar.status, ret.length, ret[0]?.connection_id, ret[0]?.external_calendar_id, ret[0]?.external_event_id, ret[0]?.motivo, ret[0]?.resultado, ret[0]?.concluida_em, ret[0]?.tentativas, folgaS === null ? null : Math.round(folgaS)],
      );
      medir(
        "anonimização: o receptor não recebeu nada nesse momento (o gatilho não faz HTTP), e o compromisso perdeu a projeção, a reivindicação e o convidado, guardando o id externo",
        [nAntes, null, false, eventoA],
        [(ap.diario ?? []).length, ap.compromissos?.[0]?.projecaoBase ?? null, ap.compromissos?.[0]?.reivindicada, ap.compromissos?.[0]?.google_event_id],
      );
      const cAnon = noConteiner("contatos", { org: ORG, ids: [CONTATOS.a] });
      medir("anonimização: o contato p60 está anonimizado no banco e sem o e-mail", [true, null], [cAnon.contatos?.[0]?.anonimizado, cAnon.contatos?.[0]?.email ?? null]);
      conferirRelogio("anonimização");

      // ───────────────────────── 7. Rodada da retirada ─────────────────────────
      const vence = ret[0] ? Date.parse(ret[0].proxima_em) : Date.now();
      while (Date.now() < vence + 2000) await espera(1000);
      conferirRelogio("antes da drenagem");
      const dr = noConteiner("drenar", { org: ORG, conexao: CONEXAO, compromissos: [COMPROMISSOS.a] });
      medidas.drenagem = dr;
      const delA = linhasDoDiario(dr.chamadasNoReceptor, "DELETE");
      const retDepois = (dr.depois ?? []).find((r) => r.appointment_id === COMPROMISSOS.a);
      medir(
        "rodada: retirarEventosDoGoogle como o cron a chama (sem recorte, só o transporte no receptor), sem pendência de fora: o receptor recebeu UMA chamada, DELETE no evento do compromisso A, sendUpdates=none, sem If-Match, com Authorization, e respondeu 204",
        [0, 1, "DELETE", `/calendar/v3/calendars/${encodeURIComponent(CONTA_DA_AGENDA)}/events/${eventoA}`, { sendUpdates: "none" }, null, "presente", 204],
        [dr.pendentesDeFora, (dr.chamadasNoReceptor ?? []).length, delA[0]?.metodo ?? null, delA[0]?.caminho ?? null, delA[0]?.query ?? null, delA[0]?.ifMatch ?? null, delA[0]?.authorization ?? null, delA[0]?.resposta ?? null],
      );
      medir("rodada: no banco a retirada ficou concluída como retirado, sem nova tentativa; o resumo da rodada conta 1 retirado na Beta", ["retirado", true, 0, 1], [retDepois?.resultado ?? null, Boolean(retDepois?.concluida_em), retDepois?.tentativas, dr.resumo?.porOrganizacao?.[ORG]?.retirados ?? null]);
      conferirRelogio("drenagem");

      // ───────────────────────── 8. Segundo compromisso e desconectar ─────────────────────────
      respostas.compromissoB = await marcar(p, CONTATOS.b, quandoB);
      COMPROMISSOS.b = respostas.compromissoB.id;
      if (!medir("compromisso B: marcado do mesmo jeito, para o segundo contato p60", [201, true], [respostas.compromissoB.status, Boolean(COMPROMISSOS.b)])) throw new Error(`compromisso B não marcado (${JSON.stringify(respostas.compromissoB)})`);
      const pubB = noConteiner("publicar", { org: ORG, compromisso: COMPROMISSOS.b });
      medidas.publicacaoB = pubB;
      const eventoB = pubB.depois?.google_event_id;
      medir("publicação B: publicado pelo receptor como o A (GET, GET, POST), com o id deskcommapp+id do compromisso B", ["processed", ["GET", "GET", "POST"], `deskcommapp${COMPROMISSOS.b.replace(/-/g, "")}`], [pubB.resultado, (pubB.chamadasNoReceptor ?? []).map((l) => l.metodo), eventoB]);
      conferirRelogio("publicação B");
      const ds = noConteiner("desconectar", { org: ORG, usuario: USUARIO, conexao: CONEXAO, compromissos: [COMPROMISSOS.a, COMPROMISSOS.b] });
      medidas.desconectar = ds;
      const dels = linhasDoDiario(ds.chamadasNoReceptor, "DELETE");
      const delB = dels.find((l) => l.caminho?.endsWith(`/events/${eventoB}`));
      const delA2 = dels.find((l) => l.caminho?.endsWith(`/events/${eventoA}`));
      const marcoB = (ds.marcos ?? []).find((m) => m.evento === "resposta_do_receptor" && m.caminho?.endsWith(`/events/${eventoB}`));
      const marcoToken = (ds.marcos ?? []).find((m) => m.evento === "token_apagado_no_banco");
      medir(
        "desconectar: fn_google_enfileirar_retiradas por conexão gravou a intenção do compromisso B, e a retirada (módulo com a opção conexoes, como a rota o chama) mandou ao receptor o DELETE do evento B, sendUpdates=none, sem If-Match, com Authorization, respondido 204",
        [true, 204, { sendUpdates: "none" }, null, "presente"],
        [(ds.retiradasEnfileiradas ?? []).some((r) => r.appointment_id === COMPROMISSOS.b && r.motivo === "agenda_desconectada" && r.resultado === null), delB?.resposta ?? null, delB?.query ?? null, delB?.ifMatch ?? null, delB?.authorization ?? null],
      );
      medidas.desconectarCompromissoA = { enfileiradas: ds.enfileiradas, deleteDoA: delA2 ?? null, retiradaDoA: (ds.retiradasDepois ?? []).find((r) => r.appointment_id === COMPROMISSOS.a) ?? null };
      console.log("  (desconectar, compromisso A já retirado:", JSON.stringify(medidas.desconectarCompromissoA), ")");
      medir(
        "desconectar, ORDEM: quando o receptor respondeu ao DELETE do evento B o token ainda estava no banco (presente, conexão healthy); só depois a conexão ficou disconnected e sem token",
        ["presente", "healthy", true, "ausente", "disconnected"],
        [marcoB?.tokenNoBanco ?? null, marcoB?.statusDaConexao ?? null, Boolean(marcoB && marcoToken && Date.parse(marcoB.t) <= Date.parse(marcoToken.t)), marcoToken?.tokenNoBanco ?? null, marcoToken?.statusDaConexao ?? null],
      );
      const rB = (ds.retiradasDepois ?? []).find((r) => r.appointment_id === COMPROMISSOS.b);
      const rA = (ds.retiradasDepois ?? []).find((r) => r.appointment_id === COMPROMISSOS.a);
      medir("desconectar: no banco, a retirada de B concluída como retirado, nenhuma pendente na conexão, e a conexão ficou disconnected sem token de acesso nem de renovação", ["retirado", 0, "disconnected", "ausente", "ausente"], [rB?.resultado ?? null, Object.values(ds.pendentes ?? {}).reduce((a, b) => a + b, 0), ds.conexaoDepois?.status, ds.conexaoDepois?.tokenDeAcesso, ds.conexaoDepois?.tokenDeRenovacao]);
      void rA;
    } catch (e) {
      falhaGeral = String(e?.message ?? e).slice(0, 400);
      if (e?.freio) freio = falhaGeral;
      console.log("PAROU:", falhaGeral);
    } finally {
      // ───────────────────────── 9. Limpeza ─────────────────────────
      try {
        if (ORG) {
          const l = noConteiner("limpar", { org: ORG, conta: CONTA_DA_AGENDA, compromissos: compromissosAte() });
          limpeza.banco = l;
          console.log("  (limpeza no banco:", JSON.stringify({ compromissos: l.compromissosApagados, conexoes: l.conexoesApagadas ?? 0, erro: [l.erroCompromissos, l.erroConexao ?? null] }), ")");
        }
      } catch (e) {
        limpeza.falhaBanco = String(e?.message ?? e).slice(0, 300);
        console.log("LIMPEZA DO BANCO PAROU:", limpeza.falhaBanco);
      }
      try {
        limpeza.receptor = { diarioFinal: noConteiner("diario", {}).diario ?? [] };
      } catch (e) {
        limpeza.receptor = { falha: String(e?.message ?? e).slice(0, 200) };
      }
      limpeza.receptor.processosParados = pararReceptor();
      await espera(1500);
      limpeza.receptor.processosDepois = processosDoReceptor().length;
      try {
        // O contato A só fica se foi anonimizado (é irreversível); senão sai pela tela também.
        const ca = CONTATOS.a ? noConteiner("contatos", { org: ORG, ids: [CONTATOS.a] }).contatos?.[0] : null;
        if (pagina && ca && !ca.anonimizado) limpeza.apagarContatoA = await apagarContatoPelaTela(pagina, CONTATO_A, CONTATOS.a);
      } catch (e) {
        limpeza.falhaContatoA = String(e?.message ?? e).slice(0, 300);
        console.log("LIMPEZA DO CONTATO A PAROU:", limpeza.falhaContatoA);
      }
      try {
        if (pagina && CONTATOS.b) limpeza.apagarContatoB = await apagarContatoPelaTela(pagina, CONTATO_B, CONTATOS.b);
      } catch (e) {
        limpeza.falhaContatoB = String(e?.message ?? e).slice(0, 300);
        console.log("LIMPEZA DO CONTATO B PAROU:", limpeza.falhaContatoB);
      }
      if (navegador) await navegador.close().catch(() => {});
    }

    // ───────────────────────── 10. Estado final ─────────────────────────
    const fim = noConteiner("agenda", { org: ORG, desde: inicio });
    estado.fim = fim;
    const cFim = noConteiner("contatos", { org: ORG, ids: [CONTATOS.a, CONTATOS.b].filter(Boolean) });
    estado.contatosNoFim = cFim.contatos;
    medir("fim: a agenda da Beta voltou ao estado do passo 1 (conexões, agendas, eventos externos, retiradas, compromissos, compromissos com Google e p60)", estado.inicio.agenda, fim.agenda);
    medir("fim: receptor parado, nenhuma retirada pendente na instalação, e as conexões Google da instalação são as do começo", [0, 0, estado.inicio.conexoesNaInstalacao], [limpeza.receptor?.processosDepois ?? null, fim.retiradasPendentesNaInstalacao, fim.conexoesNaInstalacao]);
    medir(
      "fim: do contato A sobra só a ficha anonimizada (irreversível), sem e-mail; o contato B foi apagado pela tela",
      [1, true, null],
      [(cFim.contatos ?? []).length, cFim.contatos?.find((c) => c.id === CONTATOS.a)?.anonimizado ?? null, cFim.contatos?.find((c) => c.id === CONTATOS.a)?.email ?? null],
    );
    medir("nada para fora: nenhuma mensagem de saída nem mensagem agendada nasceu na Empresa Beta durante a prova", [0, 0], [fim.mensagensDeSaidaNaJanela, fim.mensagensAgendadasNaJanela]);
    medir("nenhuma chamada ao Google: as travas do fetch global não registraram tentativa em nenhum passo", [], tentativasExternas);
  }
} finally {
  apagarScripts();
}

writeFileSync(
  join(SAIDA, "registro-google.json"),
  JSON.stringify(
    {
      inicio,
      fim: new Date().toISOString(),
      base: BASE,
      imagens,
      item: "lote 6, item 17: retirada do Google dos eventos que o CRM publicou para um contato anonimizado e para uma agenda desconectada (migration 9972, calendar_google_retiradas, fn_google_redact_contact, fn_google_enfileirar_retiradas, lib/agenda/google/retiradas.ts)",
      sufixo: SUFIXO,
      ficticios: { contatoA: CONTATO_A, contatoB: CONTATO_B, contaDaAgenda: CONTA_DA_AGENDA },
      ids: { org: ORG, contatos: CONTATOS, compromissos: COMPROMISSOS, conexao: CONEXAO },
      o_que_nao_e_real: [
        "O próprio Google. No lugar da API do Google Calendar fica um receptor HTTP desta prova (modo receptor de prova-lote6-google-conteiner.ts.txt), processo separado no contêiner do worker, só em 127.0.0.1, que responde como o Google: 404/200 nos GETs, evento com id no POST, 204 no DELETE e 410 no DELETE de evento já apagado. O código do app chega a ele pela injeção de transporte que já existe (transport em reconcileAppointment e retirarEventosDoGoogle); o endereço do Google no código não mudou.",
        "A conexão de agenda Google e a agenda principal dela nasceram por INSERT (o OAuth do Google pede senha). O token é inventado e foi cifrado pelo helper do app (encryptWebhookSecret, o mesmo do callback). Três valores foram escolhidos para as rodadas agendadas do Google não alcançarem a conexão com o Google real: o token vence em 1 dia (fora da janela de renovação), a agenda nasce com o catálogo em dia e a leitura adiada para o dia seguinte. A conexão nasce connecting e vira healthy depois da agenda.",
        "Os dois compromissos p60 nasceram por INSERT mínimo (organização, tipo Consulta presencial, contato p60, dono = conta Beta, título p60, início 30 dias à frente, 30 min, confirmado), sem identidade do Google. A rota da agenda (POST /api/v1/agenda/agendamentos), tentada antes com a sessão da conta Beta, recusou com 422 agenda_fora_da_jornada: a conta Beta não publicou horários de atendimento, e publicar mudaria a configuração da Beta. A identidade do Google (conexão, agenda, id deskcommapp+id e a reserva) foi cunhada pela reivindicação do executor, pelo caminho de verdade.",
        "A publicação e a drenagem rodaram como o cron agenda-google-push as chama (reconcileAppointment e retirarEventosDoGoogle), mas num processo da prova dentro do contêiner do worker, não pela rota do cron: a rota não aceita transporte. A auditoria que a rota do cron grava (agenda.google.retirada_executada) e a soltura de tokens de agendas desconectadas (soltarTokensSemRetiradaPendente, que olha a instalação inteira) não foram chamadas.",
        "O desconectar não passou pela rota DELETE /api/v1/agenda/google/desconectar nem pelo botão da tela: no ar a rota fala com o Google de verdade e não aceita transporte. O módulo rodou com a opção conexoes, como a rota o chama, e os passos da rota foram repetidos na mesma ordem (enfileirar por conexão, retirar com prazo de 20 s, conferir pendências, apagar eventos externos e agendas, apagar o token). A auditoria que a rota grava não foi escrita.",
        "A limpeza apagou os compromissos p60 e a conexão fictícia direto no banco (com ela, por cascata, as linhas de calendar_google_retiradas desta prova, que estão neste registro).",
      ],
      primeiraRodada: { inicio: "2026-11-13T22:18:19.242Z", fim: "2026-11-13T22:20:45.511Z", sufixo: "082838", desfecho: "parou no compromisso A: POST /api/v1/agenda/agendamentos respondeu 422 agenda_fora_da_jornada. Nenhuma conexão foi criada e o receptor não recebeu nada; os dois contatos p60 criados pela tela foram apagados pela lixeira (204 e 204) e a agenda da Beta ficou como no passo 1." },
      paradaNoPreparo,
      freio,
      passos,
      respostas,
      medidas,
      estado,
      tentativasExternasAoGoogle: tentativasExternas,
      errosJs,
      respostas5xx,
      falhaGeral,
      limpeza,
    },
    null,
    2,
  ),
);
console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}`);
