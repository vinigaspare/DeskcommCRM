/**
 * Navegação agrupada, prova pela TELA (DoD item 12).
 *
 * Os testes unitários provam que o catálogo e o menu novo (`lib/nautilus/menu-novo.ts`)
 * fazem o que dizem. Isto prova o que o usuário reclamou: que dá para *achar* as
 * coisas. O caso que originou a mudança é chegar em Etapas do funil sem saber que
 * ela morava em Configurações.
 *
 * A casca medida é a da interface nova (`components/nautilus/MenuNovo.tsx`):
 * - no computador, o TRILHO da esquerda (`nav` "Menu principal"), um link por
 *   grupo, com Ajustes no pé;
 * - no alto da página, as ABAS do grupo aberto (`nav` "Telas de <grupo>"), com o
 *   hub do grupo ("Tudo de Clientes", "Tudo de IA") como última aba;
 * - no celular, a barra de baixo (`nav` "Navegação rápida") e a gaveta
 *   (diálogo "Navegação principal"), aberta pelo menu do topo e pelo "Mais".
 *
 * Pré-requisito: `.e2e-creds.json` (gerado por scripts/seed-e2e-credentials.ts).
 */
import { mkdirSync } from "node:fs";
import * as path from "node:path";

import { test, expect, type Locator, type Page } from "./helpers/test";

import { lerCreds, loginComoAdmin, loginComoDono } from "./helpers/login-admin";
import { afirmarAdminDeTenantPuro, afirmarDonoDoServidor } from "./utils/precondicao";

let creds = lerCreds();
const EVIDENCE = path.join(process.cwd(), ".superpowers", "evidence");

mkdirSync(EVIDENCE, { recursive: true });

// ── Precondição de identidade ────────────────────────────────────────────────
// O menu é `destinosDaInterface(..., isPlatformAdmin, role, ...)` reagrupado por
// `montarMenuNovo`, então a suspeita natural é que promover o `e2e-admin` a dono
// do servidor inflasse o menu que esta spec mede grupo a grupo.
//
// ⚠️ MEDIDO, e a suspeita não se confirma: `canSee` (`lib/navigation/interface.ts`)
// é `isPlatformAdmin || ROLE_RANK[role] >= ROLE_RANK[minRole]`; `ROLE_RANK.admin`
// é o TETO, e o maior `minRole` do catálogo é `"admin"`. Para um admin de
// tenant o menu é IDÊNTICO promovido ou não. Guardar a identidade aqui continua
// valendo (é a spec de navegação; qualquer destino futuro exclusivo do dono
// apareceria primeiro nela), mas registrar a diferença entre "muda" e "poderia
// mudar" é o ponto.
test.beforeAll(async () => {
  await afirmarAdminDeTenantPuro(creds.users.admin!.email);
});

async function login(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app\//);
}

async function loginAdmin(page: Page): Promise<void> {
  creds = await loginComoAdmin(page, creds);
}

/** O trilho do computador. No celular ele é `display: none` e sai da árvore acessível. */
const trilho = (page: Page) => page.getByRole("navigation", { name: "Menu principal" });

/**
 * O link de um grupo no trilho. Por PREFIXO do nome, e não exato: o selo do
 * grupo (fila, casos, chat) é um ponto com `aria-label` dentro do link, e pode
 * entrar no nome acessível ("Conversas 2 conversas esperando uma pessoa").
 */
const grupoNoTrilho = (page: Page, rotulo: string): Locator =>
  trilho(page).getByRole("link", { name: new RegExp(`^${rotulo}(\\s|$)`) });

/** As abas do grupo aberto, no alto da página. */
const abasDoGrupo = (page: Page, grupo: string) =>
  page.getByRole("navigation", { name: `Telas de ${grupo}` });

/** A gaveta do celular: o `SheetTitle` dá ao diálogo o nome "Navegação principal". */
const gaveta = (page: Page) => page.getByRole("dialog", { name: "Navegação principal" });

/**
 * O conteúdo da página. As abas do grupo moram FORA do `<main>`, e um hub
 * ("Tudo de Clientes") lista telas que também podem estar nas abas: sem este
 * recorte, `getByRole("link", { name: /Produtos/ })` casaria os dois.
 */
const conteudo = (page: Page) => page.locator("main");

