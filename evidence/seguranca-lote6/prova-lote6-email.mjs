#!/usr/bin/env node
// Prova no ar do item 20 do lote 6 (channel-sessions:email-round-stale-metadata-overwrite) no
// crm-teste: a rodada de leitura do e-mail grava só o ponteiro da leitura, por
// `fn_email_gravar_leitura` (migration 9973), e não desfaz um ajuste do canal feito no meio,
// nem uma caixa arquivada.
//
// Com autorização do Vinicius ("Pode subir"), a caixa é descartável: um GreenMail 2.1.0 no
// vps-maestro (IMAP 143, SMTP 2525 de crm-teste.maestroestrategia.com), alcançável só de dentro
// da VPS. Todo e-mail desta prova sai de dentro da VPS (contêiner do worker), de um remetente
// fictício (`p60-remetente@example.test`), e o GreenMail não repassa nada para fora.
//
// Entra só com a conta de teste Beta do .contas-teste (lida na hora, só em memória). O usuário e
// a senha da caixa descartável são lidos de um arquivo local, ficam só em memória e vão ao
// contêiner pela entrada padrão. Nada aqui imprime senha, token, chave nem URL de banco.
//
// Além da rodada chamada pela linha da crontab, a prova provoca a corrida que a 9973 fecha: tira
// a foto da caixa ANTES de um ajuste pela tela, espera o ajuste aparecer no banco e só então
// roda a leitura de verdade (`lerCaixa`) com a foto velha, como faria uma rodada que começou
// antes do clique. Antes da 9973, essa gravação regravava o `metadata` inteiro da foto.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const BASE = "https://crm-teste.maestroestrategia.com";
const HOST_DA_CAIXA = "crm-teste.maestroestrategia.com";
const IMAP_PORTA = 143;
const SMTP_PORTA = 2525;
const CAIXA = "p60caixa@crm-teste.maestroestrategia.com";
const REMETENTE = "p60-remetente@example.test";
const NOME_DO_REMETENTE = "p60 remetente";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });
const SCRIPT_CONTEINER = join(SAIDA, "prova-lote6-email-conteiner.ts.txt");
const ARQUIVO_DA_CREDENCIAL = process.env.CRED_GREENMAIL;
if (!ARQUIVO_DA_CREDENCIAL) throw new Error("CRED_GREENMAIL não definida");
const SO_PRECONDICOES = process.env.SO_PRECONDICOES === "1";

// A credencial da caixa descartável: só em memória.
const CRED = (() => {
  const [usuario, senha] = readFileSync(ARQUIVO_DA_CREDENCIAL, "utf8").split("\n").map((l) => l.trim());
  if (!usuario || !senha) throw new Error("credencial da caixa descartável incompleta");
  return { usuario, senha };
})();
const CRED_JSON = JSON.stringify(CRED);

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

