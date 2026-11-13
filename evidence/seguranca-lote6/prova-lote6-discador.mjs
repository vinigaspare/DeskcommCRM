#!/usr/bin/env node
// Prova no ar do discador da tela Chamadas recusando o número de um contato pessoal (lote 6 de
// segurança, crm-teste). Fecha o item que a prova principal (prova-lote6.mjs) deixou sem tela por
// risco de discagem real. Com autorização do Vinicius ("Pode desligar"), o tronco SIP da Empresa
// Beta fica desligado (`voip_trunk_settings.is_active = false`) durante a prova e volta a ligado
// num finally, conferido no banco. Com o tronco desligado nenhuma ligação sai: a rota responde
// 422 trunk_disabled depois das recusas pelo número e antes de gravar ou discar qualquer coisa.
// Entra só com a conta de teste Beta do .contas-teste (lida na hora, só em memória). Cria um
// contato fictício p60 (telefone +55 11 90000-60NN) e o apaga pela tela no fim. Não manda
// mensagem e não toca na Alfa. Nada aqui imprime senha, token, chave nem URL de banco.
import { execFileSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });
const SCRIPT_CONTEINER = join(SAIDA, "prova-lote6-discador-conteiner.ts.txt");
const SO_PRECONDICOES = process.env.SO_PRECONDICOES === "1";

// A conta de teste Beta: lida do servidor na hora, guardada só em memória.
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

// Roda o script de prova dentro do contêiner do worker (código e ambiente da imagem no ar).
function noConteiner(modo, entrada) {
  const b64 = Buffer.from(JSON.stringify(entrada ?? {})).toString("base64");
  const remoto = `sudo docker exec -i -e P60_MODO=${modo} -e P60_ENTRADA=${b64} crm-teste-worker-1 sh -c 'cat > /app/.p60-discador.ts && cd /app && timeout 180 node --import tsx /app/.p60-discador.ts; rm -f /app/.p60-discador.ts'`;
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", remoto], { input: readFileSync(SCRIPT_CONTEINER), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 10 * 1024 * 1024 });
  const linha = saida.split("\n").find((l) => l.startsWith("P60JSON:"));
  return linha ? JSON.parse(linha.slice(8)) : { falha: "sem saída do contêiner" };
}
function imagemNoAr() {
  try {
    return execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo docker inspect -f '{{.Config.Image}}' crm-teste-app-1 crm-teste-worker-1"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
  } catch {
    return null;
  }
}

