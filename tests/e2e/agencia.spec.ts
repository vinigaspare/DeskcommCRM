/**
 * A AGÊNCIA (Nautilus 6.10), pela tela.
 *
 * O que esta spec afirma:
 *
 *   1. A tela existe e explica a quem não é agência que quem marca é o dono da
 *      plataforma, em vez de mostrar um painel vazio ou um erro.
 *   2. Nada passa da largura da tela no celular (medido, nunca a olho).
 *   3. O atendente não abre a tela.
 *
 * Não cria empresa: no CI a organização de teste não é agência, e criar
 * empresa pede a marca do dono da plataforma. A criação, a cópia do modelo, o
 * entrar e o remover são provados à parte, no banco de teste, e apagados pelo id.
 */
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";
import { expect, test } from "./helpers/test";

test.describe("Agência", () => {
  test("empresa que não é agência lê quem marca; nada estoura no celular", async ({ page }) => {
    await loginComoAdmin(page, lerCreds());
    await page.goto("/app/agencia");
    // Base E: o nome da tela é a aba da casca; a página guarda o título para leitor de tela.
    await expect(page.getByRole("heading", { name: "Agência", exact: true })).toBeAttached();
    await expect(page.getByText("Esta empresa não é uma agência.")).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(estouro).toBe(0);
  });

  test("atendente não abre a tela", async ({ page }) => {
    const creds = lerCreds();
    const agente = creds.users.agent;
    test.skip(!agente?.email, "sem `agent` no .e2e-creds.json");
    await page.goto("/login");
    await page.locator("#email").fill(agente!.email);
    await page.locator("#password").fill(creds.password);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(/\/app\//, { timeout: 30_000 });
    await page.goto("/app/agencia");
    await expect(page).toHaveURL(/\/403/);
  });
});
