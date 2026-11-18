/**
 * NAUTILUS, base E: os poucos valores de estilo que o código precisa ler fora do
 * CSS. A fonte de estilo é o `DESIGN.md`; os tokens moram em
 * `app/interface-nova.css`. O que está aqui é cópia vigiada por
 * `lib/nautilus/base-e.test.ts`, que reprova quando os dois divergem.
 */

/**
 * `--color-bg` do tema claro. Vai para a cor da barra do navegador
 * (`themeColor`, em `app/layout.tsx`), que é metadado do documento e não lê
 * variável de CSS.
 */
export const FUNDO_DA_BASE_E = "#f2f2f7";

/**
 * A régua de destaque padrão do Nautilus (`--color-accent-50` a `-950` do bloco
 * `html:root`). Os graus 500 e 600 são os dois azuis do plano: o do desenho e o
 * que recebe texto pequeno em cima.
 */
export const REGUA_DA_BASE_E = {
  50: "#eff6ff",
  100: "#e0edff",
  200: "#c3ddff",
  300: "#9bc6ff",
  400: "#74b0ff",
  500: "#0a84ff",
  600: "#0071e3",
  700: "#105ab0",
  800: "#14498b",
  900: "#163e70",
  950: "#051c3a",
} as const;
