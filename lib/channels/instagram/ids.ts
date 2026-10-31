/**
 * NAUTILUS: os identificadores do Instagram no CRM. Módulo sem dependência de
 * propósito: o adaptador (carregado pelo registro de canais) e a entrada (que
 * puxa `pos-entrada`, que puxa o registro) usam os dois, e importar um do
 * outro fecharia um ciclo.
 */

/** O `external_id` da mensagem: o `mid` da Meta, o mesmo no envio e no eco. */
export function idExternoDoInstagram(mid: string): string {
  return `instagram:${mid}`;
}

/** A chave do contato: a mesma pessoa tem um id diferente para cada conta. */
export function identidadeDoContato(contaId: string, igsid: string): string {
  return `instagram:${contaId}:${igsid}`;
}