async function expectSemOverflowHorizontal(page: Page, contexto: string): Promise<void> {
  const m = await page.evaluate(() => ({
    // ⚠️ `body.scrollWidth`, NÃO `documentElement`. `app/globals.css` põe
    // `overflow-x: clip` em `html` E em `body` (é `clip` e não `hidden` porque
    // `hidden` derruba o sticky da barra — ver barra-lateral-nao-flutua).
    // Com `hidden`, o `scrollWidth` do `documentElement` era GRAMPEADO no
    // `clientWidth`: a conta dava zero mesmo com um filho de 3000px dentro.
    // Medido com o chromium do repo, viewport 390x844, filho de 3000px —
    // `visible` → 2610, `hidden` → 0, e `body.scrollWidth` = 3000 nos DOIS
    // casos. A medida fica no `body` para não voltar a ser incapaz de falhar.
    //
    // A asserção existia e era incapaz de falhar. Trocar a medida é o conserto;
    // o caso de sabotagem ao lado é o que prova que a nova consegue.
    scrollWidth: document.body.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

  expect(
    m.scrollWidth,
    `${contexto}: documentElement.scrollWidth (${m.scrollWidth}) não pode passar do clientWidth (${m.clientWidth})`,
  ).toBeLessThanOrEqual(m.clientWidth + 1);
}

// `loginComoAdmin` espera a virada da janela TOTP entre logins consecutivos
// (o servidor recusa código repetido), e essa espera sozinha pode consumir os
// 30 s do teto global do playwright.config.ts. Toda spec da casa que usa o
// helper sobe o teto — 240 s em `agente-novo-e-uso`, `agente-papeis-operador`,
// `escopo-de-funil-do-agente` e `capacidades-do-agente`; 90 s em
// `prova-painel-provedores`. Esta era a única que faltava, e por isso dois
// testes que já estavam verdes passaram a estourar 30 s.
test.describe.configure({ timeout: 120_000 });

test.describe("navegação agrupada", () => {
  test("o trilho tem hierarquia: grupos na ordem do trabalho do dia, Ajustes no pé", async ({ page }) => {
    await loginAdmin(page);

    // O selo do grupo é um ponto sem texto (`compacto`), então o texto de cada
    // link é só o nome do grupo. A marca no alto do trilho não é link.
    await expect(trilho(page).getByRole("link")).toHaveText([
      "Início",
      "Conversas",
      "Clientes",
      "Divulgar",
      "IA",
      "Agenda",
      "Resultados",
      "Ajustes",
    ]);

    await page.screenshot({
      path: path.join(EVIDENCE, "nav-trilho-agrupado.png"),
      fullPage: true,
    });
  });

  test("chega nas Etapas do funil por Clientes, sem passar por Configurações", async ({ page }) => {
    await loginAdmin(page);

    // O caso que originou tudo: o usuário não sabia que esta tela existia.
    //
    // ⚠️ O ITEM MUDOU DE NOME, e o nome antigo ("Funis") passou para o VIZINHO,
    // a lista de funis, em /app/kanban. Um teste que continuasse clicando em
    // "Funis" seguiria verde medindo a outra tela; por isso a asserção de URL
    // abaixo é específica (`settings/tenant/pipelines`) e não o antigo
    // /pipelines/, que casa com as duas.
    //
    // Clientes tem mais telas do que as abas mostram (`MAXIMO_DE_ABAS`), e se
    // Etapas do funil cabe nas abas depende dos módulos ligados. O caminho que
    // vale para toda instalação é o hub do grupo: trilho, aba "Tudo de
    // Clientes", tela. Este teste percorre o caminho INTEIRO em vez de checar
    // um link.
    await grupoNoTrilho(page, "Clientes").click();
    // Base E: Clientes abre no quadro do funil padrão (`/app/pipelines/<id>`).
    await page.waitForURL(/\/app\/(kanban|pipelines)/);
    await abasDoGrupo(page, "Clientes").getByRole("link", { name: "Mais", exact: true }).click();
    await page.waitForURL(/\/app\/crm$/);
    await expect(page.getByRole("heading", { name: "Dia a dia da venda" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Preparar a venda" })).toBeVisible();

    await page.screenshot({ path: path.join(EVIDENCE, "nav-hub-crm.png"), fullPage: true });

    await conteudo(page).getByRole("link", { name: /Etapas do funil/ }).click();
    await page.waitForURL(/settings\/tenant\/pipelines/);
    // O `<h1>` é da casca ("Clientes"); o nome da tela é o título da região.
    await expect(page.getByRole("heading", { name: "Etapas do funil" })).toBeVisible();

    // "Sem passar por Configurações" também vale para ONDE a pessoa se vê: a
    // tela acende Clientes no trilho, e não Ajustes, embora o endereço more
    // debaixo de /app/settings.
    await expect(grupoNoTrilho(page, "Clientes")).toHaveAttribute("aria-current", "page");
    await expect(grupoNoTrilho(page, "Ajustes")).not.toHaveAttribute("aria-current", "page");
  });

  test("e Produtos, que é tela de definir uma vez, continua alcançável pelo mesmo hub", async ({ page }) => {
    // Tela que pode ficar fora das abas não pode virar tela órfã: DoD 14 cobra
    // porta, e a porta que vale com qualquer módulo ligado é o hub.
    await loginAdmin(page);

    await grupoNoTrilho(page, "Clientes").click();
    // Base E: Clientes abre no quadro do funil padrão (`/app/pipelines/<id>`).
    await page.waitForURL(/\/app\/(kanban|pipelines)/);
    await abasDoGrupo(page, "Clientes").getByRole("link", { name: "Mais", exact: true }).click();
    await page.waitForURL(/\/app\/crm$/);
    await conteudo(page).getByRole("link", { name: /Produtos/ }).click();
    await page.waitForURL(/\/app\/products/);

    // A tela aberta sempre aparece nas abas (`abasVisiveis`), mesmo quando o
    // grupo tem mais telas do que cabem: a pessoa vê onde está.
    await expect(abasDoGrupo(page, "Clientes").getByRole("link", { name: "Produtos", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("o quadro do funil é a primeira tela de Clientes, e a lista de funis fica a um clique", async ({ page }) => {
    // Base E (Etapa 4): Clientes abre no quadro do funil padrão. A lista de
    // funis continua alcançável pela tela: "Gerenciar funis" no seletor do
    // quadro (ou o link no lugar dele, quando só há um funil vivo).
    await loginAdmin(page);
    await grupoNoTrilho(page, "Clientes").click();
    await page.waitForURL(/\/app\/pipelines\//);
    await expect(page.locator("[data-testid='faixa-do-funil']")).toBeVisible();
    // Lote 4: o seletor é desenhado no cabeçalho (a partir de 1400px) e no
    // começo da faixa (abaixo disso); o CSS mostra um só. Vale o visível.
    const seletor = page.getByTestId("trocar-funil").filter({ visible: true });
    const link = page.getByTestId("gerenciar-funis").filter({ visible: true });
    await expect(seletor.or(link)).toBeVisible();
    if (await seletor.isVisible()) {
      await seletor.click();
      await page.getByTestId("trocar-funil-gerenciar").click();
    } else {
      await link.click();
    }
    await page.waitForURL(/\/app\/kanban\?gerenciar=1/);
    await expect(page.getByRole("heading", { name: "Funis" })).toBeVisible();
    await expect(abasDoGrupo(page, "Clientes").getByRole("link", { name: "Funil", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("chega em Conhecimento pelo grupo IA, e o hub organiza por jornada", async ({ page }) => {
    await loginAdmin(page);

    await grupoNoTrilho(page, "IA").click();
    await page.waitForURL(/\/app\/ai\//);
    await abasDoGrupo(page, "IA").getByRole("link", { name: "Mais", exact: true }).click();
    await page.waitForURL(/\/app\/ai$/);

    // O hub organiza por jornada (`reagruparHubDaIa`), não numa grade solta.
    // `level: 2` porque "Acompanhar" é também o nome de uma tela (card `h3`).
    await expect(page.getByRole("heading", { name: "Montar o agente", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Acompanhar", level: 2 })).toBeVisible();

    await page.screenshot({ path: path.join(EVIDENCE, "nav-hub-ia.png"), fullPage: true });

    await conteudo(page).getByRole("link", { name: /Conhecimento/ }).click();
    await page.waitForURL(/knowledge\/sources/);
    await expect(abasDoGrupo(page, "IA").getByRole("link", { name: "Conhecimento", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  /**
   * O canal oficial saiu de Configurações no PR #105 e virou aba de Conexões.
   * A porta, portanto, é Conexões, que no menu novo é uma tela do grupo
   * Conversas, e não um card perdido em Configurações.
   */
  test("chega ao canal oficial pelo grupo Conversas, não por Configurações", async ({ page }) => {
    await loginAdmin(page);

    await grupoNoTrilho(page, "Conversas").click();
    await page.waitForURL(/\/app\/inbox/);
    await abasDoGrupo(page, "Conversas").getByRole("link", { name: "Conexões", exact: true }).click();
    await page.waitForURL(/\/app\/connections/);
    // Base E: a fileira de abas por tipo virou a lista de canais, à esquerda.
    // O canal oficial é um grupo dela, com ou sem número conectado.
    await expect(
      page.getByTestId("lista-de-canais").getByRole("heading", { name: "WhatsApp oficial" }),
    ).toBeVisible();
  });

  test("a lupa do topo abre a busca, que acha o canal oficial por nome", async ({ page }) => {
    await loginAdmin(page);

    // A busca agora mora na barra "Peça ou procure" (`BarraDePedido`): a lupa
    // é a porta visível para quem não conhece o atalho.
    //
    // Ninguém procura por "Conexões" quando quer o número oficial da Meta:
    // procura por "oficial". A busca varre a descrição além do rótulo.
    await page.getByRole("button", { name: "Procurar telas, contatos e conversas" }).click();
    await page.getByRole("combobox").fill("oficial");
    await expect(page.getByRole("option", { name: /Conexões/ })).toBeVisible();
  });

  test("⌘K abre, filtra e navega", async ({ page }) => {
    await loginAdmin(page);

    await page.keyboard.press("ControlOrMeta+k");
    const busca = page.getByRole("combobox");
    await expect(busca).toBeVisible();

    await busca.fill("conhec");
    await expect(page.getByRole("option", { name: /Conhecimento/ })).toBeVisible();

    await page.screenshot({ path: path.join(EVIDENCE, "nav-command-palette.png") });

    await page.keyboard.press("Enter");
    await page.waitForURL(/knowledge\/sources/);
  });

  /**
   * O menu antigo media "nenhum título de grupo fora da dobra" e "o menu não
   * rola em 900px". O trilho tem um link por grupo, sem títulos e sem rolagem
   * própria, então a garantia equivalente é outra: em 1280×768 (notebook
   * comum) todo grupo, Ajustes inclusive, está dentro do trilho e da janela.
   * Um grupo empurrado para fora seria invisível, porque o trilho não rola.
   *
   * Medido por ferramenta, nunca a olho.
   */
  test("nenhum grupo do trilho fica fora da dobra num notebook de 768px", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 768 });
    await loginAdmin(page);
    await expect(grupoNoTrilho(page, "Ajustes")).toBeVisible();

    const m = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Menu principal"]')!;
      const r = nav.getBoundingClientRect();
      const links = [...nav.querySelectorAll("a")];
      return {
        total: links.length,
        fora: links
          .filter((a) => {
            const b = a.getBoundingClientRect();
            return b.bottom > r.bottom + 0.5 || b.bottom > window.innerHeight + 0.5;
          })
          .map((a) => a.textContent?.trim()),
        rola: nav.scrollHeight > Math.round(r.height) + 1,
      };
    });

    expect(m.total, "o trilho nasceu vazio, e a medida seguinte seria vacuidade").toBeGreaterThan(5);
    expect(m.fora, "grupo fora da dobra é grupo invisível: o trilho não rola").toEqual([]);
    expect(m.rola, "o trilho inteiro tem de caber sem rolagem").toBe(false);
  });

  test.describe("mobile", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("em 390px, o trilho dá lugar à barra de baixo e à gaveta, sem overflow horizontal", async ({ page }) => {
      await loginAdmin(page);

      await expect(trilho(page), "o trilho do computador fica fora da árvore acessível no celular").toHaveCount(0);
      const barra = page.getByRole("navigation", { name: "Navegação rápida" });
      await expect(barra).toBeVisible();
      await expectSemOverflowHorizontal(page, "casca mobile após login");

      // Base E: o hambúrguer do topo saiu. A porta do menu inteiro no celular
      // é o "Mais" da barra de baixo, que abre a folha.
      await barra.getByRole("button", { name: "Mais" }).click();
      await expect(gaveta(page)).toBeVisible();
      await expect(gaveta(page).getByRole("navigation", { name: "Menu principal" })).toBeVisible();
      await expectSemOverflowHorizontal(page, "casca mobile com a gaveta aberta");
      await page.screenshot({
        path: path.join(EVIDENCE, "nav-mobile-390-drawer-aberta.png"),
        fullPage: true,
      });

      await gaveta(page).getByRole("link", { name: "Funil", exact: true }).click();
      await page.waitForURL(/\/app\/(kanban|pipelines)/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expectSemOverflowHorizontal(page, "casca mobile após navegar pela gaveta");

      // A mesma folha abre de novo depois de navegar, e fecha com Esc.
      await barra.getByRole("button", { name: "Mais" }).click();
      await expect(gaveta(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await page.screenshot({
        path: path.join(EVIDENCE, "nav-mobile-390-sem-overflow.png"),
        fullPage: true,
      });
    });
  });

  /**
   * O menu antigo provava que "Configurações" ficava num rodapé fixo, FORA da
   * área que rolava. O trilho não rola, e Ajustes é o último link dele, empurrado
   * para o pé (`mt-auto`). A garantia equivalente: Ajustes está visível, abaixo
   * de todos os outros grupos, e leva ao índice de ajustes.
   */
  test("Ajustes fica no pé do trilho e abre o índice de ajustes", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 768 });
    await loginAdmin(page);

    const ajustes = grupoNoTrilho(page, "Ajustes");
    await expect(ajustes).toBeVisible();
    await expect(ajustes).toHaveAttribute("href", "/app/settings");

    const noPe = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Menu principal"]')!;
      const links = [...nav.querySelectorAll("a")];
      const ultimo = links[links.length - 1]!;
      const fundoDosOutros = Math.max(...links.slice(0, -1).map((a) => a.getBoundingClientRect().bottom));
      return { ultimo: ultimo.textContent?.trim(), abaixo: ultimo.getBoundingClientRect().top >= fundoDosOutros };
    });
    expect(noPe.ultimo, "Ajustes é o último link do trilho").toBe("Ajustes");
    expect(noPe.abaixo, "Ajustes fica abaixo de todos os outros grupos").toBe(true);

    await ajustes.click();
    await page.waitForURL(/\/app\/settings$/);
  });

  test("um agent não vê a tela que a permissão tirou, e o grupo leva à primeira que ele vê", async ({ page }) => {
    await login(page, creds.users.agent!.email);

    // O menu antigo provava que o TÍTULO de um grupo esvaziado não sobrava
    // sozinho. No trilho, grupo sem tela permitida nem entra (`montarMenuNovo`
    // filtra `itens.length > 0`); o que a permissão muda para um agent é o
    // conteúdo de cada grupo, e é isso que se mede aqui.
    //
    // Agentes, Conhecimento e o resto de "Montar o agente" são manager+: o
    // grupo IA do agent abre direto em Casos, e não numa tela que daria 403.
    await expect(grupoNoTrilho(page, "IA")).toHaveAttribute("href", "/app/ai/cases");

    // Conexões é admin: a aba não pode aparecer para quem não abre a tela.
    await grupoNoTrilho(page, "Conversas").click();
    await page.waitForURL(/\/app\/inbox/);
    const abas = abasDoGrupo(page, "Conversas");
    // A aba leva o contador da fila no nome acessível ("Conversas 3 conversas
    // esperando uma pessoa") sempre que há conversa esperando: o nome exato só
    // casava com a fila vazia. Mesma régua de `grupoNoTrilho`.
    await expect(abas.getByRole("link", { name: /^Conversas(\s|$)/ })).toBeVisible();
    await expect(abas.getByRole("link", { name: "Conexões", exact: true })).toHaveCount(0);
  });

  test("a equipe carregada no Inbox continua legível em Financeiro e Faturamento sem recarregar", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // Comissão só existe com o módulo instalado. Usa a porta canônica do dono,
    // como a spec de Honorários; instalar no banco efêmero não se desfaz.
    // As specs da PARTE_7 compartilham esse banco: as seguintes verão o módulo
    // instalado. Este caso não mede uma instalação virgem do Financeiro.
    const credenciaisDoDono = lerCreds();
    await afirmarDonoDoServidor(credenciaisDoDono.users.dono!.email);
    await loginComoDono(page, credenciaisDoDono);
    await page.goto("/admin/modulos");
    const modulo = page.getByTestId("modulo-financeiro");
    await expect(modulo).toBeVisible();
    const instalar = page.getByTestId("instalar-financeiro");
    if (await instalar.isVisible()) await instalar.click();
    await expect(modulo.getByText("Instalado", { exact: true })).toBeVisible({ timeout: 30_000 });

    // A jornada medida é de administrador de tenant, com autenticação real.
    // Depois do Inbox só há cliques em Link, mantendo o QueryClient da casca.
    await loginAdmin(page);
    const equipeRecebida = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/v1/team/assignable" && r.request().method() === "GET",
    );
    await page.goto("/app/inbox");
    await page.getByRole("tab", { name: /^Todas/ }).click();
    // O seletor de atendente mora no painel "Filtros" (lote 3 da revisão
    // visual da base E), e a equipe só é pedida quando ele abre.
    await page.getByRole("button", { name: /^Filtros/ }).click();
    await expect(page.getByLabel("Filtrar por atendente")).toBeVisible();
    const resposta = await equipeRecebida;
    expect(resposta.ok()).toBe(true);
    const { data: equipe } = (await resposta.json()) as {
      data: Array<{ user_id: string; full_name: string | null }>;
    };
    expect(Array.isArray(equipe)).toBe(true);
    const pessoa = equipe.find((m) => m.full_name === "E2E Admin");
    expect(pessoa, "o seed canônico precisa oferecer o admin na equipe real").toBeDefined();
    const inicioDoDocumento = await page.evaluate(() => performance.timeOrigin);
    const erros: string[] = [];
    page.on("pageerror", (erro) => erros.push(erro.message));

    // Ajustes, no pé do trilho, leva ao índice de ajustes. O link de Financeiro
    // é procurado no conteúdo: as abas de Ajustes também podem listá-lo.
    await grupoNoTrilho(page, "Ajustes").click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await conteudo(page).locator('a[href="/app/settings/tenant/financeiro"]').click();
    await expect(page).toHaveURL(/\/app\/settings\/tenant\/financeiro$/);
    await expect(page.getByRole("heading", { name: "Comissão", exact: true })).toBeVisible();
    await expect(
      page.getByLabel("Pessoa").locator(`option[value="${pessoa!.user_id}"]`),
    ).toHaveText("E2E Admin");
    await expect(page.getByText("Algo deu errado", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(inicioDoDocumento);
    await page.screenshot({
      path: path.join("evidence", "financeiro-cache", "nav-inbox-financeiro-equipe.png"),
      fullPage: true,
    });

    // Resultados abre na primeira tela do grupo, e o hub "Tudo de Resultados"
    // é a última aba. O link de Faturamento é o do conteúdo do hub: a mesma
    // tela pode estar também nas abas.
    await grupoNoTrilho(page, "Resultados").click();
    await abasDoGrupo(page, "Resultados").getByRole("link", { name: "Mais", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/analise$/);
    const relatorioRecebido = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/v1/reports/financeiro" &&
        r.request().method() === "GET",
    );
    await conteudo(page).locator('a[href="/app/faturamento"]').click();
    await expect(page).toHaveURL(/\/app\/faturamento$/);
    const relatorio = await relatorioRecebido;
    expect(relatorio.ok()).toBe(true);
    const { data: totais } = (await relatorio.json()) as {
      data: { por_profissional: Array<{ attendant_user_id: string | null }> };
    };
    await expect(
      page.getByRole("heading", { name: "Comissão por pessoa", exact: true }),
    ).toBeVisible();
    // O período pode estar vazio. Nomes de responsáveis só são comprovados
    // aqui quando o relatório real tem essa linha; o unitário cobre os demais.
    for (const linha of totais.por_profissional) {
      const nome = equipe.find((m) => m.user_id === linha.attendant_user_id)?.full_name;
      if (nome)
        await expect(page.getByRole("cell", { name: nome, exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText("Algo deu errado", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(inicioDoDocumento);
    expect(erros).toEqual([]);
    await page.screenshot({
      path: path.join("evidence", "financeiro-cache", "nav-inbox-faturamento-equipe.png"),
      fullPage: true,
    });
  });
});
