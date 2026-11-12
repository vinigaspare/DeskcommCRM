/**
 * O formulário veio de outro site?
 *
 * O botão "Continuar" de `/login/continuar` é um POST do próprio app para
 * `/auth/confirm`, e é ele que troca o `token_hash` por uma sessão. Um POST
 * montado por outra página faria o navegador de quem a visita entrar na conta
 * dona do token. A pergunta aqui é só de onde veio o pedido:
 *
 * - `Sec-Fetch-Site` presente e diferente de `same-origin`: outro site.
 * - `Origin` presente e diferente da origem de `NEXT_PUBLIC_APP_URL`: outro site.
 *   A tela de confirmação é sempre servida nessa origem (o GET de
 *   `/auth/confirm` redireciona para ela), então o botão legítimo casa.
 * - Nenhum dos dois cabeçalhos: navegador antigo ou app de e-mail embutido.
 *   Segue, como antes; a outra metade da proteção (não trocar a conta de quem
 *   já está conectado) não depende de cabeçalho.
 */
export function formularioDeOutraOrigem(cabecalhos: Headers, urlDoApp: string): boolean {
  const site = cabecalhos.get("sec-fetch-site");
  if (site !== null && site.trim().toLowerCase() !== "same-origin") return true;

  const origem = cabecalhos.get("origin");
  if (origem === null) return false;
  let esperada: string;
  try {
    esperada = new URL(urlDoApp).origin;
  } catch {
    // Sem a origem do app não há com o que comparar: recusar é o lado seguro,
    // e só acontece com `NEXT_PUBLIC_APP_URL` inválida (o env já a valida).
    return true;
  }
  return origem.trim() !== esperada;
}
