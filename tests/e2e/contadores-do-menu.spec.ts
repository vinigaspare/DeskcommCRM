/**
 * OS CONTADORES DO MENU — a prova pela tela (DoD 12).
 *
 * O que muda para quem opera: o grupo IA do trilho ganha o selo dos casos em
 * que a IA espera uma PESSOA, e o grupo Conversas ganha o selo das conversas
 * que esperam uma pessoa (a aba Fila do Inbox). Medido numa loja que vende pelo
 * WhatsApp: a IA abriu um caso e passou duas conversas para a equipe numa
 * manhã, e o dono só soube abrindo cada tela e procurando.
 *
 * No trilho da interface nova (`TrilhoNovo`, `components/nautilus/MenuNovo.tsx`)
 * o selo é `compacto`: um ponto no canto do ícone, sem algarismo. O número mora
 * no nome acessível do selo (`aria-label` "2 casos esperando você", "1 conversa
 * esperando uma pessoa"), que é o que o leitor de tela anuncia e o `title`
 * mostra ao passar o mouse. É por ele que esta spec compara.
 *
 * O que esta spec afirma, e a régua de cada afirmação:
 *
 *   1. O número do menu é o MESMO da tela que ele resume: a lista de Casos
 *      (itens "Aguardando você") e a aba Fila do Inbox. Um contador que diverge
 *      da tela manda a pessoa procurar trabalho que não existe.
 *   2. O número ACOMPANHA o estado: um caso a mais e ele sobe; o caso fechado e
 *      ele desce. Uma conversa a menos na fila e ele desce.
 *   3. Zero não desenha nada.
 *   4. O selo mora DENTRO do item do grupo e não muda a altura dele (a altura é
 *      a do vizinho sem selo), medido por `getBoundingClientRect`, nunca a olho.
 *
 * Que o trilho inteiro cabe na dobra de um notebook é o `navegacao.spec.ts`
 * que mede.
 *
 * Semeia o PRÓPRIO estado pelo service role (canal, contato, conversa escalada
 * e caso) e apaga tudo no fim: a organização de teste é compartilhada, e uma
 * spec que dependesse do caso da `seed-e2e-escalacao` passaria ou falharia
 * conforme a ordem das vizinhas que o respondem.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";
import { expect, test, type Locator, type Page } from "./helpers/test";

const env = carregarEnvLocal();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const EVIDENCIA = path.join(process.cwd(), "evidence", "contadores-no-menu");
const ESPERA = 60_000;

/** Nomes próprios e improváveis: a organização de teste é compartilhada. */
const CONTATO = "Quirino Contador-do-Menu";
const TITULO_DO_CASO = "Contador do menu — caso de teste";
const SESSAO = "aaaaaaaa-e2e0-4000-8000-00000000ab21";

let orgId = "";
let conversaId = "";
let casoId = "";

async function limpar(): Promise<void> {
  if (!orgId) return;
  await admin.from("agent_cases").delete().eq("organization_id", orgId).eq("title", TITULO_DO_CASO);
  const { data } = await admin
    .from("contacts")
    .select("id")
    .eq("organization_id", orgId)
    .eq("display_name", CONTATO);
  for (const c of data ?? []) {
    const id = (c as { id: string }).id;
    await admin.from("conversations").delete().eq("organization_id", orgId).eq("contact_id", id);
    await admin.from("contacts").delete().eq("organization_id", orgId).eq("id", id);
  }
  await admin.from("channel_sessions").delete().eq("organization_id", orgId).eq("id", SESSAO);
}

