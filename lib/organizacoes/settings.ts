/**
 * Escrita em `organizations.settings`, sempre por mescla de PRIMEIRO NÍVEL.
 *
 * O documento guarda a configuração de muitas telas ao mesmo tempo
 * (roteamento, segundo fator, marca, macros, modelos de proposta, planos de
 * tarefa...). Ler o documento inteiro, mudar uma chave e regravar tudo faz dois
 * salvamentos simultâneos de painéis diferentes se apagarem: o segundo grava a
 * cópia que leu antes do primeiro terminar. A função do banco
 * `fn_mesclar_settings_da_organizacao` (migration 9971) mescla num `update` só
 * (`settings || patch`, depois `- remover`), e cada escritor manda apenas as
 * chaves de topo que mudou.
 *
 * Dentro da própria chave a leitura e a mescla continuam com quem escreve: a
 * disputa que sobra é a de duas pessoas no mesmo painel, que já salvam a mesma
 * coisa.
 *
 * Só o servidor chama a função (`service_role`), e a organização vem sempre de
 * fonte confiável (sessão, token, rota de plataforma), nunca do corpo: quem
 * decide se a pessoa pode mudar a configuração é a rota.
 *
 * Cerca: `tests/unit/settings-da-organizacao-so-por-mescla.test.ts` reprova
 * `.update({ settings ... })` em `organizations` fora deste módulo.
 */
import { isDeepStrictEqual } from "node:util";

import type { SupabaseClient } from "@supabase/supabase-js";

export type SettingsDaOrganizacao = Record<string, unknown>;

export interface ResultadoDaMescla {
  /** O documento como ficou gravado; `null` com erro ou sem organização. */
  settings: SettingsDaOrganizacao | null;
  error: { message: string; code?: string } | null;
}

/**
 * As chaves de topo que mudaram de `atual` para `novo`.
 *
 * Chave presente em `novo` com valor diferente (comparação profunda) vai no
 * patch; chave de `atual` que sumiu de `novo`, ou que ficou `undefined` (que o
 * JSON descartaria), vai em `remover`. Assim um escritor que monta o documento
 * novo inteiro, como sempre montou, grava o mesmo resultado quando ninguém
 * mais escreve, e só toca o que mudou quando há disputa.
 */
export function diferencaDeTopo(
  atual: SettingsDaOrganizacao | null | undefined,
  novo: SettingsDaOrganizacao,
): { patch: SettingsDaOrganizacao; remover: string[] } {
  const antes = atual ?? {};
  const patch: SettingsDaOrganizacao = {};
  const remover: string[] = [];
  for (const [chave, valor] of Object.entries(novo)) {
    if (valor === undefined) {
      if (Object.prototype.hasOwnProperty.call(antes, chave)) remover.push(chave);
      continue;
    }
    if (
      !Object.prototype.hasOwnProperty.call(antes, chave) ||
      !isDeepStrictEqual(antes[chave], valor)
    ) {
      patch[chave] = valor;
    }
  }
  for (const chave of Object.keys(antes)) {
    if (!Object.prototype.hasOwnProperty.call(novo, chave)) remover.push(chave);
  }
  return { patch, remover };
}

/**
 * Mescla `patch` nas configurações da organização e remove `remover`, num
 * `update` só. O cliente tem de ser o de serviço.
 */
export async function mesclarSettingsDaOrganizacao(
  admin: SupabaseClient,
  organizationId: string,
  patch: SettingsDaOrganizacao,
  remover: string[] = [],
): Promise<ResultadoDaMescla> {
  // JSON descarta `undefined`; a função do banco recebe o mesmo que o JSON
  // gravaria, e chave `undefined` no patch é tratada como remoção.
  const limpo: SettingsDaOrganizacao = {};
  const tirar = [...remover];
  for (const [chave, valor] of Object.entries(patch)) {
    if (valor === undefined) tirar.push(chave);
    else limpo[chave] = valor;
  }
  const { data, error } = await admin.rpc("fn_mesclar_settings_da_organizacao", {
    p_org: organizationId,
    p_patch: limpo,
    p_remover: tirar,
  });
  if (error) {
    return {
      settings: null,
      error: { message: error.message, ...(error.code ? { code: error.code } : {}) },
    };
  }
  return { settings: (data as SettingsDaOrganizacao | null) ?? null, error: null };
}

/**
 * Para quem monta o documento novo inteiro a partir do que leu: grava só a
 * diferença de topo entre `atual` e `novo`. Sem diferença, a chamada ainda vai
 * ao banco (o `update` toca `updated_at`, como a regravação inteira tocava).
 */
export async function gravarSettingsDaOrganizacao(
  admin: SupabaseClient,
  organizationId: string,
  atual: SettingsDaOrganizacao | null | undefined,
  novo: SettingsDaOrganizacao,
): Promise<ResultadoDaMescla> {
  const { patch, remover } = diferencaDeTopo(atual, novo);
  return mesclarSettingsDaOrganizacao(admin, organizationId, patch, remover);
}
