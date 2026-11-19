import { expect, type Page } from "@playwright/test";

import { idiomaVisivelPorCodigo } from "../../../lib/i18n/registro";

/**
 * Troca o idioma da pessoa logada pela tela, como ela faria: Ajustes › Perfil,
 * campo Idioma, Salvar. Volta para a página em que estava.
 *
 * Até o lote 4 da revisão visual a troca era pelo seletor "PT" do topo. O dono
 * tirou o seletor (o desenho aprovado não o tem), e o Perfil virou a porta: ao
 * salvar um idioma diferente, o formulário recarrega a página inteira, pelo
 * mesmo motivo medido no seletor (o Router Cache guardava a casca no idioma
 * velho).
 *
 * Por que pela tela, e não `auth.admin.updateUserById` no banco: o `getUser`
 * mora no cache curto da autorização (#3696). Quem troca pelo produto passa por
 * `updateProfile`, que invalida o cache na hora; quem grava direto no banco com
 * a sessão aberta espera até 30 s, e a recarga seguinte ainda vinha no idioma
 * velho.
 *
 * A sonda do idioma em vigor é o `lang` do `<html>`, que o `IdiomaProvider`
 * acompanha. O carimbo no `window` some só com a recarga: é ela que se espera.
 */
export async function trocarIdiomaPelaTela(page: Page, codigo: "pt-BR" | "es"): Promise<void> {
  const html = page.locator("html");
  // O servidor manda `lang="pt-BR"` fixo e o provider só corrige depois de
  // hidratar: ler antes disso acusaria português numa conta em espanhol.
  await page.waitForLoadState("networkidle", { timeout: 60_000 });
  if ((await html.getAttribute("lang")) === codigo) return;

  const voltarPara = page.url();
  await page.goto("/app/settings/profile");
  const campo = page.locator("#locale");
  await expect(campo).toBeVisible({ timeout: 60_000 });
  await campo.click();
  // O campo mostra o nome nativo do registro, o mesmo que a tela usa.
  const nome = idiomaVisivelPorCodigo(codigo).nomeNativo;
  await page.getByRole("option", { name: nome, exact: true }).click();

  await page.evaluate(() => {
    (window as unknown as { __antesDaTroca?: boolean }).__antesDaTroca = true;
  });
  // O salvar mora no cabeçalho da casca e se liga ao formulário pelo `form`.
  // Pelo atributo, e não pelo rótulo, porque o rótulo está no idioma antigo.
  await page.locator('button[form="form-do-perfil"]').click();
  await page.waitForFunction(
    () => !(window as unknown as { __antesDaTroca?: boolean }).__antesDaTroca,
    undefined,
    { timeout: 60_000 },
  );
  await page.waitForLoadState("networkidle", { timeout: 60_000 });
  await expect(html).toHaveAttribute("lang", codigo);

  if (!voltarPara.includes("/app/settings/profile")) {
    await page.goto(voltarPara);
    await page.waitForLoadState("networkidle", { timeout: 60_000 });
    await expect(html).toHaveAttribute("lang", codigo);
  }
}