async function semear(): Promise<void> {
  await limpar();
  const { error: eSess } = await admin.from("channel_sessions").insert({
    id: SESSAO,
    organization_id: orgId,
    waha_session_name: `contadores-do-menu-${Date.now()}`,
    webhook_secret_encrypted: "\\x00",
    status: "WORKING",
  });
  if (eSess) throw new Error(`fixture de canal falhou: ${eSess.message}`);

  const { data: ct, error: eCt } = await admin
    .from("contacts")
    .insert({ organization_id: orgId, display_name: CONTATO })
    .select("id")
    .single();
  if (eCt) throw new Error(`fixture de contato falhou: ${eCt.message}`);

  // Escalada: o silêncio sem fim e ninguém dono é o que põe a conversa
  // esperando uma PESSOA — a Fila (`comandosDaFila`), com ou sem automático.
  const agora = new Date().toISOString();
  const { data: conv, error: eConv } = await admin
    .from("conversations")
    .insert({
      organization_id: orgId,
      contact_id: (ct as { id: string }).id,
      channel_session_id: SESSAO,
      status: "open",
      assigned_to_user_id: null,
      bot_silenced_until: "infinity",
      last_inbound_at: agora,
      last_message_at: agora,
      last_message_preview: "mensagem de teste",
    })
    .select("id")
    .single();
  if (eConv) throw new Error(`fixture de conversa falhou: ${eConv.message}`);
  conversaId = (conv as { id: string }).id;
}

async function abrirCaso(): Promise<void> {
  const { data, error } = await admin
    .from("agent_cases")
    .insert({
      organization_id: orgId,
      conversation_id: conversaId,
      status: "awaiting_human",
      title: TITULO_DO_CASO,
      summary: "O cliente pergunta o prazo de entrega.",
      blocker: "A IA não sabe a transportadora do pedido.",
    })
    .select("id")
    .single();
  if (error) throw new Error(`fixture de caso falhou: ${error.message}`);
  casoId = (data as { id: string }).id;
}

const trilho = (page: Page) => page.getByRole("navigation", { name: "Menu principal" });

/**
 * O link de um grupo no trilho, pelo nome. Por PREFIXO: o selo tem
 * `aria-label` e pode entrar no nome acessível do link. E pelo nome, não pelo
 * `href`: o grupo leva à primeira tela que a pessoa vê, e isso muda com papel
 * e módulos.
 */
const grupoNoTrilho = (page: Page, rotulo: string): Locator =>
  trilho(page).getByRole("link", { name: new RegExp(`^${rotulo}(\\s|$)`) });

const rotuloDeCasos = (n: number) => (n === 1 ? "1 caso esperando você" : `${n} casos esperando você`);
const rotuloDaFila = (n: number) =>
  n === 1 ? "1 conversa esperando uma pessoa" : `${n} conversas esperando uma pessoa`;

async function captura(page: Page, nome: string): Promise<void> {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  // Captura da JANELA: `fullPage` mente sobre a posição do menu, que é fixo.
  await page.screenshot({ path: path.join(EVIDENCIA, `${nome}.png`) });
}

/** Quantos itens da lista de Casos (abertos) esperam uma pessoa. */
async function casosEsperandoNaTela(page: Page): Promise<number> {
  // Base E: a situação é a COLUNA do quadro, não mais um selo em cada cartão.
  return page.locator('[data-coluna="voce"]').getByTestId("case-item").count();
}

/**
 * Abre a lista de Casos e espera o caso semeado aparecer (ou sumir). Recarrega
 * até três vezes: sob carga, o serviço de autenticação engasga e a lista volta
 * vazia — o mesmo motivo, medido, de `conversa-do-caso.spec.ts`.
 */
async function abrirCasos(page: Page, casoVisivel: boolean): Promise<void> {
  let ultimo = "";
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    await page.goto("/app/ai/cases");
    try {
      // O quadro marca `data-carregado="sim"` com as duas consultas prontas —
      // antes disso, contar itens mediria o esqueleto.
      await expect(page.getByTestId("case-list")).toHaveAttribute("data-carregado", "sim", { timeout: 20_000 });
      // Só as colunas de casos ABERTOS: o caso concluído continua na tela, na
      // coluna "Concluídos", e não é dele que este contador fala.
      const alvo = page
        .locator('[data-coluna="voce"], [data-coluna="cliente"]')
        .getByTestId("case-item")
        .filter({ hasText: TITULO_DO_CASO });
      await expect(alvo).toHaveCount(casoVisivel ? 1 : 0, { timeout: 20_000 });
      return;
    } catch (erro) {
      ultimo = erro instanceof Error ? erro.message : String(erro);
    }
  }
  throw new Error(`a lista de Casos não chegou ao estado esperado em 3 tentativas — ${ultimo}`);
}

