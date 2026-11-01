/**
 * NAUTILUS: A CHAVE DA INTERFACE NOVA (Etapa 2 da repaginação).
 *
 * A repaginação liga empresa por empresa. A escolha mora em
 * `organizations.settings.interface_nova` e só vale `true` literal: qualquer
 * outro valor (ausente, string, objeto) deixa a empresa na interface de hoje,
 * byte a byte. O `/app/layout` emite o marcador `[data-interface-nova]` quando
 * a chave está ligada, e `app/interface-nova.css` só casa com ele.
 */
export const ATRIBUTO_DA_INTERFACE_NOVA = "data-interface-nova" as const;

export function interfaceNovaLigada(settings: unknown): boolean {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return false;
  return (settings as { interface_nova?: unknown }).interface_nova === true;
}

/**
 * Empresa nova nasce na interface nova (passo 1.1 do pós-virada). Todo caminho
 * que cria organização passa os `settings` por aqui: cadastro, provisionamento
 * externo, painel do dono (`lib/nautilus/empresa-nova.ts`) e instalação.
 */
export function comInterfaceNova<T extends Record<string, unknown>>(
  settings?: T,
): T & { interface_nova: true } {
  return { ...(settings ?? ({} as T)), interface_nova: true };
}
