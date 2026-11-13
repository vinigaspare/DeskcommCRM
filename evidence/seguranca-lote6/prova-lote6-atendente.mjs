#!/usr/bin/env node
// Prova no ar do lado do atendente no filtro Pessoais (lote 6 de segurança, crm-teste).
// Fecha a lacuna da prova principal (prova-lote6.mjs): lá a única conta de teste da Empresa
// Beta era administradora. Aqui, com autorização do Vinicius ("Rebaixar a conta Beta"), o papel
// dessa conta vira `agent` por alguns minutos e volta a `admin` num finally, conferido no banco.
// Entra só com a conta de teste Beta do .contas-teste (lida na hora, só em memória). Não cria
// nada, não manda mensagem, não liga, não toca na Alfa. Só o `role` de um vínculo muda.
// Nada aqui imprime senha, token, chave nem URL de banco.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const BASE = "https://crm-teste.maestroestrategia.com";
const SAIDA = process.env.SAIDA;
if (!SAIDA) throw new Error("SAIDA não definida");
mkdirSync(SAIDA, { recursive: true });
const SCRIPT_CONTEINER = join(SAIDA, "prova-lote6-atendente-conteiner.ts.txt");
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
  const remoto = `sudo docker exec -i -e P60_MODO=${modo} -e P60_ENTRADA=${b64} crm-teste-worker-1 sh -c 'cat > /app/.p60-atendente.ts && cd /app && timeout 180 node --import tsx /app/.p60-atendente.ts; rm -f /app/.p60-atendente.ts'`;
  const saida = execFileSync("ssh", ["-o", "BatchMode=yes", "vps-maestro", remoto], { input: readFileSync(SCRIPT_CONTEINER), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], maxBuffer: 10 * 1024 * 1024 });
  const linha = saida.split("\n").find((l) => l.startsWith("P60JSON:"));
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

const passos = [];
const prints = [];
const observacoes = [];
function medir(nome, esperado, medido, comparar) {
  const ok = comparar ? comparar(medido) : JSON.stringify(esperado) === JSON.stringify(medido);
  passos.push({ nome, esperado, medido, ok });
  console.log(`${ok ? "ok   " : "FALHA"} ${nome}: esperado ${JSON.stringify(esperado)} | medido ${JSON.stringify(medido)}`);
  return ok;
}

const inicio = new Date().toISOString();
const imagens = imagemNoAr();
let falhaGeral = null;
let paradaNoPreparo = null;
let vinculo = null;
let ORG = null;
let rebaixada = false;
let estadoSemDono = null;
let efeitos = null;
const troca = {};
const volta = {};
const errosJs = [];
const respostas5xx = [];
let navegador = null;

// ───────────────────────── 1. Preparo: só leitura ─────────────────────────
const estado = noConteiner("vinculo", { email: BETA.email });
if (estado.falha) {
  paradaNoPreparo = `contêiner: ${estado.falha}`;
} else {
  const vivos = (estado.vinculos ?? []).filter((v) => v.aceito && !v.revogado);
  const org = (estado.orgs ?? []).find((o) => o.org === vivos[0]?.org) ?? null;
  vinculo = vivos[0] ?? null;
  ORG = vinculo?.org ?? null;
  const ok1 = medir(
    "preparo: a conta de teste Beta tem um vínculo só, aceito e vivo, na Empresa Beta, com papel admin, fora de agência e não provisório",
    [1, 1, "Empresa Beta", "admin", false, false],
    [(estado.vinculos ?? []).length, vivos.length, org?.nome ?? null, vinculo?.role ?? null, vinculo?.viaAgencia ?? null, vinculo?.provisorio ?? null],
  );
  const ok2 = medir("preparo: a Empresa Beta tem pelo menos outro administrador ativo além da conta de teste", true, org?.outrosAdminsAtivos ?? 0, (m) => m >= 1);
  // A troca de papel dispara gatilhos de user_organizations. trg_agencia_saida_encerra_vinculos
  // encerra vínculos via agência da mesma pessoa (precisa não haver nenhum).
  // trg_routing_member_revoked só desfaz atribuições quando o papel novo não atende (agent
  // atende, então não desfaz nada), mas sempre acorda o roteamento das conversas sem dono da
  // empresa: um pedido no event_log por conversa. Isso só é inofensivo se o roteamento da
  // empresa for manual (o worker conclui `skipped_manual` sem atribuir), o que se confere aqui.
  const rot = org?.roteamento ?? {};
  const ok3 = medir(
    "preparo: a conta não tem vínculo via agência vivo nem conversa atribuída a ela na Empresa Beta",
    [0, 0],
    [estado.viaAgenciaVivos ?? null, org?.conversasDaConta ?? null],
  );
  const semDono = org?.conversasSemDonoAbertas ?? null;
  estadoSemDono = semDono;
  const ok4 = medir(
    "preparo: o roteamento que a troca acorda é manual na Empresa Beta (modo da empresa no padrão manual, nenhuma regra por número com outro modo ou destino padrão, e o último pedido de cada conversa sem dono terminou skipped_manual)",
    [true, null, true, true],
    [
      ["padrão (manual)", "manual"].includes(rot.modoDaEmpresa),
      rot.erroAoLerRegras ?? null,
      (rot.regrasPorNumero ?? []).every((r) => (r.modo === null || r.modo === "manual") && !r.destinoPadrao),
      (rot.ultimosDesfechos ?? []).length === semDono && (rot.ultimosDesfechos ?? []).every((d) => d === "done:skipped_manual"),
    ],
  );
  if (!(ok1 && ok2 && ok3 && ok4)) paradaNoPreparo = "uma das conferências do preparo falhou; nada foi mudado";
  console.log("  (outros administradores ativos:", org?.outrosAdminsAtivos, "| conversas sem dono abertas:", semDono, "| roteamento:", JSON.stringify(rot), "| imagens:", JSON.stringify(imagens), ")");
}

