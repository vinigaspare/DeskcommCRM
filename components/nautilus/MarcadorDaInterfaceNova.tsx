/**
 * NAUTILUS: o marcador que liga o visual novo (`app/interface-nova.css`).
 *
 * O `/app/layout` o emite para a empresa com a chave. As telas públicas sem
 * empresa (login, cadastro, avisos de conta) o emitem sempre, por decisão do
 * Vinicius em 1/11/2026; a central de ajuda e o descadastro, só quando a empresa
 * deles tem a chave. Sem o marcador, a tela fica como era.
 */
import { ATRIBUTO_DA_INTERFACE_NOVA } from "@/lib/nautilus/interface-nova";

export function MarcadorDaInterfaceNova() {
  return <div {...{ [ATRIBUTO_DA_INTERFACE_NOVA]: "" }} hidden />;
}
