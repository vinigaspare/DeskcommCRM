/**
 * REVISAR O QUE O AGENTE APRENDE COM CONVERSAS, PELA TELA (migration 9974).
 *
 * O trecho de conversa entra no acervo pendente: o anonimizador não reconhece
 * todo nome, e o acervo é lido pela IA ao atender outros clientes. A gestão lê
 * o trecho como vai ficar e aprova ou descarta.
 *
 * O que esta spec prova, como a pessoa vive:
 *
 *  1. o acervo avisa que há trechos esperando revisão e leva até a fila;
 *  2. a fila mostra o texto anonimizado, com o nome que passou à vista;
 *  3. aprovar tira o trecho da fila e o deixa `approved` no banco;
 *  4. descartar tira o trecho da fila e do acervo.
 *
 * Os trechos são semeados direto no banco local, com vetor fixo: a spec mede a
 * tela de revisão, não o lote de conversas (que tem teste próprio em
 * `tests/unit/kb-conversas-revisao-antes-de-entrar.test.ts`) nem o embedding.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";

import { expect, test, type BrowserContext, type Page } from "./helpers/test";
import { lerCreds, loginComoAdmin, type CredsE2E } from "./helpers/login-admin";
import { carregarEnvLocal, destinoEhLocal } from "../../scripts/lib/env-de-teste";

const env = carregarEnvLocal();
const URL_SUPABASE = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const admin = createClient(URL_SUPABASE, env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
  auth: { autoRefreshToken: false, persistSession: false },
});

const MARCA = `E2E revisão ${Date.now()}`;
const TEXTO_APROVAR = `Cliente: Oi, aqui é a [NOME] Albuquerque, queria trocar o tamanho (${MARCA} A)`;
const TEXTO_DESCARTAR = `Cliente: Meu sobrenome é Vasconcellos, anota aí (${MARCA} B)`;
const VETOR = `[${new Array(1536).fill(0.01).join(",")}]`;

let creds: CredsE2E = lerCreds();
let contexto: BrowserContext;
let page: Page;
let trechoAprovar = "";
let trechoDescartar = "";

function orgDoSeed(): string {
  const bruto = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), ".e2e-creds.json"), "utf8"),
  ) as { org_id?: string };
  if (!bruto.org_id)
    throw new Error("`.e2e-creds.json` sem org_id: rode `scripts/seed-e2e-credentials.ts`");
  return bruto.org_id;
}

async function semearPendentes(orgId: string): Promise<void> {
  console.info(`[acervo-revisao] escrevendo em ${URL_SUPABASE}`);
  if (!destinoEhLocal(URL_SUPABASE)) {
    throw new Error(
      `RECUSADO: ${URL_SUPABASE} não é loopback; esta spec não escreve fora do local.`,
    );
  }
  const { data: fonte, error: e1 } = await admin
    .from("ai_knowledge_sources")
    .insert({
      organization_id: orgId,
      source_type: "conversas",
      name: MARCA,
      status: "ready",
      is_active: true,
      source_metadata: { origem: "e2e" },
    } as never)
    .select("id")
    .single();
  if (e1 || !fonte) throw new Error(`fonte: ${e1?.message}`);
  const fonteId = (fonte as { id: string }).id;

  const { data: versao, error: e2 } = await admin
    .from("ai_knowledge_versions")
    .insert({
      organization_id: orgId,
      knowledge_source_id: fonteId,
      version_number: 1,
      status: "ready",
      is_active: true,
      embedding_model: "text-embedding-3-small",
      embedding_dims: 1536,
    } as never)
    .select("id")
    .single();
  if (e2 || !versao) throw new Error(`versão: ${e2?.message}`);
  const versaoId = (versao as { id: string }).id;

  const { error: e3 } = await admin
    .from("ai_knowledge_sources")
    .update({ active_kb_version_id: versaoId } as never)
    .eq("id", fonteId);
  if (e3) throw new Error(`ponteiro: ${e3.message}`);

  const { data: trechos, error: e4 } = await admin
    .from("ai_chunks")
    .insert(
      [TEXTO_APROVAR, TEXTO_DESCARTAR].map((content, i) => ({
        organization_id: orgId,
        knowledge_source_id: fonteId,
        kb_version_id: versaoId,
        position: i,
        content,
        content_hash: `${MARCA}-${i}`,
        token_count: 20,
        embedding: VETOR,
        review_status: "pending",
        metadata: { source_type: "conversas" },
      })) as never,
    )
    .select("id, content");
  if (e4 || !trechos) throw new Error(`trechos: ${e4?.message}`);
  for (const t of trechos as Array<{ id: string; content: string }>) {
    if (t.content === TEXTO_APROVAR) trechoAprovar = t.id;
    else trechoDescartar = t.id;
  }
}

test.describe("revisão do acervo: conversa só ensina depois que alguém lê", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async ({ browser }) => {
    await semearPendentes(orgDoSeed());
    contexto = await browser.newContext();
    page = await contexto.newPage();
    creds = (await loginComoAdmin(page, creds)) as CredsE2E;
  });

  test.afterAll(async () => {
    await contexto?.close();
  });

  test("o acervo avisa e leva até a fila", async () => {
    await page.goto("/app/ai/knowledge/sources");
    const aviso = page.getByTestId("acervo-revisao-pendente");
    await expect(aviso).toBeVisible();
    await aviso.getByRole("link").click();
    await expect(page).toHaveURL(/\/app\/ai\/knowledge\/revisao$/);
  });

  test("a fila mostra o texto como vai ficar, com o nome que passou", async () => {
    await expect(page.getByTestId(`revisao-texto-${trechoAprovar}`)).toHaveText(TEXTO_APROVAR);
    await expect(page.getByTestId(`revisao-texto-${trechoDescartar}`)).toHaveText(TEXTO_DESCARTAR);
  });

  test("aprovar tira da fila e vale para a busca", async () => {
    await page.getByTestId(`revisao-aprovar-${trechoAprovar}`).click();
    await expect(page.getByTestId(`revisao-trecho-${trechoAprovar}`)).toHaveCount(0);
    const { data } = await admin
      .from("ai_chunks")
      .select("review_status")
      .eq("id", trechoAprovar)
      .maybeSingle();
    expect((data as { review_status: string } | null)?.review_status).toBe("approved");
  });

  test("descartar tira da fila e do acervo", async () => {
    await page.getByTestId(`revisao-descartar-${trechoDescartar}`).click();
    await expect(page.getByTestId(`revisao-trecho-${trechoDescartar}`)).toHaveCount(0);
    const { data } = await admin
      .from("ai_chunks")
      .select("id")
      .eq("id", trechoDescartar)
      .maybeSingle();
    expect(data).toBeNull();
  });
});
