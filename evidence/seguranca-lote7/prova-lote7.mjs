#!/usr/bin/env node
// Prova no ar do lote 7 de segurança no crm-teste (imagens 40e614c, migration 9974):
// a lista de contatos vazia por causa de filtro e a revisão do que o agente aprende com conversas.
// Entra só com a conta de teste Beta do arquivo .contas-teste (lida na hora, só em memória). Tudo o
// que a prova cria leva o prefixo p70, só na Empresa Beta, e sai no fim. Nenhuma mensagem, nenhuma
// ligação, nada na organização nem no número da Alfa. Nenhum provedor de IA ou de embedding é
// chamado: os dois trechos nascem por INSERT com um vetor inventado (ver o contêiner).
// Nada aqui imprime senha, token, chave nem URL de banco.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });
const SCRIPT_CONTEINER = join(SAIDA, "prova-lote7-conteiner.ts.txt");
const IMAGEM = "40e614c";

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
  const remoto = `sudo docker exec -i -e P70_MODO=${modo} -e P70_ENTRADA=${b64} crm-teste-worker-1 sh -c 'cat > /app/.p70-prova.ts && cd /app && timeout 180 node --import tsx /app/.p70-prova.ts; rm -f /app/.p70-prova.ts'`;
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", remoto], { input: readFileSync(SCRIPT_CONTEINER), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 10 * 1024 * 1024 });
  const linha = saida.split("\n").find((l) => l.startsWith("P70JSON:"));
  return linha ? JSON.parse(linha.slice(8)) : { falha: "sem saída do contêiner" };
}
// A imagem que está no ar, lida do contêiner (só a etiqueta, nada de ambiente).
function imagemNoAr() {
  try {
    return execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", "sudo docker inspect -f '{{.Config.Image}}' crm-teste-app-1 crm-teste-worker-1"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
  } catch {
    return null;
  }
}

const SUFIXO = randomBytes(3).toString("hex");
const passos = [];
const naoProvado = [];
const prints = [];
const observacoes = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: esperado ${JSON.stringify(esperado)} | medido ${JSON.stringify(medido)}`);
}

const navegador = await chromium.launch();
const errosJs = [];
const respostas5xx = [];
async function logado(chave) {
  const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${chave} ${new URL(p.url()).pathname}: ${String(e.message).slice(0, 120)}`));
  p.on("response", (r) => {
    if (r.url().startsWith(BASE) && r.status() >= 500 && !r.url().includes("/revalidate")) respostas5xx.push(`${r.status()} ${r.url().replace(BASE, "").split("?")[0]}`);
  });
  await p.goto(`${BASE}/login`);
  await p.locator("#email").fill(BETA.email);
  await p.locator("#password").fill(BETA.senha);
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, p };
}
// Toda captura cobre e-mail (a conta de teste aparece no menu) e, na lista de contatos, todo
// campo com número: há um contato de teste com o número real do Vinicius.
const COBRIR_EMAIL = (p) => [p.getByText(/@/)];
const COBRIR_NUMEROS = (p) => [p.locator("table tbody td").filter({ hasText: /\d{4}|@/ })];
const print = async (p, nome, mascara = []) => {
  await p.screenshot({ path: join(SAIDA, `${nome}.png`), mask: [...COBRIR_EMAIL(p), ...mascara] });
  prints.push(`${nome}.png`);
};
const abrir = async (p, rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
};
// Caixa medida no navegador: visível quer dizer com área e dentro da janela.
const caixa = async (loc) =>
  loc.first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { largura: Math.round(r.width), altura: Math.round(r.height), topo: Math.round(r.top), naJanela: r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight && cs.visibility !== "hidden" && cs.display !== "none" };
  }).catch(() => null);