function gravarMedidas(nome: string, medidas: Record<string, unknown>): void {
  fs.mkdirSync(EVIDENCIA, { recursive: true });
  fs.writeFileSync(path.join(EVIDENCIA, `${nome}.json`), `${JSON.stringify(medidas, null, 2)}\n`);
}

/**
 * A folga do trilho em 1280×900: distância entre o fim do último link (Ajustes,
 * no pé) e o fim da `<nav>`. Negativa quer dizer grupo cortado. Informativa:
 * quem REPROVA grupo fora da dobra é `navegacao.spec.ts`.
 */
async function folgaDoTrilho(page: Page): Promise<number> {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Menu principal"]')!;
    const fimDosLinks = Math.max(...[...nav.querySelectorAll("a")].map((a) => a.getBoundingClientRect().bottom));
    return Math.round(nav.getBoundingClientRect().bottom - fimDosLinks);
  });
}

/**
 * Medida por ferramenta: o selo dentro do item do grupo, sem mudar a altura
 * dele. O vizinho é Início, que não tem selo.
 */
async function medirSelo(item: Locator, selo: Locator, vizinho: Locator) {
  const [l, s, o] = await Promise.all([item.boundingBox(), selo.boundingBox(), vizinho.boundingBox()]);
  if (!l || !s || !o) throw new Error("item, selo ou vizinho sem caixa na tela");
  return {
    dentro: s.x >= l.x && s.x + s.width <= l.x + l.width + 0.5 && s.y >= l.y && s.y + s.height <= l.y + l.height + 0.5,
    alturaDoItem: Math.round(l.height),
    alturaDoVizinho: Math.round(o.height),
    fundo: await selo.evaluate((e) => getComputedStyle(e).backgroundColor),
  };
}

