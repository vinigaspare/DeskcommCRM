/**
 * Dica de que quem pediu a página é um CELULAR, lida dos cabeçalhos do pedido.
 *
 * Serve para a tela nascer no desenho certo e não trocar depois de montar. É
 * dica, não medida: o servidor não sabe a largura da janela. Quem a usa confere
 * no cliente e corrige quando ela errou.
 *
 * `Sec-CH-UA-Mobile` vem primeiro porque é o navegador dizendo; onde ele não
 * existe (Safari, Firefox) vale o `User-Agent`. Tablet fica de fora de propósito:
 * a tela dele é larga.
 */
export function pareceCelular(cabecalhos: { get(nome: string): string | null }): boolean {
  const dica = cabecalhos.get("sec-ch-ua-mobile");
  if (dica === "?1") return true;
  if (dica === "?0") return false;
  return /iPhone|iPod|Mobi/i.test(cabecalhos.get("user-agent") ?? "");
}
