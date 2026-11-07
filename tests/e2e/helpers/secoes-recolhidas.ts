import type { Page } from "@playwright/test";

/**
 * Abre o "Avançado" dos dois índices da interface nova.
 *
 * Desde as Etapas 9 e 11, Configurações e o hub de IA guardam as telas menos
 * usadas num grupo recolhido. O link existe no HTML, mas fica escondido até a
 * pessoa abrir o grupo, e é esse toque que as specs precisam fazer antes.
 */
export async function abrirAvancadoDosAjustes(page: Page): Promise<void> {
  await page.locator('[data-grupo-de-ajustes="avancado"] > summary').click();
}

export async function abrirAvancadoDoHub(page: Page): Promise<void> {
  await page.locator("details[data-secao-recolhida] > summary").click();
}