if (paradaNoPreparo || SO_PRECONDICOES) {
  if (paradaNoPreparo) console.log("PAROU NO PREPARO:", paradaNoPreparo);
} else {
  // ───────────────────────── 2 a 5. Com o papel trocado, tudo dentro de try/finally ─────────────────────────
  try {
    const r = noConteiner("papel", { vinculo: vinculo.id, org: ORG, de: "admin", para: "agent" });
    Object.assign(troca, r);
    rebaixada = r.linhas === 1;
    const lido = noConteiner("ler-papel", { vinculo: vinculo.id });
    if (!medir("troca: o vínculo da conta Beta passou de admin a agent (uma linha alcançada) e o banco relido diz agent", [1, "agent", "agent"], [r.linhas ?? null, r.role ?? null, lido.role ?? null])) {
      throw new Error(`troca de papel não confirmada (${r.erro ?? r.falha ?? "sem erro"})`);
    }

    // 3. Sessão nova, depois da troca.
    navegador = await chromium.launch();
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const p = await ctx.newPage();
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

    // Abre Clientes › Contatos pelo menu lateral; se o link não estiver visível, pela rota.
    const link = p.locator('nav a[href="/app/contacts"]').first();
    let caminho = "menu lateral";
    if (await link.isVisible().catch(() => false)) {
      await Promise.all([p.waitForURL((u) => u.pathname === "/app/contacts", { timeout: 30000 }), link.click()]);
    } else {
      caminho = "rota direta (o link do menu não estava visível)";
      await p.goto(`${BASE}/app/contacts`, { timeout: 60000 });
    }
    await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    // Espera a lista assentar: a mesma barra de filtros onde o botão estaria (o filtro de origem).
    await p.getByRole("heading", { name: "Contatos" }).first().waitFor({ timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(2500);
    const naTela = {
      caminho,
      rota: new URL(p.url()).pathname,
      titulo: await p.getByRole("heading", { name: "Contatos" }).count(),
      botaoPessoais: await p.getByRole("button", { name: "Pessoais" }).count(),
      testIdPessoais: await p.locator('[data-testid="filtro-pessoais"]').count(),
      textoPessoais: await p.getByText("Pessoais", { exact: true }).count(),
      // Exportar tem o mesmo piso (gerente) e lê o mesmo papel da empresa ativa: é o sinal,
      // na própria tela, de que ela foi montada com o papel de atendente.
      botaoExportar: await p.getByRole("button", { name: "Exportar" }).count(),
    };
    console.log("  (tela:", JSON.stringify(naTela), ")");
    medir("tela: a página foi montada com o papel de atendente (o botão Exportar, de mesmo piso, também não existe)", 0, naTela.botaoExportar);
    medir(
      "tela: como atendente, Clientes › Contatos abre (rota /app/contacts, título Contatos) e o botão Pessoais não existe (0 por papel e nome, 0 por data-testid, 0 por texto exato)",
      ["/app/contacts", true, 0, 0, 0],
      [naTela.rota, naTela.titulo >= 1, naTela.botaoPessoais, naTela.testIdPessoais, naTela.textoPessoais],
    );
    // A coluna Telefone mostra um número real de pessoa (contato de teste da Beta): sai coberta.
    await p.screenshot({ path: join(SAIDA, "5-1-contatos-sem-filtro-pessoais-para-atendente.png"), mask: [p.locator("table tbody td:nth-child(4)")] });
    prints.push("5-1-contatos-sem-filtro-pessoais-para-atendente.png");

    // 4. Na mesma sessão, de dentro da página, com o cookie da sessão.
    const api = await p.evaluate(async () => {
      const chamar = async (q) => {
        const r = await fetch(`/api/v1/contacts${q}`, { credentials: "same-origin", headers: { accept: "application/json" } });
        const j = await r.json().catch(() => null);
        return { status: r.status, code: j?.error?.code ?? null, message: j?.error?.message ?? null, temData: Array.isArray(j?.data) || Array.isArray(j?.data?.contacts) };
      };
      return { pessoais: await chamar("?pessoais=true"), semFiltro: await chamar("") };
    });
    medir("API: GET /api/v1/contacts?pessoais=true com o cookie da sessão de atendente responde 403 forbidden_role", [403, "forbidden_role"], [api.pessoais.status, api.pessoais.code]);
    console.log("  (mensagem da recusa:", JSON.stringify(api.pessoais.message), ")");
    medir("API (controle): GET /api/v1/contacts sem o filtro, na mesma sessão, responde 200 com a lista", [200, true], [api.semFiltro.status, api.semFiltro.temData]);
    observacoes.push(`mensagem da recusa: ${api.pessoais.message}`);
    await ctx.close();
  } catch (e) {
    falhaGeral = String(e?.message ?? e).slice(0, 400);
    console.log("PAROU:", falhaGeral);
  } finally {
    if (navegador) await navegador.close().catch(() => {});
    // 5. Papel de volta e conferido no banco, sempre que a troca chegou a acontecer (ou não se sabe).
    try {
      const antes = noConteiner("ler-papel", { vinculo: vinculo.id });
      volta.lidoAntes = antes.role ?? null;
      if (antes.role !== "admin") {
        const r = noConteiner("papel", { vinculo: vinculo.id, org: ORG, de: "agent", para: "admin" });
        volta.linhas = r.linhas ?? null;
        volta.erro = r.erro ?? r.falha ?? null;
      } else {
        volta.linhas = 0;
      }
      const depois = noConteiner("ler-papel", { vinculo: vinculo.id });
      volta.lidoDepois = depois.role ?? null;
      volta.revogado = depois.revogado ?? null;
    } catch (e) {
      volta.falha = String(e?.message ?? e).slice(0, 300);
    }
    const voltou = volta.lidoDepois === "admin" && volta.revogado === false;
    medir("volta: o vínculo da conta Beta está de novo com papel admin, relido do banco, e não revogado", ["admin", false], [volta.lidoDepois ?? null, volta.revogado ?? null]);
    if (!voltou) {
      console.log(`\n!!!!! O PAPEL NÃO VOLTOU A admin. Vínculo user_organizations.id = ${vinculo.id} (organização ${ORG}). Lido: ${JSON.stringify(volta)} !!!!!\n`);
    }
    // Os pedidos de roteamento acordados pelas duas trocas são consumidos pelo worker (cron de
    // 1 min). Espera até 4 min para todos estarem concluídos antes de medir.
    let rastros = noConteiner("rastros", { org: ORG, desde: inicio });
    for (let i = 0; i < 16 && (rastros.desfechosDoRoteamento ?? []).some((d) => !d.startsWith("done:")); i++) {
      await new Promise((r) => setTimeout(r, 15000));
      rastros = noConteiner("rastros", { org: ORG, desde: inicio });
    }
    medir(
      "efeitos: na janela da prova, todo pedido de roteamento acordado pela troca terminou skipped_manual, as conversas sem dono continuam sem dono, e a Empresa Beta não ganhou troca de dono de conversa, mensagem de saída nem ligação",
      [true, estadoSemDono, 0, 0, 0],
      [(rastros.desfechosDoRoteamento ?? []).every((d) => d === "done:skipped_manual"), rastros.conversasSemDonoAbertas ?? null, rastros.trocasDeDono ?? null, rastros.mensagensDeSaida ?? null, rastros.ligacoes ?? null],
    );
    console.log("  (desfechos do roteamento na janela:", JSON.stringify(rastros.desfechosDoRoteamento), ")");
    efeitos = rastros;
  }
}

writeFileSync(
  join(SAIDA, "registro-atendente.json"),
  JSON.stringify(
    {
      inicio,
      fim: new Date().toISOString(),
      base: BASE,
      imagens,
      autorizacao: "Vinicius, nesta conversa: \"Rebaixar a conta Beta\" (rebaixar temporariamente a conta de teste Beta a atendente e devolver o papel de administradora logo depois)",
      vinculo: vinculo ? { id: vinculo.id, org: ORG } : null,
      paradaNoPreparo,
      passos,
      observacoes,
      prints,
      errosJs,
      respostas5xx,
      falhaGeral,
      troca: { linhas: troca.linhas ?? null, role: troca.role ?? null, erro: troca.erro ?? null },
      volta,
      efeitos,
    },
    null,
    2,
  ),
);
console.log(`\npassos ${passos.length}, falhas ${passos.filter((x) => !x.ok).length}, erros de JS ${errosJs.length}, respostas 5xx ${respostas5xx.length}`);