const avisoCom = async (p, esperado) => {
  const vistos = new Set();
  for (let i = 0; i < 40; i++) {
    const textos = await p.locator("[data-sonner-toast]").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim())).catch(() => []);
    for (const t of textos) vistos.add(t);
    const achado = textos.find((t) => t.includes(esperado));
    if (achado) return achado;
    await p.waitForTimeout(250);
  }
  return vistos.size ? `nenhum com o esperado; vistos: ${JSON.stringify([...vistos])}` : null;
};

const inicio = new Date().toISOString();
let falhaGeral = null;
let estado = null;
let ORG = null;
let USUARIO = null;
let retratoNoComeco = null;
let contagensNoComeco = null;
let semeado = null;
const limpeza = {};
const TEXTOS = [
  `p70 Cliente: Vocês trocam a camiseta se o tamanho não servir? (prova ${SUFIXO} A)\nAtendente: Trocamos sim, em até 30 dias, com a etiqueta.`,
  `p70 Cliente: Meu sobrenome é Vasconcellos, anota aí para a entrega. (prova ${SUFIXO} B)\nAtendente: Anotado.`,
];
try {
  const imagens = imagemNoAr();
  medir("preparo: o app e o worker do crm-teste rodam a imagem 40e614c", true, (imagens ?? []).length === 2 && imagens.every((i) => i.endsWith(`:${IMAGEM}`)));
  estado = noConteiner("estado", { email: BETA.email });
  if (estado.falha) throw new Error(`estado: ${estado.falha}`);
  USUARIO = estado.usuario;
  const org = estado.orgs?.[0];
  ORG = org?.org;
  medir("preparo: a conta de teste Beta é administradora de uma empresa só, a Empresa Beta, sem canal com o número da Alfa", [1, "admin", "Empresa Beta", false], [estado.vinculos.length, estado.vinculos[0]?.role, org?.nome, (org?.canais ?? []).some((c) => c.alfa)]);
  retratoNoComeco = estado.retrato;
  contagensNoComeco = noConteiner("contagens", { org: ORG });
  console.log("  (retrato no começo:", JSON.stringify(retratoNoComeco), "| fontes de conversas:", JSON.stringify(estado.fontesDeConversas), ")");
  medir("banco: a 9974 está aplicada (ai_chunks.review_status com padrão approved e conversations.rag_trechos_descartados com padrão vazio)", ["'approved'::text", "'{}'::text[]"], (estado.colunasDaRevisao ?? []).map((c) => c.column_default));
  medir("banco: fn_buscar_trechos_das_fontes e retrieve_top_k_chunks filtram review_status = 'approved'; fn_acervo_decidir_trecho só executa pela chave de serviço", [
    { proname: "fn_acervo_decidir_trecho", anon: false, authenticated: false, service_role: true },
    { proname: "fn_buscar_trechos_das_fontes", filtra_aprovado: true, anon: false },
    { proname: "retrieve_top_k_chunks", filtra_aprovado: true, anon: false },
  ], (estado.funcoes ?? []).map((f) => (f.proname === "fn_acervo_decidir_trecho" ? { proname: f.proname, anon: f.anon, authenticated: f.authenticated, service_role: f.service_role } : { proname: f.proname, filtra_aprovado: f.filtra_aprovado, anon: f.anon })));
  medir("preparo: a Empresa Beta não tem trecho nenhum no acervo nem fonte de conversas, e nenhum contato p70", [0, 0, 0], [retratoNoComeco.chunks.total, retratoNoComeco.fontes.conversas, retratoNoComeco.contatos.p70]);

  // ───────────────────────── 1. Contatos: lista vazia com filtro ─────────────────────────
  {
    const { ctx, p } = await logado("contatos");
    await abrir(p, "/app/contacts");
    const linhas = p.locator("table tbody tr");
    await linhas.first().waitFor({ timeout: 20000 }).catch(() => {});
    const linhasAntes = await linhas.count();
    const busca = p.getByPlaceholder("Buscar por nome, email ou telefone…");
    const termo = `p70-nao-existe-${SUFIXO}`;
    const [res] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/contacts" && (new URL(r.url()).searchParams.get("search") ?? new URL(r.url()).searchParams.get("q") ?? "").includes("p70-nao-existe"), { timeout: 20000 }).catch(() => null),
      busca.fill(termo),
    ]);
    const titulo = p.getByRole("heading", { name: "Nenhum contato bate com os filtros" });
    await titulo.waitFor({ timeout: 15000 }).catch(() => {});
    const vazioDaEmpresa = await p.getByRole("heading", { name: "Nenhum contato ainda" }).count();
    const cartao = p.locator("div.py-16", { has: titulo });
    const botaoNoVazio = cartao.getByRole("button", { name: "Limpar filtros" });
    medir("contatos: com a busca que não bate com nada, a rota responde 200 e a tabela some", [200, 0], [res?.status() ?? null, await linhas.count()]);
    console.log("  (linhas antes da busca:", linhasAntes, ")");
    const caixaTitulo = await caixa(titulo);
    const caixaBotao = await caixa(botaoNoVazio);
    medir("contatos: a tela diz Nenhum contato bate com os filtros, visível na janela (medido por getBoundingClientRect), e não diz Nenhum contato ainda", [true, 0], [caixaTitulo?.naJanela ?? null, vazioDaEmpresa]);
    medir("contatos: o vazio traz o botão Limpar filtros, visível na janela, além do da barra de filtros", [1, true, 2], [await botaoNoVazio.count(), caixaBotao?.naJanela ?? null, await p.getByRole("button", { name: "Limpar filtros" }).count()]);
    console.log("  (caixas: título", JSON.stringify(caixaTitulo), "| botão", JSON.stringify(caixaBotao), ")");
    await print(p, "1-1-contatos-nenhum-bate-com-os-filtros", COBRIR_NUMEROS(p));
    const [res2] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/contacts" && !(new URL(r.url()).searchParams.get("search") ?? "").includes("p70"), { timeout: 20000 }).catch(() => null),
      botaoNoVazio.click(),
    ]);
    await linhas.first().waitFor({ timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(800);
    // A lista sem filtro já está no cache da tela (foi a primeira lida): voltar a ela pode não
    // pedir nada à rota. O que se mede é a tela; a resposta, quando houve, entra no console.
    console.log("  (Limpar filtros pediu a lista à rota:", res2 ? `sim, ${res2.status()}` : "não, veio do cache da tela", ")");
    medir("contatos: Limpar filtros (o do vazio) esvazia a busca e a lista volta com as mesmas linhas do começo, sem o vazio e sem botão Limpar filtros", ["", linhasAntes, 0, 0], [await busca.inputValue(), await linhas.count(), await titulo.count(), await p.getByRole("button", { name: "Limpar filtros" }).count()]);
    await print(p, "1-2-contatos-lista-de-volta-depois-de-limpar", COBRIR_NUMEROS(p));
    await ctx.close();
  }

  // ───────────────────────── 2. Revisão do acervo ─────────────────────────
  semeado = noConteiner("semear", { org: ORG, sufixo: SUFIXO, textos: TEXTOS });
  if (semeado.falha || !semeado.criados) throw new Error(`semear: ${semeado.falha}`);
  const C = semeado.criados;
  const [A, B] = C.trechos;
  console.log("  (nasceu por INSERT:", JSON.stringify({ fonteCriada: C.fonteCriada, versaoCriada: C.versaoCriada, dimensao: C.dimensao, canal: C.canalUsado, trechos: C.trechos.map((t) => ({ id: t.id, review_status: t.review_status, position: t.position })) }), ")");
  medir("acervo (semear): dois trechos p70 nasceram pendentes na versão ativa da fonte de conversas, ligados à conversa p70, com o vetor de 1536 posições", [2, ["pending", "pending"], 1536], [C.trechos.length, C.trechos.map((t) => t.review_status), C.dimensao]);
  const ids = [A.id, B.id];
  const buscar = () => noConteiner("busca", { org: ORG, fonte: C.fonte, trechos: ids });
  const b0 = buscar();
  medir("busca da IA (pendentes): fn_buscar_trechos_das_fontes com o mesmo vetor não devolve nenhum dos dois, embora a similaridade crua deles seja 1", [[], [1, 1]], [b0.p70Devolvidos, (b0.similaridadeSemFiltro ?? []).map((x) => x.s)]);

  const { ctx, p } = await logado("revisao");
  // A porta: o hub de IA lista Revisar conversas.
  await abrir(p, "/app/ai");
  const porta = p.locator('a[href="/app/ai/knowledge/revisao"]');
  await porta.first().waitFor({ timeout: 15000 }).catch(() => {});
  const textoDaPorta = ((await porta.first().innerText().catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
  await porta.first().scrollIntoViewIfNeeded().catch(() => {});
  medir("porta: o menu de IA (Ver tudo em IA, /app/ai) tem a entrada Revisar conversas apontando para /app/ai/knowledge/revisao, visível", [1, true, true], [await porta.count(), textoDaPorta.includes("Revisar conversas"), (await caixa(porta))?.naJanela ?? null]);
  const verTudo = await p.locator('a[href="/app/ai"]').count();
  medir("porta: o menu lateral leva ao menu de IA (link Ver tudo em IA)", true, verTudo > 0);
  await print(p, "2-1-porta-revisar-conversas-no-menu-de-ia");
  // O aviso no acervo leva à fila.
  await abrir(p, "/app/ai/knowledge/sources");
  const aviso = p.getByTestId("acervo-revisao-pendente");
  await aviso.waitFor({ timeout: 15000 }).catch(() => {});
  medir("porta: o acervo avisa que 2 trechos de conversa esperam revisão", true, ((await aviso.innerText().catch(() => "")) ?? "").includes("2 trechos de conversa esperam revisão"));
  await aviso.scrollIntoViewIfNeeded().catch(() => {});
  await print(p, "2-2-aviso-de-revisao-no-acervo");
  await Promise.all([p.waitForURL(/\/app\/ai\/knowledge\/revisao$/, { timeout: 20000 }).catch(() => {}), aviso.getByRole("link", { name: "Revisar agora" }).click()]);
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1000);
  medir("porta: Revisar agora leva a /app/ai/knowledge/revisao", "/app/ai/knowledge/revisao", new URL(p.url()).pathname);

  const texto = (id) => p.getByTestId(`revisao-texto-${id}`);
  medir("fila: a tela mostra 2 trechos esperando revisão, com o texto de cada um igual ao gravado", ["2 trechos esperando revisão.", TEXTOS[0], TEXTOS[1]], [((await p.getByTestId("revisao-total").innerText().catch(() => "")) ?? "").trim(), await texto(A.id).innerText().catch(() => null), await texto(B.id).innerText().catch(() => null)]);
  const corpo = ((await p.locator("main").innerText().catch(() => "")) ?? "");
  medir("fila (captura): a tela da fila não tem número de telefone nem e-mail", [false, false], [/\d{4}[-\s]?\d{4}/.test(corpo), /@/.test(corpo)]);
  await print(p, "2-3-fila-com-dois-trechos-p70");

  // Aprovar A.
  const [ra] = await Promise.all([
    p.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/ai/knowledge/revisao/${A.id}` && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
    p.getByTestId(`revisao-aprovar-${A.id}`).click(),
  ]);
  const avisoA = await avisoCom(p, "Trecho aprovado");
  await p.getByTestId(`revisao-trecho-${A.id}`).waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  medir("aprovar: pela tela, a rota responde 200, a tela avisa e o trecho sai da fila, que passa a 1", [200, true, 0, "1 trecho esperando revisão."], [ra?.status() ?? null, (avisoA ?? "").includes("O agente passa a usá-lo"), await p.getByTestId(`revisao-trecho-${A.id}`).count(), ((await p.getByTestId("revisao-total").innerText().catch(() => "")) ?? "").trim()]);
  await print(p, "2-4-trecho-aprovado-fila-com-um");
  // A auditoria é gravada sem bloquear a resposta: relê até ela aparecer (no máximo 5 vezes).
  const trechosComAuditoria = (n) => {
    let t = null;
    for (let i = 0; i < 5; i++) {
      t = noConteiner("trechos", { org: ORG, trechos: ids, conversa: C.conversa, desde: inicio, usuario: USUARIO });
      if ((t.auditoria ?? []).length >= n) break;
    }
    if (t?.falha) console.log("  (contêiner, trechos:", t.falha, ")");
    return t;
  };
  const tA = trechosComAuditoria(1);
  medir("aprovar (banco): o trecho A está approved e o B segue pending", [["approved", "pending"]], [(tA.trechos ?? []).map((t) => t.review_status)]);
  const b1 = buscar();
  medir("busca da IA (depois de aprovar): fn_buscar_trechos_das_fontes passa a devolver o A, e o B segue de fora", [[A.id]], [b1.p70Devolvidos]);
  medir("aprovar (auditoria): uma linha rag.trecho_aprovado do trecho A, feita pela conta Beta, com a decisão e a conversa", [{ action: "rag.trecho_aprovado", resource_type: "ai_chunk", resource_id: A.id, pela_conta_beta: true, decisao: "aprovar", cita_a_conversa: true }], (tA.auditoria ?? []).filter((x) => x.action === "rag.trecho_aprovado"));

  // Descartar B.
  const [rb] = await Promise.all([
    p.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/ai/knowledge/revisao/${B.id}` && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
    p.getByTestId(`revisao-descartar-${B.id}`).click(),
  ]);
  const avisoB = await avisoCom(p, "Trecho descartado");
  await p.getByTestId("revisao-vazia").waitFor({ timeout: 10000 }).catch(() => {});
  medir("descartar: pela tela, a rota responde 200, a tela avisa e a fila fica vazia (Nada para revisar agora)", [200, true, 0, true], [rb?.status() ?? null, (avisoB ?? "").includes("Ele não volta para o acervo"), await p.getByTestId(`revisao-trecho-${B.id}`).count(), ((await p.getByTestId("revisao-vazia").innerText().catch(() => "")) ?? "").includes("Nada para revisar agora")]);
  await print(p, "2-5-trecho-descartado-fila-vazia");
  const tB = trechosComAuditoria(2);
  medir("descartar (banco): o trecho B sumiu de ai_chunks, só o A sobra, e o content_hash do B entrou em conversations.rag_trechos_descartados da conversa p70", [[A.id], [B.content_hash]], [(tB.trechos ?? []).map((t) => t.id), tB.descartadosNaConversa]);
  medir("descartar (auditoria): uma linha rag.trecho_descartado do trecho B, feita pela conta Beta, com a decisão e a conversa", [{ action: "rag.trecho_descartado", resource_type: "ai_chunk", resource_id: B.id, pela_conta_beta: true, decisao: "descartar", cita_a_conversa: true }], (tB.auditoria ?? []).filter((x) => x.action === "rag.trecho_descartado"));
  const b2 = buscar();
  medir("busca da IA (depois de descartar): devolve só o A", [[A.id]], [b2.p70Devolvidos]);
  // Recarregada, a fila segue vazia e o aviso do acervo sumiu.
  await abrir(p, "/app/ai/knowledge/sources");
  medir("acervo (recarregado): sem pendente, o aviso de revisão não aparece", 0, await p.getByTestId("acervo-revisao-pendente").count());
  await ctx.close();
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  // ───────────────────────── 3. Limpeza ─────────────────────────
  if (semeado?.criados) {
    const C = semeado.criados;
    limpeza.apagar = noConteiner("limpar", { org: ORG, trechos: C.trechos.map((t) => t.id), conversa: C.conversa, contato: C.contato, fonteCriada: C.fonteCriada, fonte: C.fonte, versao: C.versao });
  }
  const retratoNoFim = ORG ? (limpeza.apagar?.retrato ?? noConteiner("retrato", { org: ORG }).retrato) : null;
  if (retratoNoComeco && retratoNoFim) {
    passos.push({ nome: "limpeza: na Empresa Beta, o acervo (trechos, fontes, versões, hashes descartados) e os contatos e conversas voltaram às contagens do começo", esperado: retratoNoComeco, medido: retratoNoFim, ok: JSON.stringify(retratoNoComeco) === JSON.stringify(retratoNoFim) });
    console.log(`${passos.at(-1).ok ? "ok   " : "FALHA"} ${passos.at(-1).nome}: começo ${JSON.stringify(retratoNoComeco)} | fim ${JSON.stringify(retratoNoFim)}`);
  }
  const contagensNoFim = ORG ? noConteiner("contagens", { org: ORG }) : null;
  const naJanela = ORG ? noConteiner("contagens", { org: ORG, desde: inicio }) : null;
  const menos = (a, b) => Object.fromEntries(Object.keys(a ?? {}).filter((k) => typeof a[k] === "number").map((k) => [k, typeof b?.[k] === "number" ? a[k] - b[k] : null]));
  const dif = { bancoInteiro: menos(contagensNoFim, contagensNoComeco), empresaBeta: menos(contagensNoFim?.naEmpresa, contagensNoComeco?.naEmpresa) };
  if (contagensNoComeco?.naEmpresa) {
    passos.push({ nome: "envio: na Empresa Beta, mensagens de saída, ligações, job_queue e agendadas ficaram iguais do começo ao fim, e nada disso nasceu na janela da prova", esperado: [0, 0, 0, 0, 0], medido: [...Object.values(dif.empresaBeta), Object.values(naJanela?.naEmpresa ?? {}).reduce((x, y) => x + (Number(y) || 0), 0)], ok: Object.values(dif.empresaBeta).every((v) => v === 0) && Object.values(naJanela?.naEmpresa ?? {}).every((v) => v === 0) });
    console.log(`${passos.at(-1).ok ? "ok   " : "FALHA"} ${passos.at(-1).nome}: medido ${JSON.stringify(passos.at(-1).medido)}`);
  }
  observacoes.push("auditoria: as duas linhas rag.trecho_aprovado e rag.trecho_descartado ficam em api_audit_log, que é só de acréscimo para os papéis do PostgREST (migration 0258); a limpeza não as apaga, e elas citam só ids p70");
  naoProvado.push("o lote de conversas de verdade (anonimizar, embedar e gravar pendente) não rodou no ar: indexar conversa gastaria cota paga de embedding. Os dois trechos nasceram por INSERT no formato do lote; a ingestão tem prova na bancada do PR #65 (kb-conversas-revisao-antes-de-entrar e lote7-acervo)");
  naoProvado.push("que a ingestão seguinte pula o hash descartado não foi medido no ar, pelo mesmo motivo; no ar está medido só que o hash entrou em conversations.rag_trechos_descartados");
  writeFileSync(
    join(SAIDA, "registro.json"),
    JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, imagem: IMAGEM, passos, naoProvado, observacoes, prints, errosJs, respostas5xx, falhaGeral, nasceuPorInsert: semeado?.criados ?? null, limpeza, retratoNoComeco, retratoNoFim, contagensNoComeco, contagensNoFim, diferenca: dif, criadasNaJanela: naJanela }, null, 2),
  );
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}`);
  console.log("limpeza:", JSON.stringify(limpeza.apagar?.apagados ?? null));
  console.log("na janela:", JSON.stringify(naJanela));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
}
