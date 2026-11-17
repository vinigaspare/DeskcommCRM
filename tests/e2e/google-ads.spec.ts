/**
 * A TELA DE GOOGLE ADS (Nautilus 6.9), pela tela.
 *
 * O que esta spec afirma:
 *
 *   1. A porta existe: a fileira de Anúncios (Meta, Google, Por campanha) leva
 *      da tela da Meta à do Google.
 *   2. Numa instalação fresca, sem as variáveis do Google Ads, a tela diz o que
 *      falta pelo nome em vez de mostrar uma tabela vazia ou um erro.
 *   3. Nada passa da largura da tela no celular (medido, nunca a olho).
 *   4. O atendente não abre a tela.
 *
 * Não lê campanha: o CI não tem conta do Google Ads. A leitura com dado real
 * é provada à parte, com a conta que o dono do produto autorizar.
 */
import { lerCreds, loginComoAdmin } from "./helpers/login-admin";
import { expect, test } from "./helpers/test";

test.describe("Google Ads", () => {
  test("gerente chega pela tela de Meta Ads e lê o que falta; nada estoura no celular", async ({ page }) => {
    await loginComoAdmin(page, lerCreds());
    await page.goto("/app/ads/meta");
    const fileira = page.getByTestId("fileira-de-anuncios");
    await fileira.getByRole("link", { name: "Google", exact: true }).click();
    await page.waitForURL(/\/app\/ads\/google/);
    // Base E: o `<h1>` é "Resultados", da casca. O nome da tela é um `<h2>` só
    // para leitor de tela, e a fileira marca a tela aberta.
    await expect(page.getByRole("heading", { level: 2, name: "Anúncios do Google" })).toBeAttached();
    await expect(fileira.getByRole("link", { name: "Google", exact: true })).toHaveAttribute("aria-current", "page");

    // Instalação sem as três variáveis: a frase da instalação. Com elas e sem
    // conexão: o convite a conectar. Uma das duas tem de estar na tela.
    await expect(
      page.getByText(/Esta instalação ainda não lê o Google Ads\.|Nenhuma conta do Google Ads conectada\./),
    ).toBeVisible();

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

    await page.goto("/app/ads/google");
    await expect(page).toHaveURL(/\/403/);
  });
});
