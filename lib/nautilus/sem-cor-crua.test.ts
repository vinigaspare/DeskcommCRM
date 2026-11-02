/**
 * Nautilus (passo 2.1 do pós-virada): cor só por token.
 *
 * Até 01/11/2026 o código tinha 505 classes de cor crua (`bg-amber-50`,
 * `text-red-600`...) e cores em hexadecimal soltas nos componentes. Cada uma
 * ignorava o tema da empresa e pedia um `dark:` próprio, e várias erravam o
 * contraste no escuro. Viraram os tokens de `app/globals.css` (`warning`,
 * `error`, `success`, `info`, `ia`, `neutral-*`, `canal-*`), que já mudam com
 * o tema. Este teste reprova a volta.
 *
 * Família de cor → token: âmbar, amarelo e laranja viram `warning`; vermelho,
 * `error`; esmeralda e verde, `success`; céu e azul, `info`; roxo e violeta,
 * `ia`; cinza, os neutros. Fundo claro (50 a 300) é `bg-<estado>-bg`, texto
 * escuro (700 a 950) é `text-<estado>-fg`, tom médio é a cor cheia.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();
const PASTAS = ["app", "components", "lib", "hooks"];

function arquivos(pasta: string): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(pasta)) {
    const caminho = join(pasta, nome);
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho));
    else if (/\.(ts|tsx)$/.test(nome) && !/\.(test|spec)\.tsx?$/.test(nome)) saida.push(caminho);
  }
  return saida;
}

const FONTES = PASTAS.flatMap((p) => arquivos(join(RAIZ, p))).map((c) => relative(RAIZ, c));

/** Linhas de código sem os comentários de linha e de bloco (o comentário pode contar a história). */
function linhasDeCodigo(fonte: string): [number, string][] {
  const semBloco = fonte.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  return semBloco
    .split("\n")
    .map((l, i): [number, string] => [i + 1, l.replace(/(^|[^:"'`])\/\/.*$/, "$1")])
    .filter(([, l]) => l.trim() !== "");
}

const COR_CRUA =
  /(?:^|[\s"'`:])(?:bg|text|border(?:-[trblxy])?|ring|ring-offset|outline|divide|fill|stroke|from|to|via|placeholder|decoration|shadow|caret|accent)-(?:red|blue|green|yellow|amber|orange|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose|lime|slate|gray|zinc|stone)-\d{2,3}\b/;

const HEX_EM_CLASSE = /-\[#[0-9a-fA-F]{3,8}\]/;
const HEX_EM_TEXTO = /["'`]#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})["'`]/;

/**
 * Hexadecimal que pode ficar, cada um com o motivo. A lista só encolhe.
 */
const HEX_PERMITIDO: Record<string, string> = {
  "components/branding/MarcaDoProduto.tsx":
    "o desenho da marca do produto; as classes repetem a paleta CORES_DA_MARCA e tests/unit/marca-do-produto.test.tsx compara as duas",
  "app/global-error.tsx": "substitui o layout raiz quando ele quebra, então roda sem o CSS do app e sem os tokens",
  "app/app/settings/marca/_form.tsx": "a cor que a empresa escolhe para a marca é dado, não tema",
  "app/admin/(protected)/marca/_form.tsx": "a cor que a instalação escolhe para a marca é dado, não tema",
  "components/branding/CampoDeLogo.tsx": "a cor de fundo da prévia do logo vem da régua da marca (dado)",
};

describe("cor só por token (2.1 do pós-virada)", () => {
  it("nenhuma classe de cor crua do Tailwind", () => {
    const achados: string[] = [];
    for (const arquivo of FONTES) {
      for (const [n, linha] of linhasDeCodigo(readFileSync(join(RAIZ, arquivo), "utf8")))
        if (COR_CRUA.test(linha)) achados.push(`${arquivo}:${n}: ${linha.trim().slice(0, 140)}`);
    }
    expect(achados, "troque pela cor do token (warning, error, success, info, ia, neutral-*)").toEqual([]);
  });

  it("nenhum hexadecimal solto em componente", () => {
    // Só o que vai para a tela. PDF (`lib/lgpd`, `lib/propostas`) e e-mail
    // (`lib/email`) não têm CSS nem tema: lá o hexadecimal é o certo.
    const achados: string[] = [];
    for (const arquivo of FONTES) {
      if (!/^(app|components|hooks)\//.test(arquivo) || !arquivo.endsWith(".tsx") || HEX_PERMITIDO[arquivo]) continue;
      for (const [n, linha] of linhasDeCodigo(readFileSync(join(RAIZ, arquivo), "utf8")))
        if (HEX_EM_CLASSE.test(linha) || HEX_EM_TEXTO.test(linha)) achados.push(`${arquivo}:${n}: ${linha.trim().slice(0, 140)}`);
    }
    expect(achados, "crie o token em app/globals.css (e no @theme inline) e use a classe dele").toEqual([]);
  });

  it("a lista de exceções não guarda arquivo que já não tem hexadecimal", () => {
    const sobrando = Object.keys(HEX_PERMITIDO).filter((arquivo) => {
      try {
        const fonte = readFileSync(join(RAIZ, arquivo), "utf8");
        return !linhasDeCodigo(fonte).some(([, l]) => HEX_EM_CLASSE.test(l) || HEX_EM_TEXTO.test(l));
      } catch {
        return true;
      }
    });
    expect(sobrando).toEqual([]);
  });

  it("o teste enxerga o que deve reprovar", () => {
    expect(COR_CRUA.test('className="rounded bg-amber-50 p-2"')).toBe(true);
    expect(COR_CRUA.test('"dark:text-red-400"')).toBe(true);
    expect(COR_CRUA.test('"border-emerald-500/40"')).toBe(true);
    expect(COR_CRUA.test('"bg-warning-bg text-warning-fg"')).toBe(false);
    expect(COR_CRUA.test('"bg-neutral-100"')).toBe(false);
    expect(HEX_EM_CLASSE.test('"text-[#128c4a]"')).toBe(true);
    expect(HEX_EM_TEXTO.test('color: "#57534e"')).toBe(true);
    expect(HEX_EM_TEXTO.test("issue (#1611)")).toBe(false);
  });
});
