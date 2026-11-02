import type { Page } from "@playwright/test";

/**
 * Abre a fileira de ações do topo da conversa ou da ficha do contato.
 *
 * Desde a repaginação (Etapa 6) o topo mostra só a ação principal (Assumir,
 * Reabrir, Editar) e recolhe o resto atrás de "Mais ações": o CSS esconde
 * Transferir, Liberar, Fechar, Arquivar, Devolver ao automático e afins. No
 * passo 2.2 do pós-virada isso deixou de depender da chave da empresa, e as
 * specs que clicam nessas ações passam por aqui primeiro. Com a fileira já
 * aberta, não faz nada.
 */
export async function abrirMaisAcoes(page: Page): Promise<void> {
  const botao = page.locator("[data-mais-acoes]").first();
  await botao.waitFor({ state: "visible", timeout: 30_000 });
  if ((await botao.getAttribute("aria-expanded")) !== "true") await botao.click();
}
