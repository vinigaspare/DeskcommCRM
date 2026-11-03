/**
 * NAUTILUS 6.7, PELA TELA: o token pessoal do MCP e a configuração guiada.
 *
 * 1. Configuração guiada lista os 10 itens, cada um com a tela que resolve.
 * 2. O admin cria o token pessoal pela tela, o segredo aparece uma vez com o
 *    comando pronto, o servidor MCP responde a ele só com as ferramentas de uso,
 *    e a API REST o recusa.
 * 3. Revogado pela tela, o mesmo token para na hora.
 *
 * O token criado é revogado e apagado pelo id no fim (organização compartilhada).
 */
import { createClient } from "@supabase/supabase-js";

import { carregarEnvLocal } from "../../scripts/lib/env-de-teste";
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";
import { expect, test } from "./helpers/test";

const env = carregarEnvLocal();
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const NOME = `E2E MCP ${Date.now()}`;

async function chamarMcp(baseURL: string, segredo: string, metodo: string) {
  return fetch(`${baseURL}/api/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${segredo}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: metodo, params: {} }),
  });
}

test.describe("Assistente externo (MCP) e configuração guiada", () => {
  // Dois logins com verificação em duas etapas: o segundo espera a janela TOTP.
  test.describe.configure({ timeout: 90_000 });
  test.afterAll(async () => {
    await admin.from("api_tokens").delete().eq("name", NOME);
  });

  test("configuração guiada mostra os 10 itens com o link de cada um", async ({ page }) => {
    await loginComoAdmin(page, lerCreds());
    await page.goto("/app/settings/configuracao-guiada");
    const itens = page.locator("[data-configuracao-guiada] li");
    await expect(itens).toHaveCount(10);
    await expect(itens.first().locator("a")).toHaveAttribute("href", "/app/connections");
  });

  test("token pessoal: criado pela tela, só as ferramentas de uso, recusado na REST e depois de revogado", async ({ page, baseURL }) => {
    await loginComoAdmin(page, lerCreds());
    await page.goto("/app/settings/assistente-externo");
    const cartao = page.locator('[data-cartao-mcp="uso"]');
    await cartao.getByRole("button", { name: "Criar token" }).click();
    await expect(cartao.getByRole("alert")).toBeVisible(); // nome vazio: erro embaixo do campo
    await cartao.locator("input").fill(NOME);
    await cartao.getByRole("button", { name: "Criar token" }).click();
    const segredo = (await cartao.locator("[data-segredo-novo] code").first().innerText()).trim();
    expect(segredo).toMatch(/^dsk_[0-9a-f]{8}_/);
    await expect(cartao.locator("[data-segredo-novo]")).toContainText("claude mcp add --transport http nautilus");

    const lista = await chamarMcp(baseURL!, segredo, "tools/list");
    const texto = await lista.text();
    expect(texto).toContain("crm_relatorio_da_equipe");
    expect(texto).not.toContain("crm_criar_funil");
    expect(texto).not.toContain("crm_send_whatsapp_message");

    const rest = await fetch(`${baseURL}/api/v1/contacts`, { headers: { Authorization: `Bearer ${segredo}` } });
    expect(rest.status).toBe(401);

    await cartao.getByRole("button", { name: "Já copiei" }).click();
    await page.locator('[data-tokens="uso"] li').filter({ hasText: NOME }).getByRole("button", { name: "Revogar" }).click();
    await expect(page.locator('[data-tokens="uso"] li').filter({ hasText: NOME })).toHaveCount(0);
    const depois = await chamarMcp(baseURL!, segredo, "tools/list");
    expect(depois.status).toBe(401);
  });
});
