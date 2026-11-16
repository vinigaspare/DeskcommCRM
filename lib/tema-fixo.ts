/**
 * NAUTILUS, base E: o tema fica FIXO no claro.
 *
 * Decisão do Vinicius em 16/11/2026 (plano de aplicação da base E, decisão 9):
 * só o claro foi desenhado e aprovado, e o botão de tema sai da interface até o
 * escuro ser desenhado e aprovado.
 *
 * Esconder o botão não bastava. O script do `<head>` (`app/layout.tsx`) e o
 * `ThemeProvider` (`lib/theme.tsx`) leem a preferência do sistema e a chave
 * `deskcomm-theme` do navegador: quem já tinha escolhido o escuro, ou usa o
 * sistema no escuro, continuaria no escuro, numa base que não tem escuro.
 *
 * Para devolver a troca de tema: `TEMA_FIXO = null`. O mecanismo inteiro
 * (preferência salva, tema do sistema, botão, atalho) continua no código e
 * coberto por teste (`lib/theme.test.tsx` e
 * `tests/unit/admin-tem-troca-de-tema.test.tsx` rodam com este módulo em `null`).
 *
 * Mora num arquivo próprio para o teste conseguir trocar o valor.
 */
export const TEMA_FIXO: "light" | "dark" | null = "light";

/** A chave do navegador onde a preferência de tema fica guardada. */
export const CHAVE_DO_TEMA = "deskcomm-theme";

/**
 * O script que escreve `data-theme` no `<html>` antes da primeira pintura.
 * Com o tema fixo ele não lê nada do navegador.
 */
export function scriptDeTema(fixo: "light" | "dark" | null = TEMA_FIXO): string {
  if (fixo) return `document.documentElement.setAttribute('data-theme','${fixo}');`;
  return `(function(){try{var s=localStorage.getItem('${CHAVE_DO_TEMA}');var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var r=(s==='dark'||s==='light')?s:((s==='system'||!s)&&d?'dark':'light');document.documentElement.setAttribute('data-theme',r);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;
}
