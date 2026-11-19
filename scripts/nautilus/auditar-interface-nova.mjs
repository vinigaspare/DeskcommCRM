#!/usr/bin/env node
/**
 * NAUTILUS: auditoria da interface nova (repaginação, Etapa 15).
 *
 * Percorre as telas da operação com uma conta de TESTE, no computador (claro e
 * escuro) e no celular (390 px), e reprova quando acha:
 *   - estouro lateral (algo além da largura da tela, fora de área que rola);
 *   - problema grave ou crítico de acessibilidade (axe, WCAG 2 A e AA);
 *   - tela que pula ao carregar (CLS acima de 0,1);
 *   - erro de JavaScript na página.
 * Guarda um print de cada tela e, com `--comparar <pasta>`, compara com os prints
 * de antes, pixel a pixel, no próprio navegador (sem biblioteca a mais).
 *
 * Uso (no diretório do projeto, com o `.env.local` da instalação de teste):
 *   node scripts/nautilus/auditar-interface-nova.mjs
 *   node scripts/nautilus/auditar-interface-nova.mjs --base https://crm-teste.exemplo.com --modos cel
 *   node scripts/nautilus/auditar-interface-nova.mjs --saida /tmp/depois --comparar /tmp/antes
 *   node scripts/nautilus/auditar-interface-nova.mjs --so ajustes   (só as 33 de Configurações)
 *
 * Entra pelo link mágico da chave de serviço, por isso só aceita conta
 * `@exemplo.test`: nunca a conta de uma pessoa de verdade.
 */
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const require = createRequire(join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const { createClient } = require("@supabase/supabase-js");

function argumento(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > -1 ? process.argv[i + 1] : padrao;
}

const BASE = argumento("base", "http://localhost:3000");
const CONTA = argumento("conta", "alfa@exemplo.test");
// Base E: o tema está fixo no claro (lib/tema-fixo.ts), então o modo escuro saiu
// do padrão. `--modos desk-claro,desk-escuro,cel` volta a pedir os três.
const MODOS = argumento("modos", "desk-claro,cel").split(",");
const SAIDA = resolve(argumento("saida", "auditoria-interface-nova"));
const COMPARAR = argumento("comparar", null);
/** `operacao`, `ajustes` ou `todas` (padrão): as telas do dia a dia, as 33 de Configurações, ou as duas. */
const SO = argumento("so", "todas");
const TETO_DE_CLS = 0.1;
const TETO_DE_DIFERENCA = 0.01;

if (!CONTA.endsWith("@exemplo.test")) {
  console.error(
    "Só conta de teste (@exemplo.test). Esta ferramenta entra pelo link mágico da chave de serviço.",
  );
  process.exit(2);
}

const env = Object.fromEntries(
  (existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [
      l.slice(0, l.indexOf("=")),
      l.slice(l.indexOf("=") + 1).replace(/^["']|["']$/g, ""),
    ]),
);
const URL_DO_BANCO = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const CHAVE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_DO_BANCO || !CHAVE) {
  console.error(
    "Faltam NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ambiente ou .env.local).",
  );
  process.exit(2);
}
const banco = createClient(URL_DO_BANCO, CHAVE, { auth: { persistSession: false } });
const EXECUTAVEL = process.env.CHROMIUM_PATH;

const MODO = {
  "desk-claro": { viewport: { width: 1440, height: 900 }, celular: false, tema: "light" },
  "desk-escuro": { viewport: { width: 1440, height: 900 }, celular: false, tema: "dark" },
  cel: { viewport: { width: 390, height: 844 }, celular: true, tema: "light" },
};

async function telasDaEmpresa() {
  const { data: usuarios } = await banco.auth.admin.listUsers({ perPage: 1000 });
  const usuario = usuarios.users.find((u) => u.email === CONTA);
  if (!usuario) throw new Error(`Conta ${CONTA} não existe neste banco.`);
  const { data: vinculo } = await banco
    .from("user_organizations")
    .select("organization_id")
    .eq("user_id", usuario.id)
    .limit(1)
    .maybeSingle();
  const org = vinculo?.organization_id;
  const [{ data: funil }, { data: contato }] = await Promise.all([
    banco
      .from("crm_pipelines")
      .select("id")
      .eq("organization_id", org)
      .eq("is_archived", false)
      .limit(1)
      .maybeSingle(),
    banco.from("contacts").select("id").eq("organization_id", org).limit(1).maybeSingle(),
  ]);
  const operacao = [
    ["inicio", "/app/inicio"],
    ["inicio-semana", "/app/inicio?periodo=semana"],
    ["radar", "/app/radar"],
    ["conversas", "/app/inbox"],
    // Base E, Etapa 3: as outras telas da aba Conversas.
    ["conversas-todas", "/app/inbox?filter=all"],
    ["chat-da-equipe", "/app/equipe"],
    ["respostas-rapidas", "/app/templates"],
    ["respostas-rapidas-nova", "/app/templates?nova=1"],
    ["conexoes", "/app/connections"],
    ["conexoes-oficial", "/app/connections?aba=oficial"],
    ["conexoes-modelos", "/app/connections?aba=oficial&sub=templates"],
    ["nuvemshop", "/app/integrations/nuvemshop"],
    ["contatos", "/app/contacts"],
    ...(contato ? [["ficha", `/app/contacts/${contato.id}`]] : []),
    ["funis", "/app/kanban?gerenciar=1"],
    ...(funil ? [["quadro", `/app/pipelines/${funil.id}`]] : []),
    ["tarefas", "/app/tasks"],
    ["planos-de-tarefa", "/app/tasks/planos"],
    ["produtos", "/app/products"],
    ["chamadas", "/app/calls"],
    ["campanhas-de-ligacao", "/app/calls/campanhas"],
    ["prospeccao", "/app/prospecting"],
    ["empresas", "/app/companies"],
    ["pessoas", "/app/people"],
    ["importacoes", "/app/imports"],
    ["propostas", "/app/proposals"],
    ["comandas", "/app/comandas"],
    ["mais-de-clientes", "/app/crm"],
    ["agenda", "/app/agenda"],
    ["avisos-de-agendamento", "/app/agenda/avisos"],
    ["campanhas", "/app/campaigns"],
    ["campanha-nova", "/app/campaigns/new"],
    ["automacoes", "/app/webhooks"],
    ["automacao-modelo", "/app/webhooks/automacoes/nova?modelo=faltou-remarcar"],
    ["ia", "/app/ai"],
    ["agentes", "/app/ai/agents"],
    ["agente-novo", "/app/ai/agents/new"],
    ["acompanhar", "/app/ai/acompanhar"],
    ["execucoes", "/app/ai/runs"],
    ["uso-de-ia", "/app/ai/usage"],
    ["follow-ups", "/app/ai/followups"],
    ["conhecimento", "/app/ai/knowledge/sources"],
    ["revisao-de-conversas", "/app/ai/knowledge/revisao"],
    ["memoria", "/app/ai/memory"],
    ["casos", "/app/ai/cases"],
    ["alertas", "/app/ai/inbox"],
    ["aviso-no-whatsapp", "/app/ai/cases/avisos"],
    ["sugestoes-da-ia", "/app/ai/proposals"],
    ["skills", "/app/ai/skills"],
    ["roteadores", "/app/ai/routers"],
    ["chaves-de-ia", "/app/ai/credentials"],
    ["modelos-de-ia", "/app/ai/providers"],
    ["resultados", "/app/metrics"],
    ["painel", "/app/painel"],
    ["anuncios-meta", "/app/ads/meta"],
    ["anuncios-google", "/app/ads/google"],
    ["resultado-por-campanha", "/app/ads/campanhas"],
    ["atividades", "/app/activities"],
    ["historico", "/app/audit"],
    ["faturamento", "/app/faturamento"],
    ["honorarios", "/app/honorarios"],
    ["evolucao-da-ia", "/app/ai/evolution"],
    ["mais-de-resultados", "/app/analise"],
    ["agencia", "/app/agencia"],
    ["ajustes", "/app/settings"],
  ];
  if (SO === "operacao") return operacao;
  return SO === "ajustes"
    ? AJUSTES
    : [...operacao.filter(([nome]) => nome !== "ajustes"), ...AJUSTES];
}

/**
 * As 35 telas de `app/app/settings` (passo 1.3 do pós-virada; 6.7 trouxe duas). O editor de
 * modelo de proposta entra pelo `novo`, que existe em toda empresa. Tela nova
 * em Configurações entra aqui: `tests/unit/esqueleto-das-configuracoes.test.ts`
 * reprova a pasta com `page.tsx` que não esteja nesta lista.
 */
export const AJUSTES = [
  ["ajuste-indice", "/app/settings"],
  ["equipe-da-empresa", "/app/team"],
  ["convidar", "/app/team/invite"],
  ["extensoes", "/app/extensions"],
  ["dados-externos", "/app/integracao-dados"],
  ["lgpd", "/app/lgpd/requests"],
  ["ajuste-perfil", "/app/settings/profile"],
  ["ajuste-seguranca", "/app/settings/security"],
  ["ajuste-avisos", "/app/settings/notifications"],
  ["ajuste-aplicativo", "/app/settings/aplicativo"],
  ["ajuste-empresa", "/app/settings/tenant"],
  ["ajuste-marca", "/app/settings/marca"],
  ["ajuste-tipos-de-agenda", "/app/settings/tenant/agenda"],
  ["ajuste-funis", "/app/settings/tenant/pipelines"],
  ["ajuste-financeiro", "/app/settings/tenant/financeiro"],
  ["ajuste-propostas", "/app/settings/tenant/proposals"],
  ["ajuste-modelos-de-proposta", "/app/settings/tenant/proposals/modelos"],
  ["ajuste-modelo-de-proposta", "/app/settings/tenant/proposals/modelos/novo"],
  ["ajuste-whatsapp", "/app/settings/tenant/whatsapp"],
  ["ajuste-metas", "/app/settings/metas"],
  ["ajuste-etiquetas", "/app/settings/tags"],
  ["ajuste-modelos-de-mensagem", "/app/settings/templates"],
  ["ajuste-central-de-ajuda", "/app/settings/central-de-ajuda"],
  ["ajuste-atendimento", "/app/settings/atendimento"],
  ["ajuste-automacoes", "/app/settings/automacoes"],
  ["ajuste-recuperacao", "/app/settings/recuperacao"],
  ["ajuste-email", "/app/settings/email"],
  ["ajuste-instagram", "/app/settings/instagram"],
  ["ajuste-chat-do-site", "/app/settings/chat-do-site"],
  ["ajuste-canal-oficial", "/app/settings/canal-oficial"],
  ["ajuste-meta-ads", "/app/settings/meta-ads"],
  ["ajuste-conversoes", "/app/settings/conversoes"],
  ["ajuste-cobranca", "/app/settings/billing"],
  ["ajuste-recursos", "/app/settings/recursos"],
  ["ajuste-chaves-de-api", "/app/settings/api-tokens"],
  ["ajuste-configuracao-guiada", "/app/settings/configuracao-guiada"],
  ["ajuste-assistente-externo", "/app/settings/assistente-externo"],
  ["ajuste-mcp-externo", "/app/settings/servidor-mcp-externo"],
  ["ajuste-telefonia", "/app/settings/voip-trunk"],
  ["ajuste-atualizacao", "/app/settings/atualizacao"],
];

async function entrar(navegador, modo) {
  const m = MODO[modo];
  const contexto = await navegador.newContext({
    viewport: m.viewport,
    isMobile: m.celular,
    hasTouch: m.celular,
    deviceScaleFactor: m.celular ? 2 : 1,
    locale: "pt-BR",
  });
  const { data, error } = await banco.auth.admin.generateLink({ type: "magiclink", email: CONTA });
  if (error) throw error;
  const pagina = await contexto.newPage();
  await pagina.goto(
    `${BASE}/login/continuar?token_hash=${data.properties.hashed_token}&type=magiclink`,
  );
  await pagina.locator('form[action="/auth/confirm"] button[type=submit]').click();
  await pagina.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 60_000 });
  await pagina.evaluate((t) => localStorage.setItem("deskcomm-theme", t), m.tema);
  await pagina.addInitScript(() => {
    window.__cls = 0;
    try {
      new PerformanceObserver((lista) => {
        for (const e of lista.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  return { contexto, pagina };
}

async function diferenca(navegador, antes, depois) {
  const pagina = await navegador.newPage();
  const fracao = await pagina.evaluate(
    async ([a, b]) => {
      const carregar = (src) =>
        new Promise((ok, erro) => {
          const img = new Image();
          img.onload = () => ok(img);
          img.onerror = erro;
          img.src = src;
        });
      const [ia, ib] = await Promise.all([carregar(a), carregar(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return 1;
      const ler = (img) => {
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const da = ler(ia);
      const db = ler(ib);
      let diferentes = 0;
      for (let i = 0; i < da.length; i += 4) {
        if (
          Math.abs(da[i] - db[i]) +
            Math.abs(da[i + 1] - db[i + 1]) +
            Math.abs(da[i + 2] - db[i + 2]) >
          30
        )
          diferentes++;
      }
      return diferentes / (da.length / 4);
    },
    [
      `data:image/png;base64,${readFileSync(antes).toString("base64")}`,
      `data:image/png;base64,${readFileSync(depois).toString("base64")}`,
    ],
  );
  await pagina.close();
  return fracao;
}

const telas = await telasDaEmpresa();
const navegador = await chromium.launch(EXECUTAVEL ? { executablePath: EXECUTAVEL } : {});
const relatorio = [];
for (const modo of MODOS) {
  if (!MODO[modo]) continue;
  mkdirSync(join(SAIDA, modo), { recursive: true });
  const { contexto, pagina } = await entrar(navegador, modo);
  for (const [nome, caminho] of telas) {
    const erros = [];
    // Erro do modo de desenvolvimento do React (as trilhas de desempenho dele
    // medem a renderização com `performance.measure`, e numa tela que
    // redireciona dentro de um carregamento o início fica antes da navegação).
    // Não existe no build de produção e não é erro da tela.
    const aoErrar = (e) => {
      if (/Failed to execute 'measure' on 'Performance'.*negative time stamp/.test(e.message))
        return;
      erros.push(e.message);
    };
    pagina.on("pageerror", aoErrar);
    // Máquina carregada (servidor de desenvolvimento, várias auditorias juntas)
    // passa dos 30 s do padrão: espera mais e tenta de novo antes de desistir.
    for (let tentativa = 1; ; tentativa++) {
      try {
        await pagina.goto(BASE + caminho, { timeout: 90_000 });
        break;
      } catch (erro) {
        if (tentativa === 2) throw erro;
      }
    }
    await pagina.waitForLoadState("networkidle", { timeout: 40_000 }).catch(() => {});
    await pagina.waitForTimeout(2500);
    // Uma tela que navega sozinha no meio da medida (redirecionamento tardio, ou
    // o servidor de desenvolvimento recarregando depois de um arquivo salvo)
    // derrubava a auditoria inteira com "Execution context was destroyed". Agora
    // a tela entra no relatório como não medida e a rodada segue.
    try {
      const cls = await pagina.evaluate(() => window.__cls ?? 0);
      const estouro = await pagina.evaluate(() =>
        [...document.querySelectorAll("body *")]
          .filter((e) => {
            if (e instanceof SVGElement && !(e instanceof SVGSVGElement)) return false;
            const r = e.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.right > innerWidth + 2 &&
              getComputedStyle(e).position !== "fixed" &&
              !e.closest(".overflow-x-auto,.overflow-auto,[data-radix-scroll-area-viewport]")
            );
          })
          .slice(0, 3)
          .map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`),
      );
      const axe = (
        await new AxeBuilder({ page: pagina }).withTags(["wcag2a", "wcag2aa"]).analyze()
      ).violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => ({
          regra: v.id,
          ocorrencias: v.nodes.length,
          onde: v.nodes[0]?.target.join(" "),
        }));
      const print = join(SAIDA, modo, `${nome}.png`);
      await pagina.screenshot({ path: print });
      let mudou = null;
      const antes = COMPARAR ? join(resolve(COMPARAR), modo, `${nome}.png`) : null;
      if (antes && existsSync(antes)) mudou = await diferenca(navegador, antes, print);
      const problemas = [
        ...(estouro.length ? [`estouro lateral: ${estouro.join(", ")}`] : []),
        ...axe.map((a) => `acessibilidade: ${a.regra} (${a.ocorrencias}) em ${a.onde}`),
        ...(cls > TETO_DE_CLS ? [`tela pula ao carregar: CLS ${cls.toFixed(3)}`] : []),
        ...erros.map((e) => `erro na página: ${e.slice(0, 120)}`),
      ];
      relatorio.push({ modo, tela: nome, caminho, cls: Number(cls.toFixed(3)), mudou, problemas });
      const marca = problemas.length ? "REPROVOU" : "ok";
      const comparacao = mudou === null ? "" : ` · ${(mudou * 100).toFixed(1)}% diferente do antes`;
      console.info(
        `${marca.padEnd(8)} ${modo.padEnd(11)} ${nome}${comparacao}${problemas.length ? `\n         ${problemas.join("\n         ")}` : ""}`,
      );
    } catch (erro) {
      const problema = `não medida: ${String(erro?.message ?? erro)
        .split("\n")[0]
        .slice(0, 120)}`;
      relatorio.push({ modo, tela: nome, caminho, cls: null, mudou: null, problemas: [problema] });
      console.info(`${"REPROVOU".padEnd(8)} ${modo.padEnd(11)} ${nome}\n         ${problema}`);
    }
    pagina.off("pageerror", aoErrar);
  }
  await contexto.close();
}
await navegador.close();
writeFileSync(join(SAIDA, "relatorio.json"), JSON.stringify(relatorio, null, 2));
const reprovadas = relatorio.filter((r) => r.problemas.length > 0);
const mudaram = relatorio.filter((r) => r.mudou !== null && r.mudou > TETO_DE_DIFERENCA);
console.info(
  `\n${relatorio.length} telas, ${reprovadas.length} com problema` +
    (COMPARAR
      ? `, ${mudaram.length} mudaram mais de ${TETO_DE_DIFERENCA * 100}% em relação ao antes`
      : "") +
    `. Prints e relatório em ${SAIDA}`,
);
process.exit(reprovadas.length > 0 ? 1 : 0);