test.describe("contadores do menu", () => {
  test.describe.configure({ mode: "serial", timeout: 240_000 });

  test.beforeAll(async () => {
    orgId = (lerCreds() as unknown as { org_id: string }).org_id;
    await semear();
  });

  test.afterAll(async () => {
    await limpar();
  });

  test("o grupo IA mostra quantos casos esperam uma pessoa: o mesmo número da tela, e acompanha o caso", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginComoAdmin(page, lerCreds());

    // Antes do caso: o número (se houver) é o da lista.
    await abrirCasos(page, false);
    const antes = await casosEsperandoNaTela(page);
    const grupoIa = grupoNoTrilho(page, "IA");
    const seloDeCasos = grupoIa.getByTestId("contador-de-casos");
    if (antes === 0) await expect(seloDeCasos, "zero não desenha nada").toHaveCount(0);
    else await expect(seloDeCasos).toHaveAttribute("aria-label", rotuloDeCasos(antes), { timeout: ESPERA });

    // A IA abre um caso esperando uma pessoa: o número sobe, e continua sendo o
    // da lista.
    await abrirCaso();
    await abrirCasos(page, true);
    const comOCaso = await casosEsperandoNaTela(page);
    expect(comOCaso, "o caso semeado entra na lista como esperando uma pessoa").toBe(antes + 1);
    await expect(seloDeCasos).toHaveAttribute("aria-label", rotuloDeCasos(comOCaso), { timeout: ESPERA });

    const m = await medirSelo(grupoIa, seloDeCasos, grupoNoTrilho(page, "Início"));
    expect(m.dentro, "o selo precisa morar dentro do item do grupo IA").toBe(true);
    expect(m.alturaDoItem, "o selo não pode mudar a altura do item").toBe(m.alturaDoVizinho);
    expect(m.fundo, "o selo precisa ter fundo próprio para ser lido").not.toBe("rgba(0, 0, 0, 0)");
    await captura(page, "01-casos-com-contador");
    gravarMedidas("medidas-casos", {
      viewport: "1280x900",
      casos_esperando_antes: antes,
      casos_esperando_com_o_caso: comOCaso,
      selo: m,
      folga_do_trilho_px: await folgaDoTrilho(page),
    });

    // O caso fecha: o número desce junto com a lista.
    const { error } = await admin
      .from("agent_cases")
      .update({ status: "resolved", closed_at: new Date().toISOString() })
      .eq("organization_id", orgId)
      .eq("id", casoId);
    if (error) throw new Error(`fechar o caso falhou: ${error.message}`);
    await abrirCasos(page, false);
    const depois = await casosEsperandoNaTela(page);
    expect(depois).toBe(antes);
    if (depois === 0) await expect(seloDeCasos, "zero não desenha nada").toHaveCount(0, { timeout: ESPERA });
    else await expect(seloDeCasos).toHaveAttribute("aria-label", rotuloDeCasos(depois), { timeout: ESPERA });
    await captura(page, "02-casos-depois-de-fechar");
  });

  test("o grupo Conversas mostra quantas conversas esperam uma pessoa: o mesmo número da aba Fila", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginComoAdmin(page, lerCreds());

    await page.goto("/app/inbox");
    await expect(page.getByText(CONTATO).first()).toBeVisible({ timeout: ESPERA });

    // O número da aba Fila entra no nome acessível ("Fila 3"); sem número, a aba
    // é só "Fila".
    const abaFila = page.getByRole("tab", { name: /^Fila/ }).first();
    await expect(abaFila).toHaveText(/^Fila\s*\d+$/, { timeout: ESPERA });
    const naAba = Number((await abaFila.textContent())!.replace(/\D/g, ""));
    expect(naAba, "a conversa escalada semeada está na Fila").toBeGreaterThan(0);

    // Conversas reúne Inbox e Chat da equipe; o selo do grupo é o da Fila
    // (`ContadorDoGrupo` dá precedência a ele sobre o do chat).
    const grupoConversas = grupoNoTrilho(page, "Conversas");
    const seloDaFila = grupoConversas.getByTestId("contador-da-fila");
    await expect(seloDaFila).toHaveAttribute("aria-label", rotuloDaFila(naAba), { timeout: ESPERA });

    const m = await medirSelo(grupoConversas, seloDaFila, grupoNoTrilho(page, "Início"));
    expect(m.dentro, "o selo precisa morar dentro do item do grupo Conversas").toBe(true);
    expect(m.alturaDoItem, "o selo não pode mudar a altura do item").toBe(m.alturaDoVizinho);
    await captura(page, "03-inbox-com-contador-da-fila");
    gravarMedidas("medidas-fila", { viewport: "1280x900", fila_na_aba: naAba, selo: m });

    // A conversa semeada deixa de existir: o número desce, igual à aba.
    const { error } = await admin
      .from("conversations")
      .delete()
      .eq("organization_id", orgId)
      .eq("id", conversaId);
    if (error) throw new Error(`tirar a conversa da fila falhou: ${error.message}`);

    await page.reload();
    await expect(abaFila).toBeVisible({ timeout: ESPERA });
    const depois = naAba - 1;
    if (depois === 0) {
      await expect(abaFila).toHaveText(/^Fila$/, { timeout: ESPERA });
      await expect(seloDaFila, "zero não desenha nada").toHaveCount(0, { timeout: ESPERA });
    } else {
      await expect(abaFila).toHaveText(new RegExp(`^Fila\\s*${depois}$`), { timeout: ESPERA });
      await expect(seloDaFila).toHaveAttribute("aria-label", rotuloDaFila(depois), { timeout: ESPERA });
    }
    await captura(page, "04-inbox-depois-de-sair-da-fila");
  });
});
