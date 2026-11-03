/**
 * A tradução das falhas do Google Ads para resposta HTTP (Nautilus 6.9).
 *
 * Irmã de `../meta/_falha.ts`. Fica separada porque as causas são outras: o
 * Google tem o developer token da instalação e o escopo `adwords` da
 * autorização, que a Meta não tem. Os códigos comuns (sem conexão, cifra,
 * permissão, indisponível) são os MESMOS da Meta, para a mesma causa ter a
 * mesma frase nas duas telas.
 */
import { fail } from "@/lib/api/wrappers";
import type { FalhaDaApiGoogle } from "@/lib/plataformas-de-anuncio/google/api-google-ads";

/** 123-456-7890, como o Google mostra o Customer ID. */
export function formatarCustomerId(id: string): string {
  return /^\d{10}$/.test(id) ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id;
}

/** Cada falha do Google vira um código que a tela traduz na ação de quem lê. */
export function respostaDaFalhaGoogle(falha: FalhaDaApiGoogle, detalhe: string, requestId: string) {
  switch (falha) {
    case "sem_conexao":
      return fail("ads_sem_conexao", "Nenhuma conta do Google Ads conectada.", 422, { requestId });
    case "cifra_indisponivel":
      return fail(
        "ads_cifra_indisponivel",
        "A chave de criptografia da instalação não está disponível, então a autorização guardada não pode ser lida. Isso é configuração do servidor.",
        503,
        { requestId },
      );
    case "sem_developer_token":
      return fail("ads_google_sem_developer_token", detalhe, 422, { requestId });
    case "reconectar":
      return fail("ads_google_reconectar", detalhe, 422, { requestId });
    case "sem_permissao":
      return fail("ads_permissao_insuficiente", detalhe, 422, { requestId });
    case "recusado":
      return fail("ads_google_recusado", detalhe, 422, { requestId });
    case "transitorio":
      return fail(
        "upstream_unavailable",
        "Não consegui falar com o Google agora. Tente atualizar em instantes.",
        502,
        { requestId, details: detalhe },
      );
  }
}
