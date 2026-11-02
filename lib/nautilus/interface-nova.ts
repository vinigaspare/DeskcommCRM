/**
 * NAUTILUS: A CHAVE `interface_nova` (Etapa 2 da repaginação).
 *
 * A repaginação ligou empresa por empresa pela chave
 * `organizations.settings.interface_nova`. No passo 2.2 do pós-virada (01/11/2026)
 * a interface antiga saiu e nenhuma tela lê mais a chave: todas abrem na nova.
 *
 * A chave continua sendo gravada em empresa nova, e a coluna e o
 * `scripts/nautilus/virada.mjs` continuam no lugar, porque o plano manda tirar os
 * dois só depois de uma semana sem uso (pendência registrada para 08/11/2026 na
 * nota "Nautilus CRM - Plano do Pós-Virada"). Quando sair, sai esta função e o
 * teste de `lib/nautilus/empresa-nova.test.ts` que a cobra.
 */

/**
 * Empresa nova nasce com a chave (passo 1.1 do pós-virada). Todo caminho que
 * cria organização passa os `settings` por aqui: cadastro, provisionamento
 * externo, painel do dono (`lib/nautilus/empresa-nova.ts`) e instalação.
 */
export function comInterfaceNova<T extends Record<string, unknown>>(
  settings?: T,
): T & { interface_nova: true } {
  return { ...(settings ?? ({} as T)), interface_nova: true };
}
