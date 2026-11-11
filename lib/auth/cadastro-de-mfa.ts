/**
 * A POLÍTICA DE CADASTRO NAS ROTAS: quem a política obriga a cadastrar a
 * verificação em duas etapas, passou da carência e ainda não cadastrou.
 *
 * Até aqui essa régua só existia no layout de `/app` (`requiresMfa`, que vira o
 * `MfaEnrollGate` de tela cheia). Layout não roda em rota de API, então quem a
 * empresa obrigava continuava chamando `/api/v1` com cookie como se a política
 * não existisse: a tela travava e a API, por trás dela, seguia aberta.
 *
 * ⚠️ ESTA PERGUNTA NÃO É `mfaEmDivida`, e não pode ser fundida a ela. As duas
 * são disjuntas por construção:
 *
 *   - `mfaEmDivida` (lib/auth/server.ts): quem TEM fator e não o provou nesta
 *     sessão. Não consulta a política, e o CLAUDE.md explica por quê: ligá-la à
 *     política faria o fator de quem o cadastrou por vontade própria ser
 *     ignorado.
 *   - `cadastroDeMfaEmDivida` (lib/auth/cadastro-de-mfa-na-sessao.ts): quem NÃO
 *     tem fator e a política obriga, já sem carência.
 *
 * Este arquivo guarda só o que é puro: o código, a mensagem e a resposta. A
 * leitura da sessão e da política mora em `cadastro-de-mfa-na-sessao.ts`.
 */
import { fail } from "@/lib/api/wrappers";
import { traduzir } from "@/lib/i18n/dicionario";
import type { Idioma } from "@/lib/i18n/idiomas";

/** O código da recusa. Próprio, e não `mfa_required`: a saída é outra tela. */
export const CODIGO_CADASTRO_DE_MFA = "mfa_enrollment_required";

/** Onde a pessoa cadastra o fator (o `MfaEnrollGate` também aparece em `/app`). */
export const CAMINHO_DO_CADASTRO_DE_MFA = "/app/settings/security";

export const MENSAGEM_CADASTRO_DE_MFA =
  "A verificação em duas etapas é obrigatória para você nesta empresa. Cadastre o aplicativo de verificação em Configurações › Segurança para continuar.";

/** O 403 da recusa, o MESMO em toda rota que faz a pergunta. */
export function recusaDeCadastroDeMfa(idioma: Idioma | undefined, requestId?: string) {
  return fail(
    CODIGO_CADASTRO_DE_MFA,
    idioma ? traduzir(MENSAGEM_CADASTRO_DE_MFA, idioma) : MENSAGEM_CADASTRO_DE_MFA,
    403,
    { requestId, details: { caminho: CAMINHO_DO_CADASTRO_DE_MFA } },
  );
}