const passos = [];
const prints = [];
const observacoes = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: esperado ${JSON.stringify(esperado)} | medido ${JSON.stringify(medido)}`);
  return ok;
}

// Avisos (sonner): procura, por até 10 s, um aviso; devolve o texto de todos os vistos.
async function avisos(p) {
  const vistos = new Set();
  for (let i = 0; i < 40; i++) {
    const textos = await p.locator("[data-sonner-toast]").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim())).catch(() => []);
    for (const t of textos) if (t) vistos.add(t);
    if (vistos.size) break;
    await p.waitForTimeout(250);
  }
  return [...vistos];
}
async function fecharAvisos(p) {
  for (let i = 0; i < 40; i++) {
    const n = await p.locator("[data-sonner-toast]").count();
    if (!n) return;
    await p.locator("[data-sonner-toast] [data-close-button]").first().click({ timeout: 1000 }).catch(() => {});
    await p.waitForTimeout(250);
  }
}
// Marca para cobrir, na captura, todo elemento cujo texto próprio tem um número de telefone que
// não seja o fictício desta prova (+55 11 90000-6xxx). A lista de chamadas mostra números de
// verdade, inclusive o de um contato de teste com o número do Vinicius.
async function marcarTelefonesReais(p) {
  return p.evaluate(() => {
    let n = 0;
    for (const el of document.querySelectorAll("body *")) {
      const proprio = [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent ?? "").join(" ");
      const trechos = proprio.match(/\+?\d[\d\s().-]{6,}\d/g) ?? [];
      const reais = trechos.filter((t) => {
        const d = t.replace(/\D/g, "");
        return d.length >= 8 && !/(55)?11900006\d{3}$/.test(d);
      });
      if (reais.length) {
        el.setAttribute("data-p60-cobrir", "1");
        n++;
      }
    }
    return n;
  });
}

// A busca da lista tem espera (debounce): clicar antes da resposta deixa a lista re-renderizar
// por baixo do clique (medido na primeira tentativa: o diálogo de exclusão nem chegou a abrir).
async function buscar(p, texto) {
  await Promise.all([
    p.waitForResponse((r) => r.url().includes("/api/v1/contacts?") && r.url().includes("search="), { timeout: 20000 }).catch(() => null),
    p.getByPlaceholder("Buscar por nome, email ou telefone…").fill(texto),
  ]);
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1000);
}

const inicio = new Date().toISOString();
const imagens = imagemNoAr();
const SUFIXO = randomBytes(3).toString("hex");
const NOME = `p60 discador ${SUFIXO}`;
let paradaNoPreparo = null;
let falhaGeral = null;
let ORG = null;
let TRONCO = null;
let estado = null;
let contagensNoComeco = null;
let NUM_PESSOAL = null;
let NUM_CONTROLE = null;
const desligar = {};
const volta = {};
const respostas = {};
let contatoId = null;
const limpeza = {};
const errosJs = [];
const respostas5xx = [];
let navegador = null;
let pagina = null;

// ───────────────────────── 1. Preparo: só leitura ─────────────────────────
estado = noConteiner("estado", { email: BETA.email });
if (estado.falha) {
  paradaNoPreparo = `contêiner: ${estado.falha}`;
} else {
  ORG = estado.org;
  const troncos = estado.troncos ?? [];
  TRONCO = troncos[0]?.id ?? null;
  contagensNoComeco = estado.contagens;
  const ok1 = medir("preparo: a conta de teste Beta tem um vínculo vivo só, administradora da Empresa Beta", [1, "admin", "Empresa Beta"], [(estado.vinculos ?? []).length, estado.vinculos?.[0]?.role ?? null, estado.nome]);
  const ok2 = medir(
    "preparo: a Empresa Beta tem a própria linha em voip_trunk_settings (uma só), ligada (is_active = true); sem ela a rota cairia no tronco global e a prova não seria segura",
    [null, 1, true],
    [estado.erroTronco, troncos.length, troncos[0]?.is_active ?? null],
  );
  const ok3 = medir("preparo: nenhuma ligação em curso e nenhuma campanha de ligação rodando na Empresa Beta (a janela com o tronco desligado não atrapalha nada)", [0, 0], [estado.ligacoesEmCurso, estado.campanhasRodando]);
  const ok4 = medir("preparo: nenhum contato p60 discador sobrando de rodada anterior", 0, estado.contatosP60);
  // Os dois números fictícios: nenhuma ficha da empresa pode ter nenhum dos dois.
  let livres = false;
  let fichas = null;
  for (let i = 0; i < 6 && !livres; i++) {
    const a = String(randomInt(0, 100)).padStart(2, "0");
    const b = String(randomInt(0, 100)).padStart(2, "0");
    NUM_PESSOAL = `+55 11 90000-60${a}`;
    NUM_CONTROLE = `+55 11 90000-61${b}`;
    fichas = noConteiner("fichas", { org: ORG, numeros: [NUM_PESSOAL, NUM_CONTROLE] }).fichas ?? null;
    livres = Array.isArray(fichas?.[NUM_PESSOAL]) && fichas[NUM_PESSOAL].length === 0 && Array.isArray(fichas?.[NUM_CONTROLE]) && fichas[NUM_CONTROLE].length === 0;
  }
  const ok5 = medir("preparo: nenhuma ficha da Empresa Beta tem os dois números fictícios escolhidos (pela mesma função que a rota usa)", [[], []], [fichas?.[NUM_PESSOAL] ?? null, fichas?.[NUM_CONTROLE] ?? null]);
  console.log("  (tronco:", TRONCO, "| contagens no começo:", JSON.stringify(contagensNoComeco), "| números:", NUM_PESSOAL, NUM_CONTROLE, "| imagens:", JSON.stringify(imagens), ")");
  if (!(ok1 && ok2 && ok3 && ok4 && ok5)) paradaNoPreparo = "uma das conferências do preparo falhou; nada foi mudado";
}

if (paradaNoPreparo || SO_PRECONDICOES) {
  if (paradaNoPreparo) console.log("PAROU NO PREPARO:", paradaNoPreparo);
} else {
  try {
    // ───────────────────────── 2. Tronco desligado ─────────────────────────
    Object.assign(desligar, noConteiner("tronco", { id: TRONCO, de: true, para: false }));
    const lido = noConteiner("ler-tronco", { id: TRONCO });
    if (!medir("tronco: a linha da Empresa Beta passou de is_active true a false (uma linha alcançada) e o banco relido diz false", [1, false, false], [desligar.linhas ?? null, desligar.is_active ?? null, lido.is_active ?? null])) {
      throw new Error(`desligar o tronco não confirmado (${desligar.erro ?? desligar.falha ?? "sem erro"})`);
    }

    // ───────────────────────── 3. Contato fictício, pela tela, marcado como pessoal ─────────────────────────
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

    await p.goto(`${BASE}/app/contacts`, { timeout: 60000 });
    await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await p.getByRole("button", { name: "Adicionar contato" }).click();
    const dialogo = p.getByRole("dialog");
    await dialogo.locator("#name").fill(NOME);
    await dialogo.locator("#phone_number").fill(NUM_PESSOAL);
    const [criou] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/contacts" && r.request().method() === "POST", { timeout: 30000 }),
      dialogo.getByRole("button", { name: "Criar contato" }).click(),
    ]);
    const jCriou = await criou.json().catch(() => null);
    contatoId = jCriou?.data?.id ?? jCriou?.data?.contact?.id ?? null;
    respostas.criarContato = { status: criou.status(), code: jCriou?.error?.code ?? null };
    const noBanco1 = noConteiner("contato", { org: ORG, nome: NOME }).contatos ?? [];
    if (!contatoId && noBanco1.length === 1) contatoId = noBanco1[0].id;
    if (!medir("contato: criado pela tela (Adicionar contato › Criar contato), uma ficha no banco com o telefone fictício, ainda não pessoal", [true, 1, NUM_PESSOAL.replace(/\D/g, ""), false], [criou.status() < 300, noBanco1.length, String(noBanco1[0]?.telefone ?? "").replace(/\D/g, ""), noBanco1[0]?.pessoal ?? null])) {
      throw new Error("contato não criado como esperado");
    }
    await fecharAvisos(p);

    // Abre a ficha pela lista (busca pelo nome e clica no nome).
    await buscar(p, NOME);
    const linkDoNome = p.locator(`a[href="/app/contacts/${contatoId}"]`).first();
    await linkDoNome.waitFor({ timeout: 20000 });
    await Promise.all([p.waitForURL((u) => u.pathname === `/app/contacts/${contatoId}`, { timeout: 30000 }), linkDoNome.click()]);
    await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    // As ações secundárias da ficha ficam atrás de "Mais ações".
    await p.getByRole("heading", { name: NOME }).first().waitFor({ timeout: 20000 }).catch(() => {});
    const marcar = p.locator('[data-testid="marcar-pessoal"]');
    if (!(await marcar.isVisible().catch(() => false))) await p.getByRole("button", { name: "Mais ações" }).click();
    await marcar.waitFor({ state: "visible", timeout: 20000 });
    await marcar.click();
    const alerta = p.getByRole("alertdialog");
    const [marcou] = await Promise.all([
      p.waitForResponse((r) => /\/api\/v1\/contacts\/[^/]+\/personal$/.test(new URL(r.url()).pathname) && r.request().method() !== "GET", { timeout: 30000 }),
      alerta.getByRole("button", { name: "Marcar como pessoal" }).click(),
    ]);
    respostas.marcarPessoal = { status: marcou.status(), metodo: marcou.request().method() };
    await p.locator('[data-testid="desmarcar-pessoal"]').waitFor({ timeout: 20000 }).catch(() => {});
    const noBanco2 = noConteiner("contato", { org: ORG, nome: NOME }).contatos ?? [];
    if (!medir("contato: marcado como pessoal pela ficha (Marcar como pessoal › confirmar); a ficha passa a oferecer Desmarcar pessoal e o banco diz is_personal = true", [true, 1, 1, true], [marcou.status() < 300, await p.locator('[data-testid="desmarcar-pessoal"]').count(), noBanco2.length, noBanco2[0]?.pessoal ?? null])) {
      throw new Error("contato não ficou pessoal");
    }
    await fecharAvisos(p);

    // ───────────────────────── 4. Discador com o número do contato pessoal ─────────────────────────
    await p.goto(`${BASE}/app/calls`, { timeout: 60000 });
    await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await p.getByRole("button", { name: "Nova ligação" }).click();
    const discador = p.getByRole("dialog");
    const campo = discador.locator("#dialer-number");
    const discar = async (numero) => {
      await fecharAvisos(p);
      await campo.fill(numero);
      const [res] = await Promise.all([
        p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/calls" && r.request().method() === "POST", { timeout: 30000 }),
        discador.getByRole("button", { name: "Ligar com IA" }).click(),
      ]);
      const j = await res.json().catch(() => null);
      const naTela = await avisos(p);
      // O aviso entra animado pelo canto: espera ele assentar inteiro dentro da tela antes da captura
      // (na segunda tentativa a captura saiu com o aviso ainda entrando, cortado na borda).
      const aviso = p.locator("[data-sonner-toast]").first();
      for (let i = 0; i < 40; i++) {
        const caixa = await aviso.boundingBox().catch(() => null);
        if (caixa && caixa.y + caixa.height <= 900 && caixa.x + caixa.width <= 1440) break;
        await p.waitForTimeout(250);
      }
      await p.waitForTimeout(1200);
      return { status: res.status(), code: j?.error?.code ?? null, message: j?.error?.message ?? null, criouLigacao: Boolean(j?.data?.callId), naTela, dialogoAberto: await discador.isVisible().catch(() => false) };
    };
    respostas.pessoal = await discar(NUM_PESSOAL);
    console.log("  (pessoal:", JSON.stringify(respostas.pessoal), ")");
    medir(
      "discador: o número do contato pessoal é recusado com 403 forbidden \"Contato marcado como pessoal.\", e não com trunk_disabled; a tela mostra a recusa e nenhuma ligação é criada",
      [403, "forbidden", "Contato marcado como pessoal.", false, true],
      [respostas.pessoal.status, respostas.pessoal.code, respostas.pessoal.message, respostas.pessoal.criouLigacao, respostas.pessoal.naTela.some((t) => t.includes("Contato marcado como pessoal."))],
    );
    await marcarTelefonesReais(p);
    await p.screenshot({ path: join(SAIDA, "6-1-discador-recusa-contato-pessoal.png"), mask: [p.locator("[data-p60-cobrir]")] });
    prints.push("6-1-discador-recusa-contato-pessoal.png");

    // ───────────────────────── 5. Controle: número que nenhuma ficha tem ─────────────────────────
    respostas.controle = await discar(NUM_CONTROLE);
    console.log("  (controle:", JSON.stringify(respostas.controle), ")");
    medir(
      "discador (controle): um número que nenhuma ficha tem passa das recusas e para no tronco desligado com 422 trunk_disabled, sem discar; a tela mostra o aviso do tronco",
      [422, "trunk_disabled", false, true],
      [respostas.controle.status, respostas.controle.code, respostas.controle.criouLigacao, respostas.controle.naTela.some((t) => t.includes("trunk SIP desta organização está desligado"))],
    );
    await marcarTelefonesReais(p);
    await p.screenshot({ path: join(SAIDA, "6-2-controle-numero-desconhecido-para-no-tronco.png"), mask: [p.locator("[data-p60-cobrir]")] });
    prints.push("6-2-controle-numero-desconhecido-para-no-tronco.png");
    await p.keyboard.press("Escape").catch(() => {});
  } catch (e) {
    falhaGeral = String(e?.message ?? e).slice(0, 400);
    console.log("PAROU:", falhaGeral);
  } finally {
    // ───────────────────────── 6. Tronco de volta, conferido no banco ─────────────────────────
    try {
      const antes = noConteiner("ler-tronco", { id: TRONCO });
      volta.lidoAntes = antes.is_active ?? null;
      if (antes.is_active !== true) {
        const r = noConteiner("tronco", { id: TRONCO, de: false, para: true });
        volta.linhas = r.linhas ?? null;
        volta.erro = r.erro ?? r.falha ?? null;
      } else {
        volta.linhas = 0;
      }
      const depois = noConteiner("ler-tronco", { id: TRONCO });
      volta.lidoDepois = depois.is_active ?? null;
      volta.existe = depois.existe ?? null;
      volta.updated_at = depois.updated_at ?? null;
    } catch (e) {
      volta.falha = String(e?.message ?? e).slice(0, 300);
    }
    const voltou = medir("volta: a linha do tronco da Empresa Beta existe e está de novo com is_active = true, relida do banco", [true, true], [volta.existe ?? null, volta.lidoDepois ?? null]);
    if (!voltou) console.log(`\n!!!!! O TRONCO NÃO VOLTOU A LIGADO. voip_trunk_settings.organization_id = ${TRONCO}. Lido: ${JSON.stringify(volta)} !!!!!\n`);

    // Apaga pela tela o contato p60 desta rodada (o pessoal só aparece com o filtro Pessoais).
    const restantes = ORG ? noConteiner("contato", { org: ORG, nome: NOME }).contatos ?? [] : [];
    if (restantes.length) {
      try {
        if (!pagina) {
          navegador = navegador ?? (await chromium.launch());
          const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
          pagina = await ctx.newPage();
          await pagina.goto(`${BASE}/login`);
          await pagina.locator("#email").fill(BETA.email);
          await pagina.locator("#password").fill(BETA.senha);
          await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
          await pagina.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
        }
        const p = pagina;
        for (const alvo of restantes) {
          await p.goto(`${BASE}/app/contacts`, { timeout: 60000 });
          await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
          if (alvo.pessoal) {
            const filtro = p.locator('[data-testid="filtro-pessoais"]');
            await filtro.waitFor({ timeout: 20000 });
            if ((await filtro.getAttribute("aria-pressed")) !== "true") {
              await Promise.all([p.waitForResponse((r) => r.url().includes("/api/v1/contacts?") && r.url().includes("pessoais=true"), { timeout: 20000 }).catch(() => null), filtro.click()]);
              await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
            }
          }
          await buscar(p, NOME);
          const lixeira = p.getByRole("button", { name: `Excluir contato ${NOME}`, exact: true });
          await lixeira.first().waitFor({ timeout: 20000 });
          await lixeira.first().click();
          const [apagou] = await Promise.all([
            p.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/contacts/${alvo.id}` && r.request().method() === "DELETE", { timeout: 30000 }),
            p.getByRole("alertdialog").getByRole("button", { name: "Excluir", exact: true }).click(),
          ]);
          (limpeza.apagar ??= []).push({ status: apagou.status() });
          await p.waitForTimeout(1500);
        }
      } catch (e) {
        limpeza.falha = String(e?.message ?? e).slice(0, 300);
      }
    }
    if (navegador) await navegador.close().catch(() => {});
    if (contatoId || restantes.length) {
      const fim = noConteiner("contato", { org: ORG, nome: NOME }).contatos ?? [];
      limpeza.restam = fim.length;
      if (!medir("limpeza: o contato p60 desta rodada foi apagado pela tela (lixeira da lista, com o filtro Pessoais) e não existe mais no banco", 0, fim.length)) {
        console.log(`\n!!!!! O CONTATO p60 NÃO SUMIU: ${JSON.stringify(fim)} !!!!!\n`);
      }
    }
  }

  // ───────────────────────── 7. Contagens de novo ─────────────────────────
  const c = noConteiner("contagens", { org: ORG, desde: inicio });
  limpeza.contagensNoFim = c.total;
  limpeza.naJanela = c.naJanela;
  limpeza.auditoriaNaJanela = c.auditoriaNaJanela;
  const igual = medir(
    "efeitos: voice_calls, org_voice_calls e mensagens de saída da Empresa Beta iguais ao começo, e nenhuma ligação nem mensagem de saída nascida na janela da prova",
    [contagensNoComeco?.voice_calls, contagensNoComeco?.org_voice_calls, contagensNoComeco?.mensagensDeSaida, 0, 0],
    [c.total?.voice_calls, c.total?.org_voice_calls, c.total?.mensagensDeSaida, c.naJanela?.voice_calls, c.naJanela?.mensagensDeSaida],
  );
  if (!igual) console.log("\n!!!!! AS CONTAGENS MUDARAM:", JSON.stringify({ comeco: contagensNoComeco, fim: c }), "!!!!!\n");
  medir("efeitos: nenhuma auditoria call.created na janela", 0, c.auditoriaNaJanela?.["call.created"] ?? 0);
  console.log("  (auditoria na janela:", JSON.stringify(c.auditoriaNaJanela), ")");
}

writeFileSync(
  join(SAIDA, "registro-discador.json"),
  JSON.stringify(
    {
      inicio,
      fim: new Date().toISOString(),
      base: BASE,
      imagens,
      autorizacao: "Vinicius, nesta conversa: \"Pode desligar\" (desligar temporariamente o tronco SIP da Empresa Beta para provar sem risco que o discador recusa o número de um contato pessoal, religando logo depois)",
      tronco: TRONCO ? { tabela: "voip_trunk_settings", organization_id: TRONCO, updatedAtNoComeco: estado?.troncos?.[0]?.updated_at ?? null } : null,
      contato: { nome: NOME, id: contatoId, telefone: NUM_PESSOAL },
      numeroDeControle: NUM_CONTROLE,
      paradaNoPreparo,
      passos,
      observacoes,
      prints,
      respostas,
      errosJs,
      respostas5xx,
      falhaGeral,
      desligar: { linhas: desligar.linhas ?? null, is_active: desligar.is_active ?? null, erro: desligar.erro ?? null },
      volta,
      contagensNoComeco,
      limpeza,
    },
    null,
    2,
  ),
);
console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}`);
