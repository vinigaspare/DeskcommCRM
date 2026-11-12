/**
 * O que o erro do GoTrue no login quer dizer, para quem decide o débito.
 *
 * O contador de falhas da conta (`registrarFalhaDeLogin`) existe para a senha
 * errada. Antes desta classificação, QUALQUER erro do provedor caía nele e a
 * tela respondia "Email ou senha incorretos": o GoTrue fora do ar ou devolvendo
 * 429 gastava o orçamento de bloqueio da dona da conta, que digitara a senha
 * certa, e o aviso mandava conferir a senha.
 *
 * - `credencial_recusada`: o provedor olhou a credencial e disse não. Só este
 *   debita a conta. O GoTrue atual manda `code: "invalid_credentials"` com 400;
 *   o antigo manda só o 400, sem código, e conta igual.
 * - `outra_recusa`: 4xx com outro código (e-mail não confirmado, usuário
 *   banido). A tela segue dizendo "email ou senha incorretos", sem débito: não é
 *   um chute de senha.
 * - `limite_do_provedor`: 429 do GoTrue. Volta como `rate_limited`, sem débito.
 * - `provedor_fora`: 5xx, erro de rede (status 0 ou ausente) ou falha
 *   retentável do auth-js. Volta como `provider_unavailable`, sem débito.
 */
export type ClasseDoErroDeLogin =
  | "credencial_recusada"
  | "outra_recusa"
  | "limite_do_provedor"
  | "provedor_fora";

interface ErroDoProvedor {
  status?: number | null;
  code?: string | null;
  name?: string | null;
}

export function classificarErroDeLogin(erro: ErroDoProvedor | null | undefined): ClasseDoErroDeLogin {
  if (!erro) return "provedor_fora";
  const status = typeof erro.status === "number" ? erro.status : 0;
  if (erro.name === "AuthRetryableFetchError" || status === 0 || status >= 500) return "provedor_fora";
  if (status === 429) return "limite_do_provedor";
  if (erro.code === "invalid_credentials") return "credencial_recusada";
  if (status === 400 && !erro.code) return "credencial_recusada";
  if (status >= 400 && status < 500) return "outra_recusa";
  return "provedor_fora";
}
