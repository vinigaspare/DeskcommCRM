/**
 * NAUTILUS: a forma de cada tela de Configurações enquanto carrega (passo 1.3
 * do pós-virada). O `loading.tsx` de cada pasta de `app/app/settings` só
 * aponta a rota; o desenho é de `components/nautilus/EsqueletoDeAjuste.tsx`.
 *
 * A forma segue o que a tela mostra no computador, de cima para baixo. O
 * esqueleto escolhe a forma pelo ENDEREÇO de destino (`formaDaRota`), não pela
 * pasta do `loading.tsx` que apareceu: numa navegação dentro do app, quem
 * aparece primeiro pode ser o carregamento da pasta de cima (o do índice, o de
 * Organização), e com a forma dele a tela de destino pularia igual. Tela nova
 * em Configurações ganha linha aqui: `tests/unit/esqueleto-das-configuracoes.test.tsx`
 * reprova a pasta com `page.tsx` sem `loading.tsx` ou sem forma.
 */
import type { BlocoDoEsqueleto } from "@/components/nautilus/EsqueletoDeAjuste";

const busca = { tipo: "painel", altura: 40 } as const;
const botao = { tipo: "painel", altura: 36 } as const;
/** Os três endereços antigos que hoje levam a Conexões. */
const conexoes: BlocoDoEsqueleto[] = [{ tipo: "cartoes", quantos: 3 }];

export const FORMA_DO_AJUSTE: Readonly<Record<string, BlocoDoEsqueleto[]>> = {
  "/app/settings": [busca, { tipo: "cartoes", quantos: 9 }],
  "/app/settings/profile": [{ tipo: "formulario", campos: 4 }],
  "/app/settings/security": [
    { tipo: "formulario", campos: 1 },
    { tipo: "formulario", campos: 2 },
    { tipo: "formulario", campos: 1 },
  ],
  "/app/settings/notifications": [{ tipo: "painel", altura: 180 }, { tipo: "formulario", campos: 3 }],
  "/app/settings/aplicativo": [{ tipo: "painel", altura: 48 }],
  "/app/settings/tenant": [{ tipo: "formulario", campos: 6 }],
  "/app/settings/marca": [{ tipo: "formulario", campos: 5 }],
  "/app/settings/tenant/agenda": [botao, { tipo: "lista", linhas: 4 }, { tipo: "lista", linhas: 2 }],
  // Base E: título e explicação da tela (76px) e o cartão do primeiro funil.
  "/app/settings/tenant/pipelines": [{ tipo: "painel", altura: 76 }, { tipo: "formulario", campos: 6 }],
  "/app/settings/tenant/financeiro": [
    { tipo: "formulario", campos: 1 },
    { tipo: "formulario", campos: 1 },
    { tipo: "formulario", campos: 1 },
  ],
  "/app/settings/tenant/proposals": [{ tipo: "formulario", campos: 4 }],
  "/app/settings/tenant/proposals/modelos": [botao, { tipo: "lista", linhas: 4 }],
  "/app/settings/tenant/proposals/modelos/[slug]": [{ tipo: "formulario", campos: 3 }, { tipo: "painel", altura: 320 }],
  "/app/settings/tenant/whatsapp": conexoes,
  "/app/settings/canal-oficial": conexoes,
  "/app/settings/templates": conexoes,
  "/app/settings/metas": [{ tipo: "formulario", campos: 3 }, { tipo: "formulario", campos: 1 }],
  // Nautilus 6.7.
  "/app/settings/configuracao-guiada": [{ tipo: "painel", altura: 48 }, { tipo: "lista", linhas: 10 }],
  "/app/settings/assistente-externo": [{ tipo: "painel", altura: 96 }, { tipo: "cartoes", quantos: 2 }],
  "/app/settings/tags": [{ tipo: "formulario", campos: 2 }, { tipo: "lista", linhas: 6 }],
  "/app/settings/central-de-ajuda": [botao, { tipo: "lista", linhas: 4 }],
  "/app/settings/atendimento": [
    { tipo: "formulario", campos: 4 },
    { tipo: "formulario", campos: 3 },
    { tipo: "formulario", campos: 3 },
  ],
  "/app/settings/automacoes": [{ tipo: "formulario", campos: 1 }],
  "/app/settings/recuperacao": [
    { tipo: "painel", altura: 140 },
    { tipo: "formulario", campos: 1 },
    { tipo: "lista", linhas: 4 },
    { tipo: "formulario", campos: 4 },
  ],
  "/app/settings/email": [{ tipo: "formulario", campos: 5 }],
  "/app/settings/instagram": [{ tipo: "formulario", campos: 2 }],
  "/app/settings/chat-do-site": [{ tipo: "formulario", campos: 3 }],
  "/app/settings/meta-ads": [{ tipo: "formulario", campos: 3 }],
  "/app/settings/conversoes": [
    { tipo: "formulario", campos: 3 },
    { tipo: "formulario", campos: 3 },
    { tipo: "lista", linhas: 4 },
  ],
  "/app/settings/billing": [{ tipo: "painel", altura: 160 }, { tipo: "formulario", campos: 2 }],
  "/app/settings/recursos": [{ tipo: "lista", linhas: 6 }],
  "/app/settings/api-tokens": [botao, { tipo: "lista", linhas: 4 }],
  "/app/settings/servidor-mcp-externo": [{ tipo: "formulario", campos: 3 }],
  "/app/settings/voip-trunk": [{ tipo: "formulario", campos: 4 }],
  "/app/settings/atualizacao": [{ tipo: "painel", altura: 200 }],
};

/** Título, explicação e um formulário: o que toda tela de ajuste tem em comum. */
export const FORMA_PADRAO_DO_AJUSTE: BlocoDoEsqueleto[] = [{ tipo: "formulario", campos: 3 }];

/**
 * A forma da tela de um endereço. Casa o endereço exato e, nas rotas com
 * segmento dinâmico (`[slug]`), qualquer valor no lugar dele. Endereço que não
 * é de Configurações devolve `null`.
 */
export function formaDaRota(endereco: string | null | undefined): BlocoDoEsqueleto[] | null {
  if (!endereco) return null;
  const limpo = endereco.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";
  if (FORMA_DO_AJUSTE[limpo]) return FORMA_DO_AJUSTE[limpo]!;
  for (const [rota, forma] of Object.entries(FORMA_DO_AJUSTE)) {
    if (!rota.includes("[")) continue;
    const padrao = new RegExp(`^${rota.replace(/\[[^\]]+\]/g, "[^/]+")}$`);
    if (padrao.test(limpo)) return forma;
  }
  return null;
}
