#!/usr/bin/env node
// Prova no ar do lote 6 de segurança no crm-teste (imagens 436979c, migrations 9971, 9972 e 9973):
// configurações por mescla, teto de tokens por pessoa, filtro Pessoais, convite pela Equipe e as
// conferências de banco que rodam dentro do contêiner do worker.
// Entra só com a conta de teste Beta do arquivo .contas-teste (lida na hora, só em memória). Tudo o
// que a prova cria leva o prefixo p60 e sai no fim. Nenhuma mensagem, nenhuma ligação, nenhum
// e-mail (a instalação não tem provedor de e-mail), nada na organização nem no número da Alfa.
// Nada aqui imprime senha, token, link de convite, chave nem URL de banco.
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
const SCRIPT_CONTEINER = join(SAIDA, "prova-lote6-conteiner.ts.txt");
const IMAGEM = "436979c";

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
  const remoto = `sudo docker exec -i -e P60_MODO=${modo} -e P60_ENTRADA=${b64} crm-teste-worker-1 sh -c 'cat > /app/.p60-prova.ts && cd /app && timeout 180 node --import tsx /app/.p60-prova.ts; rm -f /app/.p60-prova.ts'`;
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", remoto], { input: readFileSync(SCRIPT_CONTEINER), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 10 * 1024 * 1024 });
  const linha = saida.split("\n").find((l) => l.startsWith("P60JSON:"));
  return linha ? JSON.parse(linha.slice(8)) : { falha: "sem saída do contêiner" };
}
// Compara uma variável de ambiente do contêiner com um valor, sem imprimir o valor.
function variavelIgual(conteiner, nome, valor) {
  const r = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", `sudo docker exec ${conteiner} sh -c 'if [ "$${nome}" = "${valor}" ]; then echo igual; elif [ -z "$${nome}" ]; then echo vazia; else echo diferente; fi'`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return r.trim();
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
  await p.locator("#email").fill(BETA.email);
  await p.locator("#password").fill(BETA.senha);
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  return { ctx, p };
}
const print = async (p, nome, mascara = []) => {
  await p.screenshot({ path: join(SAIDA, `${nome}.png`), mask: mascara.map((s) => p.locator(s)) });
  prints.push(`${nome}.png`);
};
// Captura só de um trecho da tela (a lista de membros mostra contas que não são de teste).
const printTrecho = async (p, seletor, nome) => {
  await p.locator(seletor).first().screenshot({ path: join(SAIDA, `${nome}.png`) });
  prints.push(`${nome}.png`);
};
const abrir = async (p, rota) => {
  await p.goto(`${BASE}${rota}`, { timeout: 60000 });
  await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
};
// Avisos (sonner): procura, por até 10 s, um aviso cujo texto contenha o esperado. Lê pelo
// textContent porque o aviso entra animado e o Playwright nem sempre o considera visível.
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
// Fecha os avisos pelo botão de fechar e espera a pilha esvaziar, para o próximo passo não ler aviso velho.
const fecharAvisos = async (p) => {
  for (let i = 0; i < 40; i++) {
    const n = await p.locator("[data-sonner-toast]").count();
    if (!n) return;
    await p.locator("[data-sonner-toast] [data-close-button]").first().click({ timeout: 1000 }).catch(() => {});
    await p.waitForTimeout(250);
  }
};