// O script de medição fica no contêiner do worker durante a prova e sai no fim.
const ARQ_NO_CONTEINER = "/app/.p60-email.ts";
function copiarScript() {
  execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo docker exec -i crm-teste-worker-1 sh -c 'cat > ${ARQ_NO_CONTEINER}'`], { input: readFileSync(SCRIPT_CONTEINER), stdio: ["pipe", "ignore", "ignore"] });
}
function apagarScript() {
  try {
    execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo docker exec crm-teste-worker-1 rm -f ${ARQ_NO_CONTEINER}`], { stdio: ["ignore", "ignore", "ignore"] });
  } catch {}
}
function comandoNoConteiner(modo, entrada) {
  const b64 = Buffer.from(JSON.stringify(entrada ?? {})).toString("base64");
  return `sudo docker exec -i -e P60_MODO=${modo} -e P60_ENTRADA=${b64} crm-teste-worker-1 sh -c 'cd /app && timeout 240 node --import tsx ${ARQ_NO_CONTEINER}'`;
}
function lerJson(saida) {
  const linha = saida.split("\n").find((l) => l.startsWith("P60JSON:"));
  return linha ? JSON.parse(linha.slice(8)) : { falha: "sem saída do contêiner" };
}
function noConteiner(modo, entrada, comSegredo = false) {
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", comandoNoConteiner(modo, entrada)], { input: comSegredo ? CRED_JSON : "", encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 10 * 1024 * 1024 });
  return lerJson(saida);
}
// A leitura com a foto velha: devolve a foto assim que ela é tirada e o resultado no fim.
function leituraVelha(entrada) {
  const filho = spawn("ssh", ["-o", "BatchMode=yes", "vps-maestro", comandoNoConteiner("leitura-velha", entrada)], { stdio: ["pipe", "pipe", "ignore"] });
  filho.stdin.end("");
  let buf = "";
  let avisarPronto;
  const pronto = new Promise((r) => (avisarPronto = r));
  const fim = new Promise((r) => {
    filho.stdout.on("data", (d) => {
      buf += d.toString();
      const l = buf.split("\n").find((x) => x.startsWith("P60PRONTO:"));
      if (l) avisarPronto(JSON.parse(l.slice(10)));
    });
    filho.on("close", () => {
      avisarPronto(null);
      r(lerJson(buf));
    });
  });
  return { pronto, fim };
}
// A rodada pela linha da crontab, de dentro do contêiner do agendador.
function rodadaPelaCrontab() {
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo docker exec crm-teste-scheduler-1 curl -sS -m 55 -H @/run/deskcomm-cron/header http://app:3000/api/v1/cron/email-inbound"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    const j = JSON.parse(saida);
    return { data: j.data ?? null, erro: j.error?.code ?? null };
  } catch {
    return { bruto: saida.slice(0, 200) };
  }
}
function imagemNoAr() {
  try {
    return execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo docker inspect -f '{{.Config.Image}}' crm-teste-app-1 crm-teste-worker-1 crm-teste-scheduler-1"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
  } catch {
    return null;
  }
}
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const passos = [];
const prints = [];
const observacoes = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: esperado ${JSON.stringify(esperado)} | medido ${JSON.stringify(medido)}`);
  return ok;
}
// Diferenças entre dois objetos, por caminho.
function diferencas(a, b, prefixo = "") {
  const r = [];
  const ehObj = (x) => x && typeof x === "object" && !Array.isArray(x);
  const chaves = new Set([...Object.keys(ehObj(a) ? a : {}), ...Object.keys(ehObj(b) ? b : {})]);
  for (const k of chaves) {
    const x = a?.[k];
    const y = b?.[k];
    const caminho = prefixo ? `${prefixo}.${k}` : k;
    if (ehObj(x) && ehObj(y)) r.push(...diferencas(x, y, caminho));
    else if (JSON.stringify(x) !== JSON.stringify(y)) r.push(caminho);
  }
  return r.sort();
}
const CHAVES_DO_PONTEIRO = ["ultimaUid", "uidValidity", "ultimaLeitura", "erro", "falhaPendente", "ultimaPulada"].map((k) => `email.${k}`);
const soPonteiro = (caminhos) => caminhos.every((c) => CHAVES_DO_PONTEIRO.some((p) => c === p || c.startsWith(`${p}.`)));

async function fecharAvisos(p) {
  for (let i = 0; i < 40; i++) {
    const n = await p.locator("[data-sonner-toast]").count();
    if (!n) return;
    await p.locator("[data-sonner-toast] [data-close-button]").first().click({ timeout: 1000 }).catch(() => {});
    await p.waitForTimeout(250);
  }
}
// Marca para cobrir, na captura, todo elemento cujo texto próprio (ou valor, nos campos) tem um
// telefone ou um e-mail que não seja um dos fictícios p60.
async function marcarDadosReais(p) {
  return p.evaluate(() => {
    let n = 0;
    const real = (texto) => {
      const emails = texto.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
      if (emails.some((e) => !/^p60/i.test(e))) return true;
      const fones = texto.match(/\+?\d[\d\s().-]{6,}\d/g) ?? [];
      return fones.some((t) => t.replace(/\D/g, "").length >= 8 && !/\d{2}\/\d{2}\/\d{4}|\d{1,2}:\d{2}/.test(t));
    };
    for (const el of document.querySelectorAll("body *")) {
      const proprio = [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent ?? "").join(" ");
      const valor = el instanceof HTMLInputElement && el.type !== "password" ? el.value : "";
      if (real(proprio) || real(valor)) {
        el.setAttribute("data-p60-cobrir", "1");
        n++;
      }
    }
    return n;
  });
}
async function capturar(p, nome) {
  await fecharAvisos(p);
  await marcarDadosReais(p);
  await p.screenshot({ path: join(SAIDA, nome), mask: [p.locator("[data-p60-cobrir]")] });
  prints.push(nome);
}
async function abrirAjusteDoEmail(p) {
  await p.goto(`${BASE}/app/settings/email`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.getByRole("heading", { name: /Conectar a caixa|Trocar a caixa ou a senha/ }).first().waitFor({ timeout: 30000 });
}
// O painel "Configurar acesso da IA" da tela do e-mail: escolhe pausar ou liberar.
async function acessoDaIa(p, acao) {
  await p.getByRole("button", { name: "Configurar acesso da IA" }).click();
  const painel = p.getByRole("dialog");
  await painel.getByRole("button", { name: acao === "pausar" ? "Pausar respostas da IA" : "Liberar atendimento ao público" }).waitFor({ timeout: 20000 });
  const pedido = p.waitForResponse((r) => /\/api\/v1\/channel-sessions\/[^/]+\/ai-access$/.test(new URL(r.url()).pathname) && r.request().method() === "PATCH", { timeout: 30000 });
  if (acao === "pausar") {
    await painel.getByRole("button", { name: "Pausar respostas da IA" }).click();
  } else {
    await painel.getByRole("button", { name: "Liberar atendimento ao público" }).click();
    await p.getByRole("alertdialog").getByRole("button", { name: "Confirmar liberação" }).click();
  }
  const res = await pedido;
  const j = await res.json().catch(() => null);
  await p.waitForTimeout(800);
  await p.keyboard.press("Escape").catch(() => {});
  await p.waitForTimeout(500);
  return { status: res.status(), modo: j?.data?.mode ?? null };
}

const inicio = new Date().toISOString();
const imagens = imagemNoAr();
let paradaNoPreparo = null;
let falhaGeral = null;
let ORG = null;
let estado = null;
let CANAL = null;
const respostas = {};
const medidas = {};
const limpeza = {};
const errosJs = [];
const respostas5xx = [];
let navegador = null;
let pagina = null;
let contatoId = null;

copiarScript();
try {
  // ───────────────────────── 1. Preparo: só leitura ─────────────────────────
  estado = noConteiner("estado", { email: BETA.email, endereco: CAIXA, remetente: REMETENTE });
  if (estado.falha) {
    paradaNoPreparo = `contêiner: ${estado.falha}`;
  } else {
    ORG = estado.org;
    const ok1 = medir("preparo: a conta de teste Beta tem um vínculo vivo só, administradora da Empresa Beta, empresa operante", [1, "admin", "Empresa Beta", false], [(estado.vinculos ?? []).length, estado.vinculos?.[0]?.role ?? null, estado.nome, estado.empresaParada]);
    const ok2 = medir("preparo: a Empresa Beta não tem caixa de e-mail viva (conectar outra por cima trocaria a dela) e a caixa p60 não existe em empresa nenhuma", [0, []], [estado.caixasDeEmailVivas, estado.caixaP60EmQualquerEmpresa]);
    const ok3 = medir("preparo: nenhum contato da Empresa Beta com o e-mail do remetente fictício", 0, estado.contatosDoRemetente);
    medidas.canaisNoComeco = estado.canais;
    console.log("  (canais da Beta no começo:", JSON.stringify(estado.canais.map((c) => [c.provider, c.status, c.arquivado, c.metadataDigital])), "| caixas de e-mail vivas na instalação:", estado.caixasDeEmailVivasNaInstalacao, "| imagens:", JSON.stringify(imagens), ")");
    const caixa0 = noConteiner("imap", { host: HOST_DA_CAIXA, porta: IMAP_PORTA }, true);
    medidas.caixaDescartavelNoComeco = caixa0.pastas ?? caixa0.falha;
    const ok4 = medir("preparo: a caixa descartável responde por IMAP de dentro da VPS", true, Array.isArray(caixa0.pastas));
    if (!(ok1 && ok2 && ok3 && ok4)) paradaNoPreparo = "uma das conferências do preparo falhou; nada foi mudado";
  }

  if (paradaNoPreparo || SO_PRECONDICOES) {
    if (paradaNoPreparo) console.log("PAROU NO PREPARO:", paradaNoPreparo);
  } else {
    try {
      // ───────────────────────── 2. Conectar a caixa pela tela ─────────────────────────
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

      await abrirAjusteDoEmail(p);
      await p.locator("#email-modelo").selectOption("outro");
      await p.locator("#email-endereco").fill(CAIXA);
      await p.locator("#email-nome").fill("p60 caixa descartável");
      await p.locator("#email-senha-de-app").fill(CRED.senha);
      await p.getByText("Servidores e usuário (avançado)").click();
      await p.locator("#email-usuario").fill(CRED.usuario);
      await p.locator("#email-imapHost").fill(HOST_DA_CAIXA);
      await p.locator("#email-imapPort").fill(String(IMAP_PORTA));
      await p.locator("#email-smtpHost").fill(HOST_DA_CAIXA);
      await p.locator("#email-smtpPort").fill(String(SMTP_PORTA));
      const [conectou] = await Promise.all([
        p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/canal-email" && r.request().method() === "POST", { timeout: 60000 }),
        p.getByRole("button", { name: "Testar e conectar" }).click(),
      ]);
      const jConectou = await conectou.json().catch(() => null);
      respostas.conectar = { status: conectou.status(), code: jConectou?.error?.code ?? null, message: jConectou?.error?.message ?? null };
      await p.locator('[data-testid="caixa-conectada"]').waitFor({ timeout: 30000 }).catch(() => {});
      const c1 = noConteiner("canal", { org: ORG, endereco: CAIXA });
      CANAL = c1.canal?.id ?? null;
      if (
        !medir(
          "conectar: pela tela (Configurações › E-mail, Outro, servidores no avançado, Testar e conectar), o teste de IMAP e SMTP passa (201), a tela mostra Caixa conectada e o banco tem uma caixa viva WORKING com o ponteiro no fim da caixa e a IA fechada (allowlist, pre_go_live)",
          [201, true, 1, "WORKING", null, "presente", "allowlist", "pre_go_live", true],
          [conectou.status(), await p.locator('[data-testid="caixa-conectada"]').isVisible(), c1.linhas ?? null, c1.canal?.status ?? null, c1.canal?.archived_at ?? null, c1.canal?.senhaCifrada ?? null, c1.canal?.metadata?.ai_gate ?? null, c1.canal?.metadata?.ai_gate_mode ?? null, typeof c1.canal?.metadata?.email?.ultimaUid === "number"],
        )
      ) {
        throw new Error(`a caixa não conectou como esperado (${JSON.stringify(respostas.conectar)})`);
      }
      medidas.metadataAoConectar = c1.canal.metadata;

      // IA desligada pela tela antes de qualquer e-mail chegar.
      respostas.iaPausadaAoConectar = await acessoDaIa(p, "pausar");
      await abrirAjusteDoEmail(p);
      const c2 = noConteiner("canal", { org: ORG, endereco: CAIXA });
      medir(
        "IA: desligada pela tela (Configurar acesso da IA › Pausar respostas da IA) antes do primeiro e-mail; a tela diz IA pausada e o banco diz allowlist e pre_go_live",
        [200, "pre_go_live", true, "allowlist", "pre_go_live"],
        [respostas.iaPausadaAoConectar.status, respostas.iaPausadaAoConectar.modo, await p.getByText("IA pausada", { exact: true }).first().isVisible(), c2.canal?.metadata?.ai_gate ?? null, c2.canal?.metadata?.ai_gate_mode ?? null],
      );
      await capturar(p, "7-1-caixa-conectada.png");

      // ───────────────────────── 3. Primeiro e-mail e a rodada pela crontab ─────────────────────────
      const ptr0 = c2.canal.metadata.email;
      respostas.smtp1 = noConteiner("smtp", { host: HOST_DA_CAIXA, porta: SMTP_PORTA, endereco: CAIXA, remetente: REMETENTE, assunto: "p60 prova leitura", corpo: "Mensagem de prova p60, a primeira. E-mail fictício, sem resposta esperada." }, true);
      medir("e-mail 1: aceito pelo SMTP descartável (de dentro da VPS) para a caixa p60", [[CAIXA], []], [respostas.smtp1.aceitos ?? null, respostas.smtp1.recusados ?? null]);
      await espera(1500);
      respostas.rodada1 = rodadaPelaCrontab();
      console.log("  (rodada 1:", JSON.stringify(respostas.rodada1), ")");
      // A rodada agendada também corre a cada minuto: o e-mail pode ter entrado por ela.
      let conv1 = null;
      for (let i = 0; i < 20; i++) {
        conv1 = noConteiner("conversa", { org: ORG, canal: CANAL, remetente: REMETENTE });
        if ((conv1.mensagensDoCanal ?? []).some((m) => m.assunto === "p60 prova leitura")) break;
        await espera(3000);
      }
      const c3 = noConteiner("canal", { org: ORG, endereco: CAIXA });
      const ptr1 = c3.canal?.metadata?.email ?? {};
      contatoId = conv1.contatos?.[0]?.id ?? null;
      medidas.ponteiroDepoisDoEmail1 = { antes: { ultimaUid: ptr0.ultimaUid, ultimaLeitura: ptr0.ultimaLeitura ?? null }, depois: { ultimaUid: ptr1.ultimaUid, ultimaLeitura: ptr1.ultimaLeitura ?? null, erro: ptr1.erro ?? null } };
      medir(
        "rodada 1: o e-mail entrou (um contato p60 remetente criado pela leitura, uma conversa de canal email nesta caixa, uma mensagem de entrada com o assunto), e o ponteiro andou um (ultimaUid +1, ultimaLeitura gravada, erro nulo)",
        [1, NOME_DO_REMETENTE, 1, "email", 1, ptr0.ultimaUid + 1, true, null, "WORKING"],
        [(conv1.contatos ?? []).length, conv1.contatos?.[0]?.nome ?? null, (conv1.conversas ?? []).length, conv1.conversas?.[0]?.canal ?? null, (conv1.mensagensDoCanal ?? []).filter((m) => m.direcao === "inbound" && m.assunto === "p60 prova leitura").length, ptr1.ultimaUid ?? null, Boolean(ptr1.ultimaLeitura), ptr1.erro ?? null, c3.canal?.status ?? null],
      );
      const conversaId = conv1.conversas?.[0]?.id ?? null;
      await p.goto(`${BASE}/app/inbox`, { timeout: 60000 });
      await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      const naLista = await p.getByText(NOME_DO_REMETENTE).first().isVisible({ timeout: 15000 }).catch(() => false);
      if (conversaId) {
        await p.goto(`${BASE}/app/inbox/${conversaId}`, { timeout: 60000 });
        await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      }
      const corpoVisivel = await p.getByText("Mensagem de prova p60, a primeira.", { exact: false }).first().isVisible({ timeout: 20000 }).catch(() => false);
      medir("inbox: a conversa do p60 remetente aparece na lista da Inbox da Empresa Beta e, aberta, mostra o e-mail lido", [true, true], [naLista, corpoVisivel]);
      await capturar(p, "7-2-email-lido-na-inbox.png");

      // ───────────────────────── 4. Ajuste fora de metadata.email sobrevive à leitura ─────────────────────────
      // O canal de e-mail não aparece em Conexões (sem botão Pausar); o ajuste que a tela dele
      // oferece fora de `metadata.email` é o acesso da IA. Para a corrida valer, a foto da caixa
      // tem de ter a IA ABERTA e o clique tem de FECHÁ-LA: é o sentido perigoso do defeito (a
      // gravação velha reabriria a IA). Nenhum e-mail novo existe na caixa enquanto a IA está
      // aberta; o segundo e-mail só sai depois de a pausa estar no banco.
      const md0 = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal.metadata;
      medidas.metadataAntesDoAjuste = md0;
      await abrirAjusteDoEmail(p);
      respostas.iaLiberada = await acessoDaIa(p, "liberar");
      const mdAberta = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal.metadata;
      medir("ajuste, preparo da corrida: a IA liberada pela tela (Liberar atendimento ao público › Confirmar liberação) fica open no banco", [200, "open", "open"], [respostas.iaLiberada.status, respostas.iaLiberada.modo, mdAberta.ai_gate]);
      const corrida1 = leituraVelha({ org: ORG, canal: CANAL, condicao: "ia-pausada", esperaMs: 120000 });
      const foto1 = await corrida1.pronto;
      medidas.fotoDaCorrida1 = foto1;
      medir("corrida 1: a foto da caixa foi tirada com a IA aberta (open), antes do clique", "open", foto1?.ai_gate ?? null);
      await abrirAjusteDoEmail(p);
      respostas.iaPausadaNoMeio = await acessoDaIa(p, "pausar");
      const r1 = await corrida1.fim;
      respostas.corrida1 = r1;
      const mdDepoisDaCorrida = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal.metadata;
      medir(
        "corrida 1: com a pausa da IA já no banco, a leitura de verdade (lerCaixa) com a foto velha gravou pela fn_email_gravar_leitura (devolveu true) mandando só as chaves do ponteiro, e a IA continua pausada (allowlist, pre_go_live), não open",
        [true, true, ["erro", "falhaPendente", "uidValidity", "ultimaLeitura", "ultimaPulada", "ultimaUid"], true, null, "allowlist", "pre_go_live"],
        [r1.viuOAjuste ?? null, r1.espiao?.[0]?.gravou ?? null, r1.espiao?.[0]?.chavesDoPonteiro ?? null, r1.espiao?.length === 1, r1.leitura?.erro ?? null, mdDepoisDaCorrida.ai_gate ?? null, mdDepoisDaCorrida.ai_gate_mode ?? null],
      );
      medir("corrida 1: a gravação da foto velha aparece no banco (ultimaLeitura avançou para dentro da janela da leitura velha)", true, Boolean(mdDepoisDaCorrida.email?.ultimaLeitura && mdDepoisDaCorrida.email.ultimaLeitura >= r1.inicioDaLeitura));
      medidas.metadataDepoisDaCorrida1 = mdDepoisDaCorrida;

      // A sequência pedida: metadata lido depois do ajuste, segundo e-mail, rodada pela crontab.
      const mdAntes = mdDepoisDaCorrida;
      respostas.smtp2 = noConteiner("smtp", { host: HOST_DA_CAIXA, porta: SMTP_PORTA, endereco: CAIXA, remetente: REMETENTE, assunto: "p60 prova leitura 2", corpo: "Mensagem de prova p60, a segunda. E-mail fictício, sem resposta esperada." }, true);
      medir("e-mail 2: aceito pelo SMTP descartável", [[CAIXA], []], [respostas.smtp2.aceitos ?? null, respostas.smtp2.recusados ?? null]);
      await espera(1500);
      respostas.rodada2 = rodadaPelaCrontab();
      console.log("  (rodada 2:", JSON.stringify(respostas.rodada2), ")");
      let conv2 = null;
      for (let i = 0; i < 20; i++) {
        conv2 = noConteiner("conversa", { org: ORG, canal: CANAL, remetente: REMETENTE });
        if ((conv2.mensagensDoCanal ?? []).some((m) => m.assunto === "p60 prova leitura 2")) break;
        await espera(3000);
      }
      const mdDepois = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal.metadata;
      const mudou = diferencas(mdAntes, mdDepois);
      medidas.metadataDepoisDaRodada2 = mdDepois;
      medidas.chavesQueMudaramNaRodada2 = mudou;
      medir(
        "rodada 2: o segundo e-mail entrou, o ponteiro andou (ultimaUid +1), a IA continua como deixei pela tela (allowlist, pre_go_live) e, entre antes e depois, só chaves do ponteiro em metadata.email mudaram",
        [1, (mdAntes.email?.ultimaUid ?? -1) + 1, "allowlist", "pre_go_live", true],
        [(conv2.mensagensDoCanal ?? []).filter((m) => m.assunto === "p60 prova leitura 2").length, mdDepois.email?.ultimaUid ?? null, mdDepois.ai_gate ?? null, mdDepois.ai_gate_mode ?? null, mudou.length > 0 && soPonteiro(mudou)],
      );
      console.log("  (chaves que mudaram na rodada 2:", JSON.stringify(mudou), ")");
      const mudouDesdeConectar = diferencas(medidas.metadataAoConectar, mdDepois);
      medidas.chavesQueMudaramDesdeConectar = mudouDesdeConectar;

      // ───────────────────────── 5. Caixa arquivada fica arquivada ─────────────────────────
      const antesDeArquivar = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal;
      const conv3a = noConteiner("conversa", { org: ORG, canal: CANAL, remetente: REMETENTE });
      const corrida2 = leituraVelha({ org: ORG, canal: CANAL, condicao: "arquivada", esperaMs: 120000 });
      const foto2 = await corrida2.pronto;
      medidas.fotoDaCorrida2 = foto2;
      await abrirAjusteDoEmail(p);
      await p.getByRole("button", { name: "Desconectar", exact: true }).click();
      const [desconectou] = await Promise.all([
        p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/canal-email" && r.request().method() === "DELETE", { timeout: 30000 }),
        p.getByRole("button", { name: "Confirmar: desconectar a caixa" }).click(),
      ]);
      respostas.desconectar = { status: desconectou.status() };
      const r2 = await corrida2.fim;
      respostas.corrida2 = r2;
      const depoisDaCorrida2 = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal;
      medir(
        "corrida 2: com a caixa já desconectada pela tela (Desconectar › Confirmar), a leitura de verdade com a foto de antes pediu a gravação e a função recusou (devolveu false); o canal segue arquivado, STOPPED, sem senha, e o ponteiro (ultimaUid e ultimaLeitura) é o de antes",
        [false, 200, true, false, true, "STOPPED", "ausente", antesDeArquivar.metadata.email.ultimaUid, antesDeArquivar.metadata.email.ultimaLeitura],
        [foto2?.arquivada ?? null, desconectou.status(), r2.viuOAjuste ?? null, r2.espiao?.[0]?.gravou ?? null, Boolean(depoisDaCorrida2.archived_at), depoisDaCorrida2.status, depoisDaCorrida2.senhaCifrada, depoisDaCorrida2.metadata.email?.ultimaUid ?? null, depoisDaCorrida2.metadata.email?.ultimaLeitura ?? null],
      );
      respostas.smtp3 = noConteiner("smtp", { host: HOST_DA_CAIXA, porta: SMTP_PORTA, endereco: CAIXA, remetente: REMETENTE, assunto: "p60 prova leitura 3", corpo: "Mensagem de prova p60, a terceira, depois de a caixa ser desconectada." }, true);
      medir("e-mail 3: aceito pelo SMTP descartável, depois de a caixa ser desconectada", [[CAIXA], []], [respostas.smtp3.aceitos ?? null, respostas.smtp3.recusados ?? null]);
      await espera(1500);
      respostas.rodada3 = rodadaPelaCrontab();
      console.log("  (rodada 3:", JSON.stringify(respostas.rodada3), ")");
      // Espera passar a rodada agendada do minuto seguinte também.
      await espera(65000);
      const depoisDaRodada3 = noConteiner("canal", { org: ORG, endereco: CAIXA }).canal;
      const conv3 = noConteiner("conversa", { org: ORG, canal: CANAL, remetente: REMETENTE });
      medir(
        "rodada 3: depois do terceiro e-mail e de duas rodadas (a da crontab e a agendada), o canal continua arquivado, STOPPED, sem senha, o metadata é o mesmo de logo depois do arquivamento e o terceiro e-mail não entrou no CRM",
        [true, "STOPPED", "ausente", [], 0, (conv3a.mensagensDoCanal ?? []).length],
        [Boolean(depoisDaRodada3.archived_at), depoisDaRodada3.status, depoisDaRodada3.senhaCifrada, diferencas(depoisDaCorrida2.metadata, depoisDaRodada3.metadata), (conv3.mensagensDoCanal ?? []).filter((m) => m.assunto === "p60 prova leitura 3").length, (conv3.mensagensDoCanal ?? []).length],
      );
      medidas.canalNoFim = depoisDaRodada3;
      await abrirAjusteDoEmail(p);
      medir("tela: depois da rodada, Configurações › E-mail não mostra caixa conectada e oferece Conectar a caixa", [0, true], [await p.locator('[data-testid="caixa-conectada"]').count(), await p.getByRole("heading", { name: "Conectar a caixa" }).isVisible()]);
      await capturar(p, "7-3-caixa-arquivada-nao-volta.png");
    } catch (e) {
      falhaGeral = String(e?.message ?? e).slice(0, 400);
      console.log("PAROU:", falhaGeral);
    } finally {
      // ───────────────────────── 6. Limpeza ─────────────────────────
      try {
        if (ORG) {
          const c = noConteiner("canal", { org: ORG, endereco: CAIXA });
          if (c.canal && !c.canal.archived_at && pagina) {
            await abrirAjusteDoEmail(pagina);
            await pagina.getByRole("button", { name: "Desconectar", exact: true }).click();
            await pagina.getByRole("button", { name: "Confirmar: desconectar a caixa" }).click();
            await pagina.waitForTimeout(2000);
          }
          const c2 = noConteiner("canal", { org: ORG, endereco: CAIXA });
          limpeza.canal = c2.canal ? { arquivado: Boolean(c2.canal.archived_at), status: c2.canal.status, senha: c2.canal.senhaCifrada } : null;
          if (c2.canal) medir("limpeza: a caixa p60 está desconectada (arquivada, STOPPED, sem senha)", [true, "STOPPED", "ausente"], [Boolean(c2.canal.archived_at), c2.canal.status, c2.canal.senhaCifrada]);
        }
        const conv = ORG ? noConteiner("conversa", { org: ORG, canal: CANAL, remetente: REMETENTE }) : { contatos: [] };
        for (const alvo of conv.contatos ?? []) {
          const p = pagina;
          if (!p) break;
          await p.goto(`${BASE}/app/contacts`, { timeout: 60000 });
          await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
          await Promise.all([
            p.waitForResponse((r) => r.url().includes("/api/v1/contacts?") && r.url().includes("search="), { timeout: 20000 }).catch(() => null),
            p.getByPlaceholder("Buscar por nome, email ou telefone…").fill(REMETENTE),
          ]);
          await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
          await p.waitForTimeout(1000);
          const lixeira = p.getByRole("button", { name: `Excluir contato ${alvo.nome}`, exact: true });
          await lixeira.first().waitFor({ timeout: 20000 });
          await lixeira.first().click();
          const dialogo = p.getByRole("alertdialog");
          await dialogo.waitFor({ timeout: 20000 });
          limpeza.textoDoDialogo = ((await dialogo.textContent()) ?? "").replace(/\s+/g, " ").slice(0, 400);
          const [apagou] = await Promise.all([
            p.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/contacts/${alvo.id}` && r.request().method() === "DELETE", { timeout: 30000 }),
            dialogo.getByRole("button", { name: "Excluir", exact: true }).click(),
          ]);
          const jApagou = await apagou.json().catch(() => null);
          (limpeza.apagar ??= []).push({ status: apagou.status(), code: jApagou?.error?.code ?? null });
          await p.waitForTimeout(1500);
        }
        if (ORG) {
          const fim = noConteiner("conversa", { org: ORG, canal: CANAL, remetente: REMETENTE });
          limpeza.contatosRestantes = (fim.contatos ?? []).length;
          limpeza.conversasRestantes = (fim.conversas ?? []).length;
          limpeza.mensagensDoCanalRestantes = (fim.mensagensDoCanal ?? []).length;
          medir("limpeza: o contato p60 remetente criado pela leitura foi apagado pela tela (lixeira da lista de Contatos) e não existe mais no banco", 0, limpeza.contatosRestantes);
        }
      } catch (e) {
        limpeza.falha = String(e?.message ?? e).slice(0, 300);
        console.log("LIMPEZA PAROU:", limpeza.falha);
      }
      if (navegador) await navegador.close().catch(() => {});
    }

    // ───────────────────────── 6 e 7. Outros canais e nada para fora ─────────────────────────
    if (ORG) {
      const fim = noConteiner("canais", { org: ORG, endereco: CAIXA }).canais ?? [];
      const outros = (lista) => lista.filter((c) => !c.ehACaixaP60).map((c) => ({ id: c.id, provider: c.provider, status: c.status, arquivado: c.arquivado, pausado: c.pausado, metadata: c.metadataDigital }));
      medidas.canaisNoFim = fim;
      const a = outros(medidas.canaisNoComeco ?? []);
      const b = outros(fim);
      medir("outros canais: os canais da Empresa Beta que não são a caixa p60 estão como no começo (mesmos ids, provider, status, arquivamento, pausa e impressão digital do metadata)", a, b);
      const c = noConteiner("contagens", { org: ORG, desde: inicio });
      medidas.contagens = c;
      medir("nada para fora: nenhuma mensagem de saída nasceu na Empresa Beta durante a prova (nem resposta da IA, nem automação)", 0, c.mensagensDeSaidaNaJanela);
      console.log("  (auditoria na janela:", JSON.stringify(c.auditoriaNaJanela), ")");
      const caixaFim = noConteiner("imap", { host: HOST_DA_CAIXA, porta: IMAP_PORTA }, true);
      medidas.caixaDescartavelNoFim = caixaFim.pastas ?? caixaFim.falha;
      const todos = (caixaFim.pastas ?? []).flatMap((x) => (x.itens ?? []).map((i) => ({ pasta: x.pasta, ...i })));
      medir(
        "nada para fora: na caixa descartável (IMAP de dentro da VPS) há só os três e-mails da prova, todos de p60-remetente para a caixa p60, e nenhuma resposta",
        [3, true, 0],
        [todos.length, todos.every((i) => i.de?.[0] === REMETENTE && i.para?.[0] === CAIXA), todos.filter((i) => i.de?.[0] !== REMETENTE).length],
      );
    }
  }
} finally {
  apagarScript();
}

writeFileSync(
  join(SAIDA, "registro-email.json"),
  JSON.stringify(
    {
      inicio,
      fim: new Date().toISOString(),
      base: BASE,
      imagens,
      autorizacao: "Vinicius, nesta conversa: \"Pode subir\" (servidor de e-mail descartável no vps-maestro para provar no ar a leitura de caixa de e-mail do lote 6)",
      item: "lote 6, item 20: channel-sessions:email-round-stale-metadata-overwrite (migration 9973, fn_email_gravar_leitura)",
      caixa: { endereco: CAIXA, imap: `${HOST_DA_CAIXA}:${IMAP_PORTA}`, smtp: `${HOST_DA_CAIXA}:${SMTP_PORTA}`, servidor: "GreenMail 2.1.0 (contêiner p60-greenmail), só de dentro da VPS", canal: CANAL },
      remetente: REMETENTE,
      paradaNoPreparo,
      passos,
      observacoes,
      prints,
      respostas,
      medidas,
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