const inicio = new Date().toISOString();
const SO = (process.env.SO ?? "0,1,2,3,4,5,6").split(",").map((s) => s.trim());
const rodar = (k) => SO.includes(k);
let falhaGeral = null;
let estado = null;
let ORG = null;
let USUARIO = null;
let settingsNoComeco = null;
const criados = { tokens: [], convites: [], contatos: [] };
const limpeza = {};
let contagensNoComeco = null;
try {
  estado = noConteiner("estado", { email: BETA.email });
  contagensNoComeco = noConteiner("contagens", { org: estado.orgs?.[0]?.org });
  if (estado.falha) throw new Error(`estado: ${estado.falha}`);
  USUARIO = estado.usuario;
  const org = estado.orgs?.[0];
  ORG = org?.org;
  medir("preparo: a conta de teste Beta é administradora de uma empresa só, a Empresa Beta, sem canal com o número da Alfa", [1, "admin", "Empresa Beta", false], [estado.vinculos.length, estado.vinculos[0]?.role, org?.nome, (org?.canais ?? []).some((c) => c.alfa)]);
  settingsNoComeco = { security: org.security, notificacoes: org.notificacoes, chavesDeTopo: org.chavesDeTopo };
  console.log("  (papéis na Empresa Beta:", JSON.stringify(org.papeis), "| tronco:", org.tronco, "| ramais:", org.ramais, ")");

  // ───────────────────────── 0. Conferências pelo contêiner ─────────────────────────
  if (rodar("0")) {
    const cat = noConteiner("catalogo", {});
    if (cat.falha) console.log("  (contêiner, catálogo:", cat.falha, ")");
    for (const [nome, linhas] of Object.entries(cat.funcoes ?? {})) {
      medir(`banco: ${nome} existe e não tem EXECUTE para anon nem para authenticated`, [1, false, false], [linhas.length, linhas[0]?.anon ?? null, linhas[0]?.authenticated ?? null]);
    }
    for (const [t, x] of Object.entries(cat.tabelas ?? {})) {
      medir(`banco: ${t} com RLS ligada e sem privilégio nenhum para anon e authenticated (tabela só do servidor, sem policy)`, [true, [], [], 0], [x.rls, x.privilegios.anon, x.privilegios.authenticated, x.policies]);
    }
    medir("banco: o gatilho trg_teto_de_tokens_ativos está em api_tokens, ligado, antes do insert, chamando fn_teto_de_tokens_ativos com o teto pessoal de 5", [1, "O", true, true, true], [cat.gatilhoDoTeto?.length ?? 0, cat.gatilhoDoTeto?.[0]?.ligado ?? null, cat.gatilhoDoTeto?.[0]?.no_insert ?? null, cat.gatilhoDoTeto?.[0]?.antes ?? null, cat.corpoDoTeto?.teto_pessoal_5 ?? null]);
    const j = cat.janelas ?? {};
    medir("banco: fn_activity_report aceita 92 dias e recusa 93 com 22023 janela_grande_demais", [true, false, "22023", true], [j.atividades92?.ok, j.atividades93?.ok, j.atividades93?.code, /janela_grande_demais/.test(j.atividades93?.mensagem ?? "")]);
    medir("banco: fn_atrito_metrics aceita 366 dias e recusa 367 com 22023 janela_grande_demais", [true, false, "22023", true], [j.atrito366?.ok, j.atrito367?.ok, j.atrito367?.code, /janela_grande_demais/.test(j.atrito367?.mensagem ?? "")]);
    medir("telemetria: SENTRY_DSN é igual a off no app e no worker (comparado dentro do contêiner, sem imprimir o valor)", ["igual", "igual"], [variavelIgual("crm-teste-app-1", "SENTRY_DSN", "off"), variavelIgual("crm-teste-worker-1", "SENTRY_DSN", "off")]);
  }

  // ───────────────────────── 1. Duas telas de Configurações salvando juntas ─────────────────────────
  if (rodar("1")) {
    const a = await logado("seguranca");
    const b = await logado("avisos");
    await abrir(a.p, "/app/settings/security");
    await abrir(b.p, "/app/settings/notifications");
    const papel = a.p.locator("#mfa-papel-minimo");
    const dias = a.p.locator("#mfa-carencia-dias");
    const salvar = a.p.getByRole("button", { name: "Salvar", exact: true });
    const radio = (v) => b.p.locator(`[data-testid="tela-bloqueada-${v}"]`);
    const naTela = async () => ({
      papel: await papel.inputValue().catch(() => null),
      dias: await dias.inputValue().catch(() => null),
      aviso: (await Promise.all(["oculto", "nome", "nome_e_previa"].map(async (v) => ((await radio(v).isChecked().catch(() => false)) ? v : null)))).find(Boolean) ?? null,
    });
    const original = await naTela();
    medir("configurações (preparo): as duas telas abertas em duas sessões; na tela, segundo fator não exigido e aviso fora do app com o nome (o padrão); no banco, sem security nem notificacoes", [{ papel: "none", aviso: "nome" }, null, null, 1], [{ papel: original.papel, aviso: original.aviso }, settingsNoComeco.security, settingsNoComeco.notificacoes, await salvar.count()]);
    const rodadas = [
      { papel: "admin", dias: 30, aviso: "oculto" },
      { papel: "admin", dias: 29, aviso: "nome_e_previa" },
      { papel: "admin", dias: 28, aviso: "oculto" },
    ];
    for (const [i, r] of rodadas.entries()) {
      // As duas telas estão com a cópia que leram; cada uma muda só o seu painel.
      await papel.selectOption(r.papel);
      await dias.fill(String(r.dias));
      await fecharAvisos(a.p);
      await fecharAvisos(b.p);
      const acoes = (p) => p.waitForResponse((res) => res.request().method() === "POST" && res.request().headers()["next-action"] !== undefined, { timeout: 30000 }).catch(() => null);
      // Segurança recarrega a página depois de salvar (window.location.reload): o aviso some na
      // hora, e o que a tela diz é o valor relido do banco depois da recarga.
      const recarga = a.p.waitForEvent("load", { timeout: 30000 }).then(() => true).catch(() => false);
      const [ra, rb] = await Promise.all([acoes(a.p), acoes(b.p), salvar.click(), radio(r.aviso).check()]);
      const [recarregou, avisoB] = await Promise.all([recarga, avisoCom(b.p, "Salvo")]);
      await a.p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
      await papel.waitFor({ timeout: 20000 }).catch(() => {});
      const telaA = { papel: await papel.inputValue().catch(() => null), dias: await dias.inputValue().catch(() => null) };
      const s = noConteiner("settings", { org: ORG, desde: inicio });
      medir(`configurações (rodada ${i + 1}): Salvar em Segurança e a escolha em Notificações disparadas ao mesmo tempo; Segurança recarrega mostrando o valor novo, Notificações diz Salvo, e no banco as duas mudanças estão de pé`, [200, 200, true, { papel: r.papel, dias: String(r.dias) }, "Salvo", { mfa_required: true, mfa_required_min_role: r.papel, mfa_grace_days: r.dias }, r.aviso], [ra?.status() ?? null, rb?.status() ?? null, recarregou, telaA, avisoB, s.security ? { mfa_required: s.security.mfa_required, mfa_required_min_role: s.security.mfa_required_min_role, mfa_grace_days: s.security.mfa_grace_days } : null, s.notificacoes?.conteudo_na_tela_bloqueada ?? null]);
      medir(`configurações (rodada ${i + 1}): as outras chaves do documento seguem as mesmas do começo, mais security e notificacoes`, [...new Set([...settingsNoComeco.chavesDeTopo, "notificacoes", "security"])].sort(), s.chavesDeTopo);
    }
    // Recarregadas, as duas telas mostram o que a outra sessão gravou por último.
    await abrir(a.p, "/app/settings/security");
    await abrir(b.p, "/app/settings/notifications");
    const ultimo = rodadas[rodadas.length - 1];
    const depois = await naTela();
    medir("configurações: recarregadas, Segurança mostra Administradores com 28 dias de carência e Notificações mostra Esconder tudo", { papel: ultimo.papel, dias: String(ultimo.dias), aviso: ultimo.aviso }, depois);
    await a.p.locator("#mfa-papel-minimo").scrollIntoViewIfNeeded();
    await print(a.p, "1-1-seguranca-salva-junto-com-notificacoes");
    await b.p.locator('[data-testid="tela-bloqueada"]').scrollIntoViewIfNeeded();
    await print(b.p, "1-2-notificacoes-salva-junto-com-seguranca");
    const aud = noConteiner("settings", { org: ORG, desde: inicio }).auditoria ?? [];
    medir("configurações: a auditoria tem as três mudanças de cada tela (security.mfa_exigida e notificacoes.tela_bloqueada_alterada)", [3, 3], [aud.filter((x) => x === "security.mfa_exigida").length, aud.filter((x) => x === "notificacoes.tela_bloqueada_alterada").length]);

    // Volta pela tela: nada exigido e aviso com o nome.
    await fecharAvisos(a.p);
    await papel.selectOption("none");
    const recargaVolta = a.p.waitForEvent("load", { timeout: 30000 }).then(() => true).catch(() => false);
    await Promise.all([a.p.waitForResponse((res) => res.request().headers()["next-action"] !== undefined, { timeout: 30000 }).catch(() => null), salvar.click()]);
    await recargaVolta;
    await a.p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    await papel.waitFor({ timeout: 20000 }).catch(() => {});
    const avisoVolta = await papel.inputValue().catch(() => null);
    await fecharAvisos(b.p);
    await Promise.all([b.p.waitForResponse((res) => res.request().headers()["next-action"] !== undefined, { timeout: 30000 }).catch(() => null), radio("nome").check()]);
    await avisoCom(b.p, "Salvo");
    await b.p.waitForTimeout(1000);
    const volta = noConteiner("settings", { org: ORG, desde: inicio });
    medir("configurações (volta pela tela): segundo fator não exigido e aviso com o nome", ["none", false, "none", "nome"], [avisoVolta, volta.security?.mfa_required ?? null, volta.security?.mfa_required_min_role ?? null, volta.notificacoes?.conteudo_na_tela_bloqueada ?? null]);
    // A tela grava o padrão por extenso; o documento do começo não tinha as duas chaves. Tira-as,
    // só se estiverem com o padrão, para o documento ficar igual ao do começo.
    const remover = [settingsNoComeco.security === null ? "security" : null, settingsNoComeco.notificacoes === null ? "notificacoes" : null].filter(Boolean);
    limpeza.settings = noConteiner("restaurar-settings", { org: ORG, remover });
    const fim = noConteiner("settings", { org: ORG, desde: inicio });
    medir("configurações (volta): o documento ficou com as mesmas chaves e os mesmos valores do começo", [settingsNoComeco.security, settingsNoComeco.notificacoes, settingsNoComeco.chavesDeTopo], [fim.security, fim.notificacoes, fim.chavesDeTopo]);
    await a.ctx.close();
    await b.ctx.close();
    observacoes.push("configurações: o salvamento antigo só perdia uma das mudanças quando as duas leituras e gravações se cruzavam no servidor; três rodadas simultâneas com as duas de pé mostram o comportamento no ar, e a prova de que o documento inteiro não é mais regravado está na bancada (cerca settings-da-organizacao-so-por-mescla e invariantes da 9971)");
  }

  // ───────────────────────── 2. Teto de 5 tokens de uso por pessoa ─────────────────────────
  if (rodar("2")) {
    const t0 = noConteiner("tokens", { org: ORG, usuario: USUARIO, sufixo: SUFIXO });
    const r0 = noConteiner("rastros", { org: ORG, desde: inicio });
    medir("tokens (preparo): a conta Beta não tem token de uso vivo e a empresa está longe do teto de 50", [0, true], [t0.vivos?.length ?? null, (r0.tokensVivosNaEmpresa ?? 99) < 40]);
    const { ctx, p } = await logado("tokens");
    await abrir(p, "/app/settings/assistente-externo");
    const cartao = p.locator('[data-cartao-mcp="uso"]');
    const criar = async (nome) => {
      await fecharAvisos(p);
      await cartao.locator("#nome-uso").fill(nome);
      const [res] = await Promise.all([
        p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/mcp-tokens" && r.request().method() === "POST", { timeout: 30000 }),
        cartao.getByRole("button", { name: "Criar token" }).click(),
      ]);
      const status = res.status();
      let erro = null;
      if (status >= 400) {
        const j = await res.json().catch(() => null);
        erro = { code: j?.error?.code ?? null, message: j?.error?.message ?? null };
      } else {
        // O segredo aparece uma vez na tela: some antes de qualquer captura.
        await cartao.locator("[data-segredo-novo]").waitFor({ timeout: 15000 }).catch(() => {});
        await cartao.getByRole("button", { name: "Já copiei" }).click().catch(() => {});
        criados.tokens.push(nome);
      }
      await p.waitForTimeout(800);
      return { status, erro };
    };
    const feitos = [];
    for (let i = 1; i <= 5; i++) feitos.push((await criar(`p60 token ${i} ${SUFIXO}`)).status);
    medir("tokens: pela tela, os cinco primeiros tokens de uso são criados", [201, 201, 201, 201, 201], feitos, (m) => m.every((s) => s === 200 || s === 201));
    const linhas = cartao.locator("[data-tokens=\"uso\"] li");
    medir("tokens: a lista do cartão mostra os 5 tokens p60", 5, await linhas.filter({ hasText: "p60 token" }).count());
    const sexto = await criar(`p60 token 6 ${SUFIXO}`);
    const aviso = await avisoCom(p, "limite por pessoa");
    const MSG = "Você já tem 5 tokens de uso ativos nesta empresa, que é o limite por pessoa. Revogue um que não esteja mais em uso (Configurações → Assistente externo → Revogar) e tente criar outro.";
    medir("tokens: o sexto é recusado com 409 api_token_teto_atingido e a tela mostra a mensagem do limite por pessoa", [409, "api_token_teto_atingido", true], [sexto.status, sexto.erro?.code ?? null, (aviso ?? "").includes(MSG)]);
    console.log("  (aviso na tela:", JSON.stringify(aviso), ")");
    await print(p, "2-1-sexto-token-recusado", ["[data-segredo-novo]"]);
    const t1 = noConteiner("tokens", { org: ORG, usuario: USUARIO, sufixo: SUFIXO });
    medir("tokens: no banco, 5 tokens de uso vivos da conta, todos p60, e nenhum p60 token 6", [5, true, false], [t1.vivos?.length ?? null, (t1.vivos ?? []).every((n) => n.startsWith("p60")), (t1.p60 ?? []).some((x) => x.nome.startsWith("p60 token 6"))]);
    // Controle: revogado um, o sexto passa (o teto conta só os vivos).
    await fecharAvisos(p);
    await linhas.filter({ hasText: `p60 token 1 ${SUFIXO}` }).getByRole("button", { name: "Revogar" }).click();
    await p.waitForTimeout(1500);
    const outra = await criar(`p60 token 6 ${SUFIXO}`);
    medir("tokens (controle): revogado um pela tela, o sexto passa", true, outra.status === 200 || outra.status === 201);
    // Limpeza pela tela: revoga todos os p60.
    for (let i = 0; i < 8; i++) {
      const alvo = linhas.filter({ hasText: "p60 token" }).first();
      if (!(await alvo.count())) break;
      await alvo.getByRole("button", { name: "Revogar" }).click();
      await p.waitForTimeout(1500);
    }
    await fecharAvisos(p);
    await print(p, "2-2-tokens-p60-revogados", ["[data-segredo-novo]"]);
    const t2 = noConteiner("tokens", { org: ORG, usuario: USUARIO, sufixo: SUFIXO });
    limpeza.tokens = t2.p60;
    medir("tokens (limpeza pela tela): nenhum token de uso vivo na conta e os 6 tokens p60 revogados", [0, 6, 6], [t2.vivos?.length ?? null, (t2.p60 ?? []).length, (t2.p60 ?? []).filter((x) => x.revogado).length]);
    await ctx.close();
  }

  // ───────────────────────── 3. Filtro Pessoais ─────────────────────────
  if (rodar("3")) {
    const { ctx, p } = await logado("contatos");
    await abrir(p, "/app/contacts");
    const botao = p.getByRole("button", { name: "Pessoais" });
    await botao.first().waitFor({ timeout: 15000 }).catch(() => {});
    medir("contato pessoal: para a administradora, a lista de contatos mostra o filtro Pessoais", 1, await botao.count());
    const [res] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/contacts" && new URL(r.url()).searchParams.get("pessoais") === "true", { timeout: 20000 }).catch(() => null),
      botao.click(),
    ]);
    await p.waitForTimeout(1200);
    medir("contato pessoal: ligado, o filtro fica marcado e a rota responde 200 para a administradora", ["true", 200], [await botao.getAttribute("aria-pressed"), res?.status() ?? null]);
    await print(p, "3-filtro-pessoais-para-administradora");
    await ctx.close();
    naoProvado.push(`contato pessoal: o lado do agente (o filtro Pessoais não aparece para quem é agente) não foi medido pela tela: a única conta de teste da Empresa Beta é administradora (papéis na empresa: ${JSON.stringify(estado.orgs[0].papeis)}), e a outra empresa de teste é a da Alfa. Coberto na bancada do PR #59`);
  }

  // ───────────────────────── 4. Convite pela Equipe ─────────────────────────
  if (rodar("4")) {
    const email = `p60-${SUFIXO}@example.test`;
    const { ctx, p } = await logado("equipe");
    await abrir(p, "/app/team/invite");
    await p.locator("#emails").fill(email);
    const papelEscolhido = await p.locator("#role").innerText().catch(() => null);
    const [res] = await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/team/invite" && r.request().method() === "POST", { timeout: 30000 }).catch(() => null),
      p.getByRole("button", { name: "Enviar convites" }).click(),
    ]);
    await p.getByText(email).first().waitFor({ timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(800);
    const texto = ((await p.locator("body").innerText()) ?? "").replace(/\s+/g, " ");
    medir("convite: pela tela, o convite para o e-mail fictício sai como enviado, com o aviso de que a instalação não tem provedor de e-mail", [true, true, true], [Boolean(res && res.status() < 300), texto.includes("Enviados (1)"), texto.includes("Resend não configurado")]);
    console.log("  (papel no formulário:", JSON.stringify(papelEscolhido), ")");
    criados.convites.push(email);
    await p.getByText("Enviados (1)").first().scrollIntoViewIfNeeded().catch(() => {});
    await print(p, "4-1-convite-enviado", ["code"]);
    await abrir(p, "/app/team");
    const linha = p.getByRole("row").filter({ hasText: email });
    await linha.first().waitFor({ timeout: 15000 }).catch(() => {});
    medir("convite: na aba Membros a linha do convite aparece como Pendente", [1, true], [await linha.count(), ((await linha.first().innerText().catch(() => "")) ?? "").includes("Pendente")]);
    const SECAO_CONVITES = 'section:has(h2:text-is("Convites"))';
    medir("convite: a lista de Convites fica dentro da aba Membros", "true", await p.getByRole("tab", { name: "Membros" }).getAttribute("aria-selected"));
    await printTrecho(p, SECAO_CONVITES, "4-2-convite-pendente-na-aba-membros");
    const r1 = noConteiner("rastros", { org: ORG, desde: inicio });
    medir("convite: no banco a linha de team_invites existe, aberta, para o mesmo e-mail", [1, false, false], [(r1.convites ?? []).filter((c) => c.email === email).length, r1.convites?.[0]?.revogado ?? null, r1.convites?.[0]?.aceito ?? null]);
    // Revoga pela tela.
    await linha.first().getByRole("button", { name: "Ações" }).click();
    await p.getByRole("menuitem", { name: "Revogar" }).click();
    await fecharAvisos(p);
    await p.getByRole("dialog").getByRole("button", { name: "Revogar" }).click();
    const avisoRevoga = await avisoCom(p, "Convite revogado.");
    await p.waitForTimeout(1500);
    medir("convite (limpeza pela tela): revogado, a tela avisa e a linha passa a Revogado", ["Convite revogado.", true], [avisoRevoga, ((await linha.first().innerText().catch(() => "")) ?? "").includes("Revogado")]);
    await printTrecho(p, SECAO_CONVITES, "4-3-convite-revogado");
    const r2 = noConteiner("rastros", { org: ORG, desde: inicio });
    limpeza.convites = r2.convites;
    medir("convite (limpeza): no banco o convite p60 está revogado e não foi aceito", [true, false], [r2.convites?.find((c) => c.email === email)?.revogado ?? null, r2.convites?.find((c) => c.email === email)?.aceito ?? null]);
    await ctx.close();
  }

  // ───────────────────────── 5. Discador ─────────────────────────
  if (rodar("5")) {
    const org = estado.orgs[0];
    medir("discador (preparo): a Empresa Beta tem tronco SIP ou ramal de voz configurado", true, (Number(org.tronco) || 0) + (Number(org.ramais) || 0) > 0, (m) => typeof m === "boolean");
    if ((Number(org.tronco) || 0) + (Number(org.ramais) || 0) > 0) {
      naoProvado.push(`discador: sem prova pela tela, por risco de discagem real. A Empresa Beta tem ramal de voz da API4COM configurado (voice_user_lines: ${org.ramais}; voip_trunk_settings: ${org.tronco}). Nenhum contato p60 foi criado e nada foi digitado no discador. Coberto na bancada do PR #59`);
    } else {
      naoProvado.push("discador: a empresa não tem tronco nem ramal, mas este roteiro não traz o passo da tela");
    }
  }

  const fim = noConteiner("rastros", { org: ORG, desde: inicio });
  medir("envio: nenhuma ligação nova na Empresa Beta durante a prova", 0, fim.ligacoesNaJanela);
} catch (e) {
  falhaGeral = String(e?.message ?? e).slice(0, 400);
  console.log("PAROU:", falhaGeral);
} finally {
  await navegador.close();
  const contagensNoFim = noConteiner("contagens", { org: ORG });
  const naJanela = noConteiner("contagens", { org: ORG, desde: inicio });
  const menos = (a, b) => Object.fromEntries(Object.keys(a ?? {}).filter((k) => typeof a[k] === "number").map((k) => [k, typeof b?.[k] === "number" ? a[k] - b[k] : null]));
  const dif = { bancoInteiro: menos(contagensNoFim, contagensNoComeco), empresaBeta: menos(contagensNoFim?.naEmpresa, contagensNoComeco?.naEmpresa) };
  if (contagensNoComeco?.naEmpresa) {
    passos.push({ nome: "envio: na Empresa Beta, mensagens de saída, ligações, job_queue, cron_jobs e agendadas ficaram iguais do começo ao fim, e nada disso nasceu na janela da prova", esperado: [0, 0, 0, 0, 0, 0], medido: [...Object.values(dif.empresaBeta), Object.values(naJanela?.naEmpresa ?? {}).reduce((x, y) => x + (Number(y) || 0), 0)], ok: Object.values(dif.empresaBeta).every((v) => v === 0) && Object.values(naJanela?.naEmpresa ?? {}).every((v) => v === 0) });
    console.log(`${passos.at(-1).ok ? "ok   " : "FALHA"} ${passos.at(-1).nome}: medido ${JSON.stringify(passos.at(-1).medido)}`);
  }
  // Se a prova parou no meio das configurações, devolve o documento ao começo.
  if (ORG && settingsNoComeco) {
    const agora = noConteiner("settings", { org: ORG, desde: inicio });
    if (JSON.stringify([agora.security, agora.notificacoes]) !== JSON.stringify([settingsNoComeco.security, settingsNoComeco.notificacoes])) {
      limpeza.settingsForcado = noConteiner("restaurar-settings", { org: ORG, forcar: true, remover: [settingsNoComeco.security === null ? "security" : null, settingsNoComeco.notificacoes === null ? "notificacoes" : null].filter(Boolean) });
    }
  }
  const tokensFim = ORG ? noConteiner("tokens", { org: ORG, usuario: USUARIO, sufixo: SUFIXO }) : null;
  const settingsFim = ORG ? noConteiner("settings", { org: ORG, desde: inicio }) : null;
  const restam = {
    tokensP60Vivos: (tokensFim?.p60 ?? []).filter((x) => !x.revogado).length,
    settingsDiferente: settingsFim ? JSON.stringify([settingsFim.security, settingsFim.notificacoes, settingsFim.chavesDeTopo]) !== JSON.stringify([settingsNoComeco?.security, settingsNoComeco?.notificacoes, settingsNoComeco?.chavesDeTopo]) : null,
  };
  writeFileSync(
    join(SAIDA, "registro.json"),
    JSON.stringify({ inicio, fim: new Date().toISOString(), base: BASE, imagem: IMAGEM, passos, naoProvado, observacoes, prints, errosJs, respostas5xx, falhaGeral, criados, limpeza, restam, contagensNoComeco, contagensNoFim, diferenca: dif, criadasNaJanela: naJanela }, null, 2),
  );
  console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}`);
  console.log("restam:", JSON.stringify(restam));
  console.log("banco inteiro, começo:", JSON.stringify(contagensNoComeco), "| fim:", JSON.stringify(contagensNoFim), "| diferença:", JSON.stringify(dif), "| criadas na janela:", JSON.stringify(naJanela));
  if (errosJs.length) console.log("erros de JS:", JSON.stringify([...new Set(errosJs)].slice(0, 8)));
  if (respostas5xx.length) console.log("5xx:", JSON.stringify([...new Set(respostas5xx)].slice(0, 8)));
  console.log("não provado:", JSON.stringify(naoProvado));
}
