# DESIGN.md: base visual E (Vidro Apple) do Nautilus CRM

Fonte única de estilo da interface. Toda sessão que mexe em tela lê este arquivo antes de escrever código. Quando este arquivo e um componente discordarem, o componente está errado ou este arquivo precisa de um PR.

Estado em 16/11/2026: Etapa 1 (fundação) gravada no código. Os tokens da seção 4 estão em `app/interface-nova.css`, a casca e o cabeçalho das seções 7 e 8 estão em `components/nautilus/` e `components/shell/`, e os componentes da seção 9 em `components/ui/`. A coluna "hoje" das tabelas mostra o valor de antes da base E. O que a Etapa 1 decidiu diferente da proposta está na seção 14. As telas de cada aba ainda são as antigas: elas migram nas Etapas 2 a 9.

## 1. De onde vem

| Fonte                        | Onde                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------- |
| Plano aprovado em 16/11/2026 | Vault, `1 - Projects/CRM WhatsApp SaaS/07 - Produto/Nautilus CRM - Plano de Aplicação da Base E.md` |
| Texto de estilo e histórico  | `~/sites/custos-nautilus-crm/_telas/base-visual-E.md`                                               |
| Imagens de referência        | `~/sites/custos-nautilus-crm/public/telas/inicio/img/`, arquivos `e-desk` e `e-cel` (JPG)            |
| Desenhos por tela            | https://custos-nautilus-crm.vercel.app/telas                                                        |
| Regras de acabamento         | Impeccable, deslop, Taste, Hallmark (só o texto) e `~/.claude/skills/apple-design/SKILL.md`         |

A Impeccable não se instala nem se executa neste repositório: ela baixa um programa na primeira execução. Usa-se o texto guardado.

## 2. O que é a base E

A tela Início E, versão original, é a base de construção do CRM inteiro (decisão do Vinicius em 14/11/2026). O que as duas imagens mostram:

Computador (imagem `e-desk`):

- Fundo cinza claro frio, `#F2F2F7`, sem manchas de cor.
- Menu lateral em barra arredondada de vidro fosco, afastada das bordas da janela. No topo, quadrado azul com "CS" e o nome da empresa. Sete itens com ícone de linha e rótulo: Início, Conversas, Clientes, Divulgar, IA, Agenda, Resultados. Item ativo em pílula azul com texto branco. No pé, Ajustes e os avatares da equipe online com bolinha verde e os nomes embaixo.
- Topo sem faixa: busca em pílula de vidro ("Peça à IA ou procure… ⌘K") no centro, botão azul em pílula "+ Criar", sino com contador vermelho e avatar redondo.
- Linha do título: saudação e data pequenas acima (só no Início), título grande "Início" e, à direita, controle segmentado de vidro (Hoje, Semana, Mês).
- Dados em cartões brancos sólidos, cantos de 22px, sombra muito suave e sem borda.
- Cartão "Resumo da IA": ícone de brilho azul num quadrado azul claro, frase em texto corrido e três ações em pílula cinza.
- Quatro cartões de número: rótulo pequeno, ícone de linha no canto, número grande em peso leve, selo em pílula (verde "+35%", âmbar "5 há mais de 1 hora") e anel de progresso azul.
- Lista agrupada no estilo do iPhone: foto redonda com selo do canal, nome em negrito, prévia cinza, tempo e seta, com separador fino entre as linhas.
- Linha do tempo da agenda: pontos azuis, horário em negrito e linha em pílula cinza.
- Funil em barras arredondadas azuis sobre trilho cinza, com o número à direita.

Celular (imagem `e-cel`):

- Sem menu lateral. Topo com o quadrado "CS", a busca em pílula, o sino e o avatar.
- Título grande, saudação e data abaixo dele, controle segmentado à direita.
- Ações do Resumo da IA em pílulas que rolam para o lado.
- Cartões em uma ou duas colunas, lista agrupada com iniciais quando não há foto.
- Barra inferior fixa em pílula de vidro: Início, Conversas, botão "+" redondo azul no meio e mais alto que a barra, Agenda, Clientes e Mais.

Sem roxo, sem neon, sem degradê chamativo.

## 3. Decisões do Vinicius que este documento carrega

| Decisão                                          | Data  | O que vale                                                                                                              |
| ------------------------------------------------ | ----- | ----------------------------------------------------------------------------------------------------------------------- |
| Base E é a base do CRM inteiro                   | 14/11 | Toda tela nova segue este documento                                                                                     |
| Fonte                                            | 16/11 | SF Pro no Mac e no iPhone, Inter no Windows e no Android                                                                |
| Modo escuro                                      | 16/11 | Só claro agora. O botão de tema sai do menu até o escuro ser desenhado e aprovado                                       |
| Cor de destaque                                  | 16/11 | Azul da base E como padrão. A cor cadastrada pela empresa troca o azul                                                  |
| Recurso que o desenho mostra e o sistema não tem | 16/11 | Constrói junto, na etapa da aba                                                                                         |
| Telas sem desenho                                | 16/11 | Base E direto, pelo padrão das telas irmãs                                                                              |
| Dados de conferência                             | 16/11 | Empresa "Clínica Sorriso" no banco de teste, só com dado fictício e sem número de WhatsApp                              |
| Saudação e data                                  | 14/11 | Só no Início. Nas outras telas o título grande abre o conteúdo                                                          |
| Linha do título                                  | 14/11 | Abas da área em controle de vidro ao lado do título, com contadores. À direita, estado das conexões e o botão principal |
| Cartão "Resumo da IA"                            | 14/11 | Fica no Início                                                                                                          |

Estas decisões vencem o plano de repaginação de 31/10 no que ele dizia sobre vidro e sobre claro e escuro juntos.

## 4. Tokens

### 4.1 Onde cada token mora

| Arquivo                            | Papel                                                                                                | O que a base E faz nele                                                                                  |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `app/globals.css`                  | Tokens do upstream (paleta Sage), ponte `@theme inline` para os utilitários do Tailwind, camada base | Fica perto do upstream. Só recebe o que não tem outro lugar: entrada nova no `@theme inline` (seção 4.9) |
| `app/interface-nova.css`           | Camada do Nautilus, importada depois do `globals.css`, vale em toda tela                             | Recebe os tokens da base E                                                                               |
| `lib/branding/regua-do-produto.ts` | Cópia congelada da régua do `globals.css`, usada em tempo de execução. Arquivo gerado                | Não se edita à mão. Ver seção 5.3                                                                        |
| `lib/branding/contraste.ts`        | Pisos de contraste (`PISOS`: texto 4,5 e componente 3,0), extração da régua, caminhada do destaque   | Não muda                                                                                                 |
| `lib/branding/css.ts`              | Injeta a cor da instalação (`:root:root`) e da empresa (`body:has([data-marca-org])`)                | Não muda                                                                                                 |
| `app/layout.tsx`                   | Carrega as fontes com `next/font/local` e escreve `data-theme` no `<html>`                           | Troca a fonte e fixa o tema claro                                                                        |

Regras de cascata que quebram em silêncio se forem esquecidas:

1. Superfície, texto, borda, estado e sombra entram no bloco `html:root[data-theme="light"]` do `interface-nova.css`, como já é hoje.
2. A régua `--color-accent-50` a `--color-accent-950` entra só no bloco `html:root` (especificidade 0,1,1). Dentro de `html:root[data-theme="light"]` (0,2,1) ela venceria o `:root:root` (0,2,0) que `lib/branding/css.ts` injeta, e a cor da instalação deixaria de valer sem erro nenhum.
3. Os papéis (`--color-accent`, `--color-accent-fg`, `--color-accent-hover`, `--color-accent-soft`, `--ring`) continuam declarados só no `globals.css`, apontando para graus da régua. Quem troca a cor troca a régua, e os papéis acompanham.
4. O seletor `:root` do `globals.css` continua sozinho, sem lista: `extrairRegua` acha o bloco por igualdade exata de seletor.
5. O bloco `[data-theme="light"]` do `globals.css` continua espelhando o conjunto que o `[data-theme="dark"]` sobrescreve (cerca `branding-tema-claro-escopavel`).

### 4.2 Superfícies, texto e borda

Contraste medido com `razaoDeContraste` de `lib/branding/contraste.ts`, contra branco, contra o fundo `#F2F2F7` e contra a superfície elevada `#EBEBF0`.

| Token                      | Hoje (`interface-nova.css`) | Base E                | Contraste                      |
| -------------------------- | --------------------------- | --------------------- | ------------------------------ |
| `--color-bg`               | `#f6f7f8`                   | `#f2f2f7`             |                                |
| `--color-surface`          | `#ffffff`                   | `#ffffff`             |                                |
| `--color-surface-elevated` | `#f1f3f5`                   | `#ebebf0`             |                                |
| `--color-overlay`          | `rgba(16, 20, 26, 0.42)`    | `rgba(0, 0, 0, 0.32)` |                                |
| `--color-text`             | `#16191d`                   | `#1c1c1e`             | 17,01 / 15,25 / 14,32          |
| `--color-text-muted`       | `#59626b`                   | `#55555a`             | 7,41 / 6,64 / 6,24             |
| `--color-text-subtle`      | `#5f6871`                   | `#636368`             | 5,97 / 5,35 / 5,03             |
| `--color-border`           | `#e3e7eb`                   | `#e5e5ea`             | separador de lista e divisória |
| `--color-border-strong`    | `#cfd5db`                   | `#c7c7cc`             | contorno de campo              |

O cinza secundário do iOS (`#8A8A8E`) dá 3,44:1 sobre branco e não serve para texto. Por isso o texto secundário da base E é mais escuro que o do iPhone.

Neutros (`--color-neutral-*`), na escala de cinzas do iOS:

| 50        | 100       | 200       | 300       | 400       | 500       | 600       | 700       | 800       | 900       | 950       |
| --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| `#f2f2f7` | `#ebebf0` | `#e5e5ea` | `#d1d1d6` | `#aeaeb2` | `#8e8e93` | `#636366` | `#48484a` | `#3a3a3c` | `#1c1c1e` | `#0b0b0c` |

`neutral-500` (`#8e8e93`) dá 3,26:1 sobre branco: serve para ícone e divisória, nunca para texto.

Trilho de barra e de anel: `rgba(120, 120, 128, 0.16)`, que sobre o cartão branco vira `#e9e9eb`. Token novo `--color-trilho`.

### 4.3 Destaque

Régua padrão do Nautilus, declarada no bloco `html:root` do `interface-nova.css`:

| Grau | Hex       | Uso                                                                                                          |
| ---- | --------- | ------------------------------------------------------------------------------------------------------------ |
| 50   | `#eff6ff` | fundo de linha selecionada                                                                                   |
| 100  | `#e0edff` | `--color-accent-soft`: quadrado do ícone, fundo de selo de destaque                                          |
| 200  | `#c3ddff` | fundo da seleção de texto                                                                                    |
| 300  | `#9bc6ff` |                                                                                                              |
| 400  | `#74b0ff` |                                                                                                              |
| 500  | `#0a84ff` | o azul da base E. Barra, anel de progresso, ponto da linha do tempo, anel de foco, ícone ativo, texto grande |
| 600  | `#0071e3` | `--color-accent`: todo preenchimento com texto pequeno em cima (pílula ativa do menu, botão principal)       |
| 700  | `#105ab0` | `--color-accent-hover` e texto na cor de destaque sobre o fundo cinza                                        |
| 800  | `#14498b` |                                                                                                              |
| 900  | `#163e70` |                                                                                                              |
| 950  | `#051c3a` | texto da seleção                                                                                             |

Os graus 500 e 600 são os dois azuis do plano. O resto sai de `rampaDeSemente("#0071e3")` (`lib/branding/rampa.ts`), com o 500 trocado à mão pelo `#0a84ff`.

A regra completa do destaque e os números de contraste estão na seção 5.

### 4.4 Estados e selos

Selo é pílula (`--radius-full`), texto de 12px em peso 500, fundo tingido e texto escuro da mesma família. Três selos da base E: verde para alta e sucesso, âmbar para alerta, neutro para o resto. Vermelho só para erro e para o contador do sino.

Contraste do texto do selo medido com o fundo composto sobre branco, sobre `#F2F2F7` e sobre `#EBEBF0`.

| Família    | Cor cheia (`--color-X`) | Fundo do selo (`--color-X-bg`) | Texto do selo (`--color-X-fg`) | Contraste do selo  | Branco sobre a cor cheia |
| ---------- | ----------------------- | ------------------------------ | ------------------------------ | ------------------ | ------------------------ |
| Sucesso    | `#1a7f37`               | `rgba(26, 127, 55, 0.14)`      | `#176b2c`                      | 5,47 / 4,95 / 4,67 | 5,08                     |
| Alerta     | `#b25000`               | `rgba(178, 80, 0, 0.14)`       | `#8a4b00`                      | 5,57 / 5,04 / 4,75 | 5,20                     |
| Erro       | `#d70015`               | `rgba(215, 0, 21, 0.10)`       | `#a81b12`                      | 6,21 / 5,57 / 5,26 | 5,38                     |
| Informação | `#0e7490`               | `rgba(14, 116, 144, 0.12)`     | `#0b5a6e`                      | 6,57 / 5,95 / 5,61 | 5,36                     |
| Neutro     | `--color-neutral-600`   | `rgba(120, 120, 128, 0.12)`    | `--color-neutral-700`          | 7,94 / 7,14 / 6,75 | 5,99                     |

O verde do iPhone (`#34C759`) e o vermelho do iPhone (`#FF3B30`) não aguentam texto branco pequeno (2,22:1 e 3,55:1). Os tons acima são os mais próximos que passam de 4,5:1, porque o código já usa `bg-success text-white`, `bg-warning text-white` e `bg-error text-white` em contadores.

Informação fica num azul petróleo (matiz 223 em OKLCh) para não se confundir com o destaque (matiz 255) quando a empresa usa o azul padrão.

Cor da IA: `--color-ia` hoje é roxo (`#6a4fd6`). A base E não tem roxo e desenha o brilho da IA no azul de destaque. Proposta: `--color-ia: var(--color-accent-500)` e `--color-ia-soft: var(--color-accent-soft)`. Está na lista de pontos abertos (seção 12).

Cores de canal (`--color-canal-whatsapp`, `-instagram`, `-messenger`) não mudam.

### 4.5 Raio

| Token           | Hoje       | Base E | Uso                                                               |
| --------------- | ---------- | ------ | ----------------------------------------------------------------- |
| `--radius-sm`   | 6px        | 8px    | caixa de seleção, célula, miniatura                               |
| `--radius-md`   | 10px       | 12px   | campo de texto, item de menu, linha da agenda                     |
| `--radius-lg`   | 12px       | 16px   | menu suspenso, bloco dentro de cartão, quadrado de ícone          |
| `--radius-xl`   | 16px       | 22px   | cartão                                                            |
| `--radius-2xl`  | não existe | 28px   | o que flutua em vidro e é grande: menu lateral, folha, janela     |
| `--radius-full` | 9999px     | 9999px | botão, busca, selo, controle segmentado, barra do celular, avatar |

Botão na base E é pílula. Canto de elemento interno é menor que o do cartão que o contém.

### 4.6 Sombra

Sombra neutra, sem tinta de cor. Cartão usa sombra e não usa borda (regra 4 da seção 6).

| Token         | Base E                                                          | Uso                            |
| ------------- | --------------------------------------------------------------- | ------------------------------ |
| `--shadow-xs` | `0 1px 2px rgba(0, 0, 0, 0.04)`                                 | controle segmentado, chip      |
| `--shadow-sm` | `0 1px 2px rgba(0, 0, 0, 0.04), 0 4px 16px rgba(0, 0, 0, 0.04)` | cartão                         |
| `--shadow-md` | `0 2px 6px rgba(0, 0, 0, 0.04), 0 8px 24px rgba(0, 0, 0, 0.08)` | menu suspenso, dica            |
| `--shadow-lg` | `0 12px 40px rgba(0, 0, 0, 0.10)`                               | vidro flutuante, gaveta, folha |
| `--shadow-xl` | `0 24px 64px rgba(0, 0, 0, 0.16)`                               | janela que bloqueia            |

### 4.7 Vidro

Vidro é material da camada que flutua: menu lateral, busca, controle segmentado, barra do celular, folha e gaveta. Dado fica em cartão branco sólido. Vidro claro sobre vidro claro não entra.

| Token novo            | Valor                       | Uso                                         |
| --------------------- | --------------------------- | ------------------------------------------- |
| `--vidro-fundo`       | `rgba(255, 255, 255, 0.72)` | fundo do material                           |
| `--vidro-fundo-forte` | `rgba(255, 255, 255, 0.86)` | folha e gaveta, onde há texto longo em cima |
| `--vidro-borda`       | `rgba(255, 255, 255, 0.60)` | fio de luz de 1px na borda                  |
| `--vidro-desfoque`    | `blur(20px) saturate(180%)` | `backdrop-filter`                           |

Uma classe utilitária só (`ds-vidro`, no `interface-nova.css`) aplica fundo, desfoque, fio de luz e `--shadow-lg`. Nenhum componente escreve `backdrop-filter` por conta própria.

Sobre `#F2F2F7` o vidro de 72% resulta em `#fbfbfd`: texto principal dá 16,46:1 e texto secundário 7,17:1.

Quedas obrigatórias, declaradas junto da classe:

- `@supports not (backdrop-filter: blur(1px))`: fundo sólido `--color-surface`.
- `@media (prefers-reduced-transparency: reduce)`: fundo sólido `--color-surface`.
- Celular fraco: a Etapa 11 mede. Onde o desfoque pesar, o material vira cor sólida.

Recusado: vidro mais forte nos cartões e fundo com manchas de cor para o vidro aparecer (seção 10).

### 4.8 Tipo

Pilha da interface:

```css
--font-sans:
  -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", var(--font-inter), "Segoe UI",
  Roboto, "Helvetica Neue", Arial, sans-serif;
```

- No Mac e no iPhone, `-apple-system` resolve para a SF Pro, com o ajuste óptico e o espaçamento do sistema.
- No Windows e no Android os nomes da Apple não existem e a pilha cai na Inter.
- `system-ui` fica de fora de propósito: no Windows ele vira Segoe UI e no Android vira Roboto, antes de chegar na Inter.
- A Inter entra por `next/font/local` (o build não baixa fonte do Google: ver o comentário em `app/layout.tsx`), arquivo variável com os pesos 300 a 700, `display: "swap"` e `preload: false`. Sem o `preload`, o navegador só baixa o arquivo quando a pilha chega nele, ou seja, fora da Apple.
- A Atkinson Hyperlegible Next sai junto com a troca. A fonte monoespaçada não muda.

Escala. Tamanho em px, altura de linha, espaçamento entre letras e peso:

| Papel            | Tamanho | Linha | Letras   | Peso | Onde                                       |
| ---------------- | ------- | ----- | -------- | ---- | ------------------------------------------ |
| Título de tela   | 34      | 1,1   | -0,022em | 700  | `CabecalhoDaTela`                          |
| Saudação         | 22      | 1,25  | -0,012em | 500  | só no Início                               |
| Título de cartão | 20      | 1,25  | -0,01em  | 600  | cabeça de cartão e de seção                |
| Corpo            | 15      | 1,45  | 0        | 400  | texto corrido, célula, campo no computador |
| Corpo forte      | 15      | 1,45  | 0        | 600  | nome na lista, rótulo de botão             |
| Secundário       | 13      | 1,4   | 0        | 400  | prévia, legenda, data                      |
| Rótulo pequeno   | 12      | 1,3   | 0,01em   | 500  | selo, tempo, contador                      |
| Número grande    | 44      | 1     | -0,02em  | 300  | cartão de número                           |
| Número médio     | 28      | 1,1   | -0,015em | 300  | número dentro de lista ou de cabeçalho     |

No celular: corpo de 16px (campo com menos de 16px faz o iPhone dar zoom ao focar), número grande de 40px, título de tela de 34px.

Regras de número:

- Todo número de dado usa `font-variant-numeric: tabular-nums`.
- Número em coluna alinha à direita. Texto alinha à esquerda.
- Número grande é peso 300. Não se usa peso 300 abaixo de 24px.

Rótulo em caixa normal. Sem maiúsculas espaçadas e sem rótulo pequeno acima do título (a saudação do Início é a única exceção, por decisão do Vinicius).

O texto de estilo da base diz "títulos em peso médio" e a imagem mostra o título de tela em negrito. Este documento segue a imagem (700 no título de tela, 600 nos títulos de cartão). É um token: se na conferência da fundação o Vinicius preferir 600, muda num lugar só.

### 4.9 Ponte para o Tailwind

O Tailwind 4 deste repositório não tem arquivo de configuração. Utilitário novo (`rounded-2xl` com o valor da base, `bg-trilho`) só existe se o token entrar no `@theme inline` do `app/globals.css`. O `interface-nova.css` não importa o Tailwind, então `@theme` lá dentro não tem efeito.

Entradas que a Etapa 1 pôs no `@theme inline`: `--radius-2xl`, `--color-trilho`, `--color-neutro-bg` e `--color-neutro-fg`. Cada uma também tem um valor no bloco `:root` do `globals.css`, porque a cerca `tailwind-tokens` exige que todo token consumido pelo `@theme` exista lá. `--color-ia-soft` ficou de fora: token terminado em `-soft` no `:root` é lido por `extrairRegua` como superfície tingida pela marca. A fonte não precisou de entrada nova: o `@theme` já lê `--font-atkinson`, e o `interface-nova.css` troca o valor dela pela pilha da base E (`--font-base-e`).

### 4.10 Movimento

Os nomes de token de hoje ficam. Mudam dois valores.

| Token               | Hoje                                | Base E | Uso                                                        |
| ------------------- | ----------------------------------- | ------ | ---------------------------------------------------------- |
| `--duration-fast`   | 120ms                               | 120ms  | hover, pressionado, troca de cor                           |
| `--duration-base`   | 200ms                               | 200ms  | aparecer e sumir, troca de aba, saída de folha e de gaveta |
| `--duration-slow`   | 320ms                               | 280ms  | entrada de folha, gaveta e janela                          |
| `--duration-spring` | 420ms                               | 420ms  | só em resposta a gesto que trouxe velocidade               |
| `--ease-out`        | `cubic-bezier(0.2, 0, 0, 1)`        | igual  | saída e micro-resposta                                     |
| `--ease-in-out`     | `cubic-bezier(0.25, 0.1, 0.25, 1)`  | igual  | cor e opacidade                                            |
| `--ease-out-slow`   | `cubic-bezier(0.16, 1, 0.3, 1)`     | igual  | entrada de folha, gaveta e janela                          |
| `--ease-spring`     | `cubic-bezier(0.34, 1.56, 0.64, 1)` | igual  | uso pontual                                                |

Regras:

- Anima só `transform` e `opacity`. Nunca `transition: all`.
- Saída abaixo de 300ms e mais curta que a entrada.
- Toda animação tem alternativa em `@media (prefers-reduced-motion: reduce)`: troca de opacidade curta, sem deslocamento.
- Folha e gaveta acompanham o dedo e podem ser interrompidas no meio. Se entrar biblioteca de mola (vaul ou motion, só com necessidade provada), a mola padrão é sem quique, com resposta entre 0,3s e 0,4s. Quique só quando o gesto trouxe velocidade.
- Toque responde na hora: estado pressionado em até 100ms, sem esperar a rede.

### 4.11 Toque e espaçamento

- Área de toque mínima de 44px em todo controle (cerca `toque-nos-primitivos`). Controle pequeno por desenho usa a classe `ds-alvo-44`, que já existe.
- Espaçamento na base 4 (`--space-*`), como hoje. Respiro interno do cartão: 20px no computador e 16px no celular. Distância entre cartões: 16px.

## 5. Regra do destaque

### 5.1 O que vale

1. O azul da base E é o padrão do produto. A empresa que cadastra a cor dela em Ajustes troca a régua `--color-accent-*` inteira, e a tela inteira acompanha.
2. Componente nunca escreve o azul. Usa o papel (`bg-accent`, `text-accent-foreground`, `ring-ring`) ou o grau da régua (`bg-accent-500`).
3. Preenchimento com texto pequeno em cima usa `--color-accent` (grau 600) com `--color-accent-fg`.
4. O grau 500, que é o `#0A84FF` da imagem, serve para o que não leva texto pequeno em cima: barra, anel de progresso, ponto, anel de foco, ícone ativo, e texto grande (a partir de 24px, ou de 19px em negrito).
5. Texto na cor de destaque sobre o fundo cinza da página usa o grau 700. Sobre cartão branco pode usar o 600.
6. Um botão principal por tela. Cor de aviso não vira cor de botão.

### 5.2 Os números

Medidos em 16/11/2026 com `razaoDeContraste`:

| Par                                        | Razão | Piso           | Passa                                                |
| ------------------------------------------ | ----- | -------------- | ---------------------------------------------------- |
| Branco sobre `#0A84FF` (500)               | 3,65  | 4,5 texto      | não. Só texto grande (piso 3,0)                      |
| Branco sobre `#0071E3` (600)               | 4,70  | 4,5 texto      | sim                                                  |
| Branco sobre `#105AB0` (700)               | 6,75  | 4,5 texto      | sim                                                  |
| `#0A84FF` sobre branco                     | 3,65  | 3,0 componente | sim                                                  |
| `#0A84FF` sobre `#F2F2F7`                  | 3,27  | 3,0 componente | sim                                                  |
| `#0A84FF` sobre `#EBEBF0`                  | 3,07  | 3,0 componente | sim, com folga pequena                               |
| `#0A84FF` sobre o destaque suave `#E0EDFF` | 3,08  | 3,0 componente | sim, com folga pequena                               |
| `#0A84FF` sobre o trilho `#E9E9EB`         | 3,01  | 3,0 componente | sim, no limite                                       |
| `#0071E3` sobre branco                     | 4,70  | 4,5 texto      | sim                                                  |
| `#0071E3` sobre `#F2F2F7`                  | 4,21  | 4,5 texto      | não. Texto de destaque sobre o fundo cinza usa o 700 |
| `#105AB0` sobre `#F2F2F7`                  | 6,05  | 4,5 texto      | sim                                                  |
| Seleção: `#051C3A` sobre `#C3DDFF`         | 12,25 | 4,5 texto      | sim                                                  |

Os dois números do plano conferem: 3,65:1 para o `#0A84FF` e 4,70:1 para o `#0071E3`.

Na conferência da fundação o Vinicius vê a pílula ativa do menu nos dois azuis, lado a lado.

### 5.3 O que o código faz com a cor, e o que isso muda no plano

O plano diz que o `#0A84FF` vira a semente padrão em `lib/branding/regua-do-produto.ts`. Lido o código, esse caminho não existe como está escrito:

1. `regua-do-produto.ts` é gerado. Ele é o resultado de `extrairRegua()` sobre o bloco `:root` do `app/globals.css`, e a cerca `branding-regua-do-produto` reprova quando os dois divergem. Ele guarda os 11 graus da régua do produto (a Sage do upstream), sem campo de semente.
2. Pôr o azul no `:root` do `globals.css` derruba as cercas que fixam a Sage: `branding-rampa` exige que os 11 graus do CSS saiam de `rampaDeSemente` do grau 600 com diferença de até 2 em 255 por canal, e `branding-contraste` e `branding-pares-pintados` têm casos escritos para a Sage. Também afasta o `globals.css` do upstream, que é o que o `interface-nova.css` existe para evitar.
3. Passar o `#0A84FF` como cor de marca (variável `APP_ACCENT_HEX` ou a tela de marca) não pinta `#0A84FF`. O motor (`derivarMarca`) anda a régua até todos os papéis caberem nos pisos. Medido: com a semente `#0A84FF` ele anda 2 graus e entrega `#175399` como destaque. Com `#0071E3` anda 1 grau e entrega `#105AB0`. Quem obriga a andar é o anel de foco (grau 500), que precisa de 3,0:1 contra o destaque suave.

Caminho recomendado para a Etapa 1: declarar a régua da seção 4.3 no bloco `html:root` do `interface-nova.css`. Ela vira o padrão do Nautilus sem tocar no `:root` do `globals.css`, a régua congelada e as cercas da Sage ficam como estão, e a cor de instalação e de empresa continuam vencendo pela cascata (regra 2 da seção 4.1). Com os papéis apontando para os mesmos graus de hoje (destaque no 600, hover no 700, anel no 500, suave no 100), todos os pares da régua passam nos pisos sobre as superfícies da base E.

Limites conhecidos desse caminho, para a Etapa 1 tratar:

- A régua congelada continua medindo a cor das empresas contra as superfícies da Sage (`#faf9f6`), e não contra as da base E (`#f2f2f7`, mais escuro). A folga cai perto de 5%. Uma cor de empresa que passa raspando em 3,0:1 pode ficar abaixo na tela. Já é assim hoje com o `#f6f7f8`.
- A cor de empresa passa pela caminhada. A empresa que cadastrar um azul vivo recebe um azul mais escuro que o hex cadastrado.
- `themeColor` em `app/layout.tsx` sai de `coresDaBarraDoNavegador(REGUA_DO_PRODUTO)`, ou seja, da Sage. A barra do navegador no celular precisa do fundo da base E.

## 6. As 15 regras

Valem para toda tela. Vêm das skills citadas na seção 1, já filtradas para tela de trabalho.

1. Toda cor, fonte, raio, sombra e tempo de animação sai de token. Nenhum valor solto em componente.
2. Tela de trabalho pede precisão e padrão que a pessoa já conhece. A marca aparece no detalhe.
3. Vidro só na camada que flutua: menu, busca, controles e folhas. Dado fica em cartão branco sólido. Nunca vidro claro sobre vidro claro.
4. Cartão dentro de cartão não entra. Borda fina e sombra difusa não se somam no mesmo elemento.
5. Todo controle tem os estados repouso, hover, pressionado, foco, desligado, carregando, erro e vazio.
6. Foco de teclado visível e imediato em todo elemento clicável. Área de toque de 44px.
7. Número em coluna usa algarismo tabular e alinha à direita. Texto alinha à esquerda.
8. Título grande com espaçamento entre letras negativo, corpo perto de zero. Altura de linha menor no título e maior no corpo.
9. Animação só em `transform` e `opacity`, saída suave abaixo de 300ms, nunca `transition: all`, sempre com alternativa para movimento reduzido.
10. Folha e gaveta acompanham o dedo e podem ser interrompidas. Painel paralelo abre sem escurecer o fundo. Tarefa que bloqueia escurece.
11. Rótulo em caixa normal, sem maiúsculas espaçadas, sem rótulo pequeno acima do título.
12. Botão ordenado por importância, com um principal por tela. Cor de aviso não vira cor de botão.
13. Seleção de texto, cursor, barra de rolagem e anel de foco seguem a paleta.
14. Contraste mínimo de 4,5:1 no texto e 3:1 no texto grande.
15. A conferência é feita no resultado renderizado, no tamanho em que a tela é usada.

Conflito já resolvido: a deslop proíbe fonte do sistema e Inter como fonte principal. A decisão do Vinicius sobre a fonte vence.

## 7. Casca

Arquivos de hoje: `app/app/_components/AppShell.tsx`, `components/nautilus/MenuNovo.tsx` (`TrilhoNovo`, `AbasDoGrupo`, `BarraInferiorNova`), `components/shell/TopBar.tsx`, `lib/nautilus/menu-novo.ts`.

### 7.1 Menu lateral (computador)

- Barra de vidro (`ds-vidro`), cantos `--radius-2xl`, largura perto de 264px.
- Parece flutuar e ocupa espaço no layout. O elemento do menu continua `sticky`, com a altura `h-[calc(100dvh-var(--faixas-de-cima,0px))]` e `shrink-0`, dentro da linha flex da casca. O afastamento das bordas da janela é respiro do próprio elemento (um invólucro `sticky` com `padding`, e a barra de vidro dentro). Nada de `fixed`, nada de `h-screen`, nada de margem no conteúdo para compensar a barra: a cerca `barra-lateral-nao-flutua` reprova as três coisas.
- `html` e `body` continuam com `overflow-x: clip`. Com `hidden` o `sticky` morre (cerca `barra-lateral-nao-perde-o-sticky`).
- Topo: quadrado com as iniciais ou o logo da empresa e o nome. Com mais de uma empresa, o nome abre a troca.
- Sete itens: Início, Conversas, Clientes, Divulgar, IA, Agenda, Resultados. Ícone de linha da Phosphor e rótulo de 15px.
- Item ativo: pílula `bg-accent` com `text-accent-foreground`. Hover: `--color-surface-elevated`.
- Pé: Ajustes e os avatares de quem está online, com bolinha `--color-success` e os nomes.
- O botão de tema sai do menu. O tema fica fixo no claro (seção 12, item 4).
- Hoje o menu é um trilho de 76px só com ícones e borda à direita. A troca para a barra larga é da Etapa 1.

### 7.2 Topo

- Sem faixa de fundo e sem borda inferior. As peças flutuam sobre a página.
- Busca em pílula de vidro no centro: "Peça à IA ou procure…", com o atalho ⌘K à direita no computador.
- Botão "+ Criar" em pílula `bg-accent`.
- Sino em círculo de vidro, contador `bg-error text-white`.
- Avatar redondo que abre o menu da pessoa.

### 7.3 Barra do celular

- Pílula de vidro fixa embaixo, afastada das bordas, respeitando `env(safe-area-inset-bottom)`.
- Seis posições: Início, Conversas, botão "+" redondo `bg-accent` no meio (44px desde o lote 3, seção 27; antes 56px), mais alto que a barra, Agenda, Clientes e Mais.
- "+" abre a mesma lista do "Criar" do computador. "Mais" abre o menu inteiro em folha.
- Item ativo: ícone e rótulo no grau 500 com fundo `--color-accent-soft` em pílula. O rótulo ativo tem 11 ou 12px, então a cor do texto ativo é o grau 700 e o ícone fica no 500.
- A barra é `fixed` e se registra no contrato do rodapé (`usePecaDoRodape` de `lib/ui/rodape-ocupado.tsx`), como a de hoje. A altura registrada inclui o afastamento da borda e a parte do "+" que passa da barra. Nenhuma tela desconta o rodapé com `var(--space-N)`: lê `--rodape-ocupado` (cercas `altura-fixa-le-a-reserva-do-rodape` e `painel-do-no-acima-da-barra`).
- Hoje a barra vai de borda a borda e tem cinco posições: os quatro grupos de `GRUPOS_NA_BARRA_DO_CELULAR` (`inicio`, `conversas`, `clientes`, `agenda`) e "Mais". A base E muda a ordem para Início, Conversas, "+", Agenda, Clientes, Mais.

## 8. Cabeçalho de tela

Um componente só, `CabecalhoDaTela`, criado na Etapa 1. Hoje 105 arquivos escrevem o próprio `<h1>`, e eles migram nas etapas das abas.

Da esquerda para a direita:

1. Título grande (papel "Título de tela" da seção 4.8). É o `<h1>` da página, um por tela.
2. Abas da área em controle segmentado de vidro, ao lado do título, com contador quando houver.
3. À direita, o estado das conexões (ponto verde ou âmbar com rótulo curto) e o botão principal da tela.

Regras:

- Saudação e data só no Início, acima do título.
- No celular, o título fica na primeira linha e o controle segmentado vai para a segunda, rolando para o lado se não couber.
- O controle segmentado substitui as abas sublinhadas de `AbasDoGrupo`. A variável `--abas-do-grupo` (45px hoje) continua sendo a fonte da altura para quem calcula a altura da tela: Inbox, funil e Casos.
- Sem trilha de navegação acima do título e sem rótulo pequeno em maiúsculas.

## 9. Componentes da fundação

Criados ou ajustados na Etapa 1, sobre o shadcn "new-york" e o Radix que já estão em `components/ui`. Ícone só da Phosphor, por `lib/ui/icons.ts`.

| Peça                      | Regra da base E                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Cartão                    | branco sólido, `--radius-xl`, `--shadow-sm`, sem borda, sem cartão dentro                                              |
| Lista agrupada            | linhas dentro de um cartão, separador `--color-border` que começa depois do avatar, seta à direita na linha que navega |
| Selo                      | pílula, seção 4.4                                                                                                      |
| Controle segmentado       | trilho de vidro em pílula, opção ativa em branco sólido com `--shadow-xs`                                              |
| Botão                     | pílula. Principal `bg-accent`, secundário `--color-surface-elevated`, texto sem fundo, destrutivo `bg-error`           |
| Campo                     | `--radius-md`, fundo branco, contorno `--color-border-strong`, anel de foco no grau 500                                |
| Tabela                    | cabeçalho em texto secundário, número à direita em algarismo tabular, barra de ações em massa que surge ao selecionar  |
| Gaveta lateral            | painel paralelo, abre sem escurecer o fundo                                                                            |
| Folha no celular          | sobe de baixo, acompanha o dedo, `--radius-2xl` em cima                                                                |
| Janela que bloqueia       | escurece o fundo com `--color-overlay`                                                                                 |
| Linha do tempo            | ponto no grau 500, horário em corpo forte, linha em pílula `--color-surface-elevated`                                  |
| Barra e anel de progresso | grau 500 sobre `--color-trilho`, pontas arredondadas                                                                   |
| Régua de passos           | passo atual no grau 600, feitos com marca de visto, próximos em neutro                                                 |
| Estado vazio              | ícone de linha, uma frase e a ação que resolve                                                                         |

Biblioteca nova só com necessidade provada. Candidatas, todas MIT: vaul (folha), cmdk, motion e number-flow.

## 10. Recusado e mantido

Recusado pelo Vinicius. Não repetir sem pedido dele:

- Funil em degraus com texto dentro (rodada 4, 14/11/2026).
- Minigráfico dentro dos cartões de número (rodada 4).
- Vidro mais forte nos cartões (rodada 4).
- Fonte Geist grossa (rodada 4).
- Fundo com manchas de cor para o vidro aparecer (propostas J e K).

Fora por definição da base: roxo, neon e degradê chamativo.

Mantido por decisão dele:

- Saudação e data só no Início.
- Linha do título com as abas da área, os contadores, o estado das conexões e o botão principal.
- Cartão "Resumo da IA" no Início.
- Tela nova desenhada sai em três variações, todas nesta base. Muda o arranjo, o estilo fica.

## 11. Cercas

Rodam em `pnpm cercas`. A base E respeita todas. Para ver a lista em vigor: `pnpm cercas --reporter=verbose`.

| Cerca                                                                 | O que exige da base E                                                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `sem-cor-crua` (`lib/nautilus/sem-cor-crua.test.ts`)                  | Nenhuma classe de cor crua (`bg-blue-500`) nem hex em `.ts` e `.tsx`. Cor só por token                                         |
| `um-jogo-de-icones`                                                   | Ícone só da Phosphor, por `lib/ui/icons.ts`                                                                                    |
| `barra-lateral-nao-flutua`                                            | O menu lateral é `sticky`, tem a altura `calc(100dvh - var(--faixas-de-cima))`, não encolhe, e a casca não compensa com margem |
| `barra-lateral-nao-perde-o-sticky`                                    | `html` e `body` com `overflow-x: clip`                                                                                         |
| `branding-contraste`                                                  | A régua continua extraída do bloco `:root` do `globals.css`, com os pisos 4,5 e 3,0                                            |
| `branding-tema-claro-escopavel`                                       | O bloco `[data-theme="light"]` do `globals.css` espelha o conjunto do escuro, e o seletor `:root` fica sozinho                 |
| `branding-regua-do-produto`                                           | `regua-do-produto.ts` é igual ao que `extrairRegua` tira do `globals.css`                                                      |
| `tailwind-tokens`                                                     | Sem configuração em JS, blocos de token fora de `@layer`                                                                       |
| `i18n-espanhol-cobre-a-tela` e `i18n-catalogo-do-menu`                | Todo texto por `t()`, com espanhol                                                                                             |
| `navegacao-completude`, `navegacao-registry`, `menu-novo` e `nav-hub` | Toda rota com porta de entrada e cada destino em um grupo só                                                                   |
| `toque-nos-primitivos`                                                | 44px de toque                                                                                                                  |
| `altura-fixa-le-a-reserva-do-rodape` e `painel-do-no-acima-da-barra`  | A barra em pílula do celular mantém o contrato de reserva do rodapé                                                            |

Cerca lê classe e texto, não mede tela. A prova de cada etapa é o print real medido no navegador (regra 15).

## 12. Pontos abertos para a Etapa 1

Achados ao ler o código em 16/11/2026. Cada um precisa de decisão ou de cuidado na fundação.

1. Onde mora o azul padrão. O plano aponta `regua-do-produto.ts`, que é arquivo gerado e sem campo de semente. Recomendação e limites na seção 5.3.
2. A cor de empresa passa pela caminhada de contraste e pode sair mais escura que o hex cadastrado. Vale mostrar isso na tela de marca.
3. `--color-ia` é roxo hoje e a base E não tem roxo. Proposta na seção 4.4: a IA usa o azul de destaque. Com isso a IA muda de cor junto com a marca da empresa.
4. Tema fixo no claro. Tirar o botão do menu não basta: o `THEME_INIT_SCRIPT` de `app/layout.tsx` e o `ThemeProvider` de `lib/theme.tsx` leem a preferência do sistema e a chave `deskcomm-theme` do navegador, e quem já escolheu escuro continuaria no escuro. A cerca `admin-tem-troca-de-tema` exige o `ThemeToggle` na tarja do painel da plataforma: ou o painel do dono mantém a troca, ou a cerca muda junto, com a decisão escrita.
5. Cor de pessoa na Agenda. `--agenda-pessoa-6` (`#3f73d2`, matiz 261) fica colada no azul de destaque (matiz 255), e a regra de hoje proíbe cor de pessoa parecida com a cor do sistema. Rever na Etapa 7.
6. `text-accent` sobre o fundo cinza. Com o destaque no grau 600, texto de destaque direto sobre `#F2F2F7` dá 4,21:1. Onde o código usa `text-accent` fora de cartão, troca para o grau 700.
7. Peso do título de tela: 700 pela imagem, "médio" pelo texto de estilo. Conferir na fundação.
8. `/design` (`app/design/page.tsx`) e `docs/design-system/` descrevem a paleta Sage. A Etapa 1 atualiza os dois para apontarem para este arquivo.
9. Rótulo novo quebra spec de e2e (3.086 buscas por texto ou papel em 214 specs). Cada etapa de aba atualiza os specs dela.

## 13. Como conferir

```bash
pnpm cercas
```

```bash
pnpm typecheck
```

Para refazer as medições de contraste deste arquivo, as funções são `razaoDeContraste` e `derivarMarca` (`lib/branding/contraste.ts`), `rampaDeSemente` e `compor` (`lib/branding/rampa.ts`).

A conferência de cada etapa é o print real da Clínica Sorriso ao lado do desenho na página /telas, no computador e no celular.

A Clínica Sorriso é criada, simulada e removida por `scripts/nautilus/clinica-sorriso.ts`. Sem argumento ele só lista o que criaria. Gravar no banco de teste depende da ordem do Vinicius.

## 14. O que a Etapa 1 gravou e onde difere da proposta

Feito em 16/11/2026, branch `base-e-etapa-1`.

Onde cada coisa mora:

| O que                                   | Arquivo                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| Tokens, vidro, papéis de tipo           | `app/interface-nova.css`                                                                      |
| Fontes e tema fixo                      | `app/layout.tsx`, `lib/tema-fixo.ts`, `app/fonts/inter-300-700-latin.woff2`                   |
| Menu lateral, cabeçalho da área e barra | `components/nautilus/MenuNovo.tsx` (`TrilhoNovo`, `CabecalhoDoGrupo`, `BarraInferiorNova`)    |
| Cabeçalho da tela                       | `components/nautilus/CabecalhoDaTela.tsx` (`CabecalhoDaTela`, `NoCabecalho`)                  |
| Topo                                    | `components/shell/TopBar.tsx`, `components/nautilus/BarraDePedido.tsx`, `BotaoCriar.tsx`      |
| Controle segmentado                     | `components/ui/controle-segmentado.tsx` (e `components/ui/tabs.tsx` no mesmo desenho)         |
| Lista agrupada, progresso, linha do tempo | `components/ui/lista-agrupada.tsx`, `progresso.tsx`, `linha-do-tempo.tsx`                   |
| Tabela com ações em massa               | `components/ui/table.tsx` (`BarraDeAcoesEmMassa`, `numerico`)                                 |
| Gaveta lateral, folha e janela          | `components/ui/sheet.tsx` (`paralela`), `drawer.tsx` (folha que acompanha o dedo), `dialog.tsx` |
| Régua de passos e estado vazio          | `components/nautilus/IndicadorDePassos.tsx`, `components/empty/EmptyState.tsx`                |
| Medição do contraste                    | `lib/nautilus/base-e.test.ts`                                                                 |
| Vitrine viva                            | `/design` (`app/design/page.tsx`)                                                             |

Decisões tomadas na execução, cada uma com o motivo:

1. Trilho do controle segmentado em vidro cinza (`ds-trilho`), e não no branco de 72%. Sobre o cartão branco o vidro branco some, e a opção ativa, que é branca, sumia junto. O cinza translúcido aparece no cartão e no fundo da página.
2. `--color-ia` aponta para o grau 600, e não para o 500 da seção 4.4. A classe `text-ia` também pinta texto pequeno, e o 500 daria 3,65:1 sobre branco.
3. Menu largo (220 px, com rótulo ao lado do ícone) a partir de 1280 px de janela. Entre 768 e 1279 px ele é um trilho estreito de vidro (84 px), com o nome embaixo do ícone, para o Inbox e as tabelas não perderem 150 px num notebook pequeno ou num tablet deitado.
4. A troca de empresa (`TenantSwitcher`) continua no topo, numa instância só, em vez de abrir pelo nome da empresa no menu (seção 7.1). Duas instâncias (uma no menu, outra no topo do celular) quebrariam 11 specs que a acham pelo `data-testid`. Quem tem uma empresa só não vê diferença.
5. O seletor de idioma continua visível no topo, ao lado do sino. O desenho não o mostra, mas ele é a única porta para trocar o idioma.
6. O contador da fila, dos casos e do chat continua como ponto vermelho no item do menu e da barra do celular, além do número na aba do cabeçalho. O desenho só o mostra na aba, mas o ponto é o aviso que aparece de qualquer área.
7. O hambúrguer do topo no celular saiu. O menu inteiro abre pelo "Mais", em folha (seção 7.3).
8. A folha acompanha o dedo pela alça e pelo cabeçalho, sem biblioteca. Arrastar pelo corpo brigaria com a rolagem da lista; se isso for pedido, a vaul entra.
9. O título do cabeçalho da casca é um `div`, e não `<h1>`, enquanto a tela de baixo ainda escreve o próprio `<h1>`. Cada etapa de aba tira os títulos soltos das telas dela e põe a área em `AREAS_COM_TITULO_NA_CASCA` (`MenuNovo.tsx`).
10. Saudação e data: o `CabecalhoDaTela` já aceita as duas (`saudacao`, `data`), mas a casca não as desenha. A tela Início ainda mostra a saudação dela, e a Etapa 2 passa a usar o cabeçalho.
11. Estado das conexões e botão principal: o cabeçalho aceita `conexoes` e `acao`, e a tela aberta põe o que é dela no lado direito com `NoCabecalho`. Nenhuma tela usa ainda: entra nas etapas das abas.
12. Altura do topo mantida em 56 px (`h-14`), e não os 64 px que a imagem sugere. O Inbox, o quadro do funil e os Casos calculam a própria altura descontando `3.5rem`.
13. Tema fixo: `lib/tema-fixo.ts` (`TEMA_FIXO = "light"`). O botão de tema não desenha em casca nenhuma, incluindo a tarja do painel da plataforma, e o script do `<head>` não lê mais o navegador. O mecanismo antigo continua no código e coberto por teste, com o módulo em `null`. Os specs de e2e do tema escuro pulam enquanto o tema estiver fixo.
14. A Atkinson Hyperlegible Next saiu do repositório. A Atkinson 400 e 700 continua declarada em `app/layout.tsx` sem `preload`, porque o `globals.css` do upstream lê a variável dela; nenhuma tela a usa.
15. Cor da barra do navegador (`themeColor`): o fundo da base E (`FUNDO_DA_BASE_E`, em `lib/nautilus/base-e.ts`), um valor só. Antes saía da régua do upstream, bege.

Pontos da seção 12 que continuam abertos: 2 (cor de empresa sai mais escura que o hex cadastrado), 5 (cor da pessoa 6 na Agenda, para a Etapa 7), 6 (`text-accent` direto sobre o fundo cinza dá 4,21:1; cada etapa de aba troca para o grau 700 onde achar) e 7 (peso do título de tela: 700 pela imagem, a conferir com o Vinicius).

## 15. O que a Etapa 2 gravou (Início: Hoje e Radar)

Feito em 16/11/2026, branch `base-e-etapa-2`.

Onde cada coisa mora:

| O que                                   | Arquivo                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| Tela Hoje                               | `app/app/inicio/page.tsx`, dados em `carregarHoje` (`lib/nautilus/inicio.ts`)             |
| Resumo do topo, por regra               | `lib/nautilus/resumo-do-inicio.ts`                                                        |
| Tela Radar                              | `app/app/radar/page.tsx`, `app/app/radar/_components/RiskRadarList.tsx`                   |
| Valor em risco, etapa e canal do Radar  | `lib/leads/radar-de-risco.ts` (`valor_em_risco`, `parados_por_etapa`)                     |
| Cartão de número e cartão de resumo     | `components/nautilus/CartaoDeNumero.tsx`, `ResumoDoDia.tsx`                               |
| Avatar com selo do canal                | `components/nautilus/AvatarDoContato.tsx`                                                 |
| Atividade ao vivo                       | `components/nautilus/AtividadeAoVivo.tsx`                                                 |
| Saudação e data no cabeçalho            | `lib/nautilus/saudacao.ts`, `CabecalhoDoGrupo` em `MenuNovo.tsx`                          |
| Classes do controle para página de servidor | `components/ui/segmentado-classes.ts`                                                 |

Levantamento: o que o desenho mostra e o que o sistema tinha.

| Bloco do desenho                                 | Situação antes            | O que foi feito                                                                                   |
| ------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------- |
| Saudação e data acima do título                  | existia dentro da tela    | subiu para o cabeçalho da área Início, em Hoje e em Radar                                         |
| Controle Hoje, Semana e Mês                      | faltava                   | `?periodo=`: troca contatos novos e agendados, com comparação contra o mesmo ponto do período anterior |
| Resumo com três ações                            | faltava                   | frase montada por regra e até três ações, cada uma com o número e o lugar onde se resolve         |
| Novos contatos com selo de variação              | faltava                   | contagem de `contacts` (gente, não fundido, não pessoal) no período e no anterior                 |
| Esperando resposta com selo de mais de 1 hora    | existia o total           | conta quem espera há mais de 1 hora e quem está sem responsável                                   |
| Agendados                                        | existia                   | por período, com o selo do que falta confirmar hoje                                               |
| Faturado no mês com anel da meta                 | existia em quantidade     | soma em reais dos negócios ganhos no mês e anel da meta em quantidade de vendas                   |
| Lista de quem espera, com foto, canal e prévia   | existia nome e tempo      | prévia da última mensagem, selo do canal e foto quando o contato tem                              |
| Agenda de hoje em linha do tempo                 | existia em lista          | linha do tempo                                                                                    |
| Funil em barras                                  | faltava                   | negócios abertos por etapa do funil padrão; a etapa de ganho conta os ganhos do mês               |
| Atividade ao vivo                                | faltava no Início         | últimas 24 horas do relatório de atividades, consultadas a cada minuto                            |
| Radar: quatro números                            | existiam três contagens   | entrou o valor em risco, somado por moeda                                                         |
| Radar: lista com filtro, etapa, canal e dono     | existia sem isso          | filtro por risco, etapa, canal e primeiro nome do dono                                            |
| Radar: em voo e parados por etapa                | em voo misturado na lista | cartão próprio para cada um                                                                       |

Decisões tomadas na execução:

1. O cartão do topo se chama "Resumo do dia" e "Resumo do radar", e não "Resumo da IA". A frase é montada por regra, sem chamar o modelo, e o que a IA não escreveu não leva o nome dela. O desenho também cita o assunto das mensagens ("3 delas perguntaram o preço do clareamento"), que só o modelo sabe dizer.
2. O quarto número é "Vendido no mês": a soma dos negócios ganhos, com o anel da meta em quantidade de vendas. O desenho mostra "Faturado no mês" contra uma meta em reais. Meta em dinheiro não existe (`crm_metas.indicador` só aceita `vendas_ganhas` e `agendas_por_dia_util`) e pede migration. "Faturado" já é o nome do número da tela de Faturamento, que soma comandas.
3. O controle de período usa "Dia, Semana, Mês", e não "Hoje, Semana, Mês": a aba da área já se chama Hoje, e os dois controles ficam um embaixo do outro no celular.
4. O título das duas telas é "Início", com as abas Hoje e Radar ao lado. O desenho do Radar mostra o título "Radar". Vale a regra do cabeçalho (seção 8): o título é o da área.
5. No celular a saudação fica acima do título, como no computador. O desenho do celular a mostra abaixo.
6. O Radar não tem "Mandar retorno para os N" nem "Distribuir os N para a equipe". As duas são ações em massa que o sistema não tem: não há rota para agendar retorno por uma pessoa nem para distribuir agora. O resumo do Radar leva ao funil. "Assumir" em cada linha continua.
7. Tarefas de hoje continua no Início, abaixo da agenda, e aparece só quando há tarefa. Os avisos saíram do miolo: o sino do topo é a porta deles. Negócios parados virou frase e ação do resumo, com a porta do Radar. Os primeiros passos viraram uma faixa de uma linha.
8. A porta do painel do gestor foi para o cabeçalho, ao lado do controle de período.
9. A atividade ao vivo consulta o relatório a cada minuto. Não abre conexão em tempo real.
10. A lista do Radar pede 200 itens à rota (o teto dela), mostra 8 e cresce de 20 em 20. Com os 50 de antes, os negócios em voo, que vêm por último, ficavam de fora numa empresa com muito negócio parado.

## 16. O que a Etapa 3 gravou (aba Conversas)

Feito em 16/11/2026, branch `base-e-etapa-3`. Oito telas: Conversas, conversa aberta, Chat da equipe, Respostas rápidas, Conexões, canal oficial, modelos do canal oficial e Nuvemshop.

Onde cada coisa mora:

| O que                                        | Arquivo                                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Título e pílulas de conexão do cabeçalho     | `CabecalhoDoGrupo` em `components/nautilus/MenuNovo.tsx`, regra em `lib/channels/pilulas-de-conexao.ts` |
| Tela que mora dentro de outra (sem aba)      | campo `dentro` em `lib/nautilus/menu-novo.ts`                                             |
| Caixa de entrada em três cartões             | `components/inbox/InboxLayout.tsx`, `InboxFilters.tsx`, `ConversationListItem.tsx`        |
| Negócio preso ao cabeçalho da conversa       | `components/inbox/NegocioDoCabecalho.tsx`                                                 |
| Chat da equipe                               | `app/app/equipe/` (`_client`, `_lista`, `_mensagem`, `_campo`, `_regras`)                 |
| Respostas rápidas: biblioteca e editor       | `app/app/templates/_components/` (`ListaDeRespostas`, `EditorDaResposta`, `useEditorNaUrl`) |
| Conexões: lista agrupada e detalhe           | `components/connections/` (`MolduraDeConexoes`, `ListaDeCanais`, `canais-da-lista.ts`, `PecasDoDetalhe`) |
| Nuvemshop dentro de Conexões                 | `components/connections/MolduraDaLoja.tsx`, `app/app/integrations/nuvemshop/page.tsx`     |

Decisões tomadas na execução:

1. O título das quatro telas é "Conversas", com as abas ao lado, também no celular. Os desenhos do celular mostram o nome da tela ("Respostas rápidas", "Conexões") e nenhuma aba. Vale a regra do cabeçalho (seção 8).
2. A Nuvemshop, o canal oficial e os modelos dele não têm aba: moram em Conexões e acendem a aba dela. A Nuvemshop continua no "Mais" do celular e no catálogo. A linha dela na lista de Conexões só aparece quando a integração está configurada na instalação.
3. As pílulas de conexão saem dos canais de verdade: uma por marca (WhatsApp, Instagram), com o pior estado entre os canais dela. Empresa sem canal não ganha pílula. Canal pausado pelo operador não derruba a pílula.
4. "Nova conversa", "Novo canal", "Nova resposta" e "Conectar canal" são o botão principal de cada tela, no cabeçalho. No celular fica só o "+".
5. A faixa do negócio mostra título, valor, etapa e funil do negócio aberto mais recente do contato, e leva a ele. A trilha de etapas e o dono do desenho não entraram: a rota leve de negócios do contato não traz a lista de etapas. Mudar a etapa continua no bloco "Negócio" da direita.
6. (Revogado no lote 4, seção 28: a fila é uma linha só, com quatro abas.) A aba ativa dos filtros da caixa (Fila, Minhas, Todas) é uma pílula azul clara desenhada por trás do texto, sem mudar a largura das abas: as seis seguem cabendo em duas linhas na coluna de 272px. O desenho mostra quatro abas; o sistema tem seis (Automático, Fechadas e Arquivadas a mais) e nenhuma saiu.
7. Na conversa aberta ficaram os botões que o sistema tem (Assumir, buscar, Mais ações). "Ligar", "WhatsApp" e "IA liga" do desenho aparecem só para quem tem telefonia e voz ligadas, no lugar onde já estavam. A linha de atalhos acima do campo de escrever ("Tabela de preços", "Endereço da clínica") não foi feita: as respostas rápidas entram pela barra do campo, como antes.
8. O painel da direita virou cartões soltos sobre o fundo, sem borda. Os títulos "Copiloto" e "Contato" continuam fora do cartão, e os módulos que a pessoa escolheu (carteira, etiquetas, negócio) seguem todos lá.
9. O editor de resposta rápida abre no lugar da biblioteca, pelo endereço (`?nova=1`, `?editar=<id>`), com a prévia "Como o cliente recebe". "Usada N vezes" e a variável de data não entraram: o sistema não conta uso nem conhece essa variável.
10. Em Conexões a fileira de abas por tipo virou a lista da esquerda. Os endereços antigos (`?aba=`, `?sub=`) continuam valendo, e `?canal=` escolhe o número. Da Nuvemshop só existe o que a tela já tinha: estado, escopos, webhooks e desconectar. Contagens, "Sincronizar agora", mensagens automáticas e a regra do funil não existem no sistema.

## 17. O que a Etapa 4 gravou (aba Clientes)

Feito em 16/11/2026, branch `base-e-etapa-4`. Dezesseis telas: quadro do funil, lista de funis, etapas do funil, contatos, resumo do contato, ficha, tarefas, planos de tarefa, chamadas, campanhas de ligação, produtos, propostas, comandas, empresas e pessoas, importações, prospecção e "Mais".

Onde cada coisa mora:

| O que                                         | Arquivo                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Abas da área e quantas cabem                  | grupo `clientes` em `lib/nautilus/menu-novo.ts` (`rotulos`, `maximoDeAbas`, `hub`)                                 |
| Clientes abre no quadro                       | `app/app/kanban/page.tsx` (redireciona ao funil padrão; `?gerenciar=1` mostra a lista de funis)                    |
| Seletor de funil, visões e resumo do quadro   | `app/app/pipelines/[id]/_client.tsx`                                                                               |
| Coluna, cartão, filtros e esqueleto do quadro | `components/kanban/` (`StageColumn`, `KanbanCard`, `FilterBar`, `EsqueletoDoQuadro`)                               |
| Lista de contatos e resumo ao lado            | `components/contacts/ContactsTable.tsx`, `PreviaDoContato.tsx`, `SeloDaOrigem.tsx`                                 |
| Ficha do contato                              | `app/app/contacts/[id]/_client.tsx`, `components/nautilus/FichaUnica.tsx`, `components/contacts/dados-da-ficha.ts` |
| Tarefas e planos                              | `app/app/tasks/_components/`, `app/app/tasks/planos/_client.tsx`                                                   |
| Chamadas e o resumo da semana                 | `app/app/calls/_client.tsx`, `_resumo.ts`, `campanhas/_client.tsx`                                                 |
| Produtos, propostas e comandas                | `app/app/products/`, `app/app/proposals/`, `app/app/comandas/`                                                     |
| Empresas, pessoas e importações               | `app/app/companies/_moldura.tsx`, `_painel.tsx`, `app/app/people/`, `app/app/imports/`                             |
| Prospecção                                    | `app/app/prospecting/_client.tsx`                                                                                  |
| "Mais" em cartões                             | `components/shell/NavHub.tsx` (prop `semTitulo`), `app/app/crm/page.tsx`                                           |

Decisões tomadas na execução:

1. As abas são Funil, Contatos, Tarefas, Produtos, Chamadas e "Mais" (o grupo aceita cinco abas, as outras áreas seguem com quatro). A tela aberta que não tem aba aparece como aba a mais, pela regra da seção 8. "Mais" é o antigo "Tudo de Clientes", agora em cartões, e continua listando também as telas que têm aba.
2. O seletor de funil fica no começo da faixa do quadro, e não no cabeçalho da casca: uma peça só serve computador e celular. (Revogado no lote 4, seção 28: a partir de 1400px ele vai para o cabeçalho.) Com um funil só, vira link para a lista.
3. A coluna do quadro é branco translúcido, sem `ds-vidro`: desfoque num ancestral desloca o cartão durante o arraste. No celular as colunas seguem todas montadas, com uma faixa de etapas para pular entre elas.
4. O cartão do negócio não mostra foto, canal nem "Origem", e os avisos ("parado há N dias", "IA atendendo") seguem na faixa que já existia. "Campos do cartão" não foi feito: não há configuração por usuário.
5. Em Contatos o nome leva à ficha e o avatar (ou o resto da linha) abre o resumo ao lado. Os nomes "Adicionar contato" e "Tag:" ficaram, porque as specs procuram por eles. Dona, negócio aberto, total de contatos e foto não entram na lista: a rota não devolve.
6. Na ficha, as ações à vista são a conversa e "Editar"; o resto fica em "Mais ações". O tempo na etapa aparece em selo neutro, sem a régua de risco do Radar (trocado no lote 3: selo âmbar quando o negócio está parado, seção 27).
7. Tarefas mantém "Criar tarefa" e as faixas do sistema (Atrasadas, Hoje, Esta semana, Mais tarde, Sem prazo, Encerradas). O calendário não aparece no celular. A lista de tarefas do painel do negócio e da conversa usa o mesmo arquivo e também mudou de cara.
8. Os quatro números de Chamadas são calculados da lista carregada (as 50 mais recentes) e o cartão avisa quando ela não alcança a semana inteira. A ligação aberta fica ao lado da lista, não em janela.
9. Em Produtos o interruptor "IA pode citar" é o campo `ativo`, que também tira o produto do seletor de propostas. Filtro por categoria e por visibilidade não existem na busca do servidor.
10. Propostas contam por situação só o que a lista carregou. Comandas ganharam Abertas, Finalizadas e Canceladas e a faixa de atendimentos sem comanda, que abre a lista numa gaveta.
11. Empresas, Pessoas e Importações dividem uma moldura com três opções. No computador a empresa abre ao lado da lista; no celular o toque vai à ficha.
12. Prospecção não tem mapa nem "Abordar N selecionadas": os passos são Encontrar, Preparar e Acompanhar, que é o que o sistema faz. O resultado continua tabela.
13. Etapas do funil recebeu só a moldura. O miolo (etapas, mapeamento, vocabulário, motivos) segue no desenho antigo, assim como Lista e Calendário do funil, o dossiê do negócio e `app/app/leads/[id]`.

O que o desenho mostra e o sistema não tem (fica para decisão): busca e contagem por cartão no "Mais", "Módulos extras" com liga e desliga, resumo do contato pela IA, "IA liga" para contato, "Aplicar a um negócio" nos planos, contador de uso de plano, andamento da campanha de ligação no cartão, nome do contato em propostas e comandas, e pessoas e negócios na linha da empresa.

## 18. O que a Etapa 5 gravou (aba Divulgar)

Feito em 16/11/2026, branch `base-e-etapa-5`. Quatro telas: Campanhas com a campanha aberta, nova campanha, Automações e o editor de automação. Configuração de campanhas, edição de campanha e as abas Receber dados, Contatos recebidos e Atividade receberam a moldura.

Onde cada coisa mora:

| O que | Arquivo |
| --- | --- |
| Lista à esquerda e campanha aberta à direita | `app/app/campaigns/_components/MolduraDeCampanhas.tsx`, `ListaLateralDeCampanhas.tsx`, `app/app/campaigns/[id]/_client.tsx` |
| Botões do cabeçalho de Campanhas | `app/app/campaigns/_components/AcoesDoCabecalho.tsx` |
| Nova campanha e edição | `app/app/campaigns/new/_client.tsx`, `[id]/edit/_client.tsx` |
| Abas internas, modelos e grade de automações | `app/app/webhooks/_components/WebhooksClient.tsx`, `RulesTab.tsx` |
| Editor de automação | `app/app/webhooks/automacoes/[id]/` (`DesignerDeAutomacao`, `CanvasDaAutomacao`, `CaixaDaAutomacao`, `PaletaDaAutomacao`, `PainelDaCaixa`) |

Decisões tomadas na execução:

1. `/app/campaigns` abre a primeira campanha da lista à direita, no computador. `/app/campaigns/[id]` mostra a mesma lista com a campanha do endereço. No celular a lista e a campanha são telas separadas. O filtro de situação viaja no endereço (`?situacao=`).
2. Os números da campanha são os que a rota de métricas devolve: Na lista, Enviadas, Entregues, Lidas e Responderam (no e-mail, Abertos, Clicaram e Devolvidos). "Negócios" não existe. "Quem respondeu" lista quem respondeu pelo nome, sem o texto da resposta e sem "virou negócio".
3. Na nova campanha a régua tem os quatro passos reais (Público, Mensagem, Ritmo, Revisar), com a cara do `IndicadorDePassos`. A prévia ao lado da mensagem aparece só no texto livre do WhatsApp. Teste A/B e "Escrever com IA" não existem.
4. "Nova campanha" e "Configuração" ficam no cabeçalho da casca. Dentro da nova campanha e da edição o cabeçalho não leva botão, para ninguém sair do formulário sem querer.
5. O selo da campanha em envio diz "Enviando", que é o texto do sistema.
6. Em Automações as quatro abas internas continuam (`?aba=`), agora em trilho com ícone. "Comece de um modelo" usa os modelos que já existiam e some no celular. O cartão mostra "rodou N vezes" com o total, porque a lista não devolve a contagem da semana.
7. O gatilho no cartão é a frase que o sistema já tinha, sem o prefixo "Quando:". Lápis e lixeira continuam no cartão.
8. No editor não há `ds-vidro`: barra, paleta e painel são cartões brancos, para o arraste das caixas não sair do lugar. Salvar e ligar seguem separados, e "Testar" não existe.
9. O rótulo do passo no `IndicadorDePassos` agora corta com reticências quando não cabe (quatro passos em 390 de largura invadiam o vizinho).

O que o desenho mostra e o sistema não tem (fica para decisão): teste A/B, "Escrever com IA", negócios gerados pela campanha, texto da resposta em "Quem respondeu", excluir campanha, contagem de execuções da semana, "Testar" e "Salvar e ligar" num botão só.

## 19. O que a Etapa 6 gravou (aba IA)

Feito em 16/11/2026, branch `base-e-etapa-6`. Dezoito telas: Agentes e novo agente, Acompanhar e Execuções, Follow-ups, Conhecimento (materiais, revisão) e Memória, Casos e Alertas, Sugestões da IA, Uso e orçamento, Skills e Roteadores, Chaves e Modelos, Aviso no WhatsApp, Fluxos de atendimento e "Mais".

Onde cada coisa mora:

| O que | Arquivo |
| --- | --- |
| Abas da área e telas que moram dentro de outra | grupo `ia` em `lib/nautilus/menu-novo.ts` (`maximoDeAbas`, `dentro`, `rotulos`) |
| "Mais" em lista de duas colunas | `components/shell/NavHub.tsx` (prop `emLista`), `app/app/ai/page.tsx` |
| Lista de agentes | `app/app/ai/agents/_components/AgentsList.tsx`, `AgentCard.tsx` |
| Acompanhar, Execuções e Roteamento | `app/app/ai/acompanhar/` (`page.tsx`, `_fileira.tsx`), `app/app/ai/runs/_components/` |
| Uso e orçamento | `app/app/ai/usage/`, `components/ai/BudgetCard.tsx`, `UsageChart.tsx` |
| Follow-ups | `app/app/ai/followups/_components/FlowsList.tsx`, `QueueTab.tsx`, editor em `[id]/_components/` |
| Conhecimento, Revisão e Memória | `app/app/ai/knowledge/` (`_fileira.tsx`), `app/app/ai/memory/`, `components/ai/KnowledgeSourceCard.tsx` |
| Skills e Roteadores | `app/app/ai/skills/`, `app/app/ai/routers/` (`[id]/_desenho.tsx`) |
| Casos e Alertas | `app/app/ai/cases/_components/` (`CaseList`, `CaseDetail`, `FileiraDeCasos`), `app/app/ai/inbox/` |
| Sugestões, Aviso e Fluxos | `app/app/ai/proposals/`, `app/app/ai/cases/avisos/`, `app/app/ai/atendimento/` |
| Chaves e Modelos | `app/app/ai/credentials/` (`_moldura.tsx`), `app/app/ai/providers/_components/` |

Decisões tomadas na execução:

1. As abas são Agentes, Acompanhar, Follow-ups, Conhecimento, Casos e "Mais". Revisão e Memória moram em Conhecimento, Alertas em Casos, Execuções e Roteamento em Acompanhar, e Modelos ao lado de Chaves: em cada grupo há uma fileira de links no alto para alternar.
2. "Mais" é uma lista agrupada em duas colunas, com o "Avançado" recolhido como já era.
3. A lista de agentes tem nome, modelo, situação, tipo, prioridade e os botões Testar e Editar. Conversas, "resolveu sozinho", "passou para pessoa", custo, canal, o período de 7 e 30 dias e "Quem atende o quê" não entraram: a lista não devolve esses dados. O novo agente continua em passos, sem a criação por conversa.
4. Acompanhar mostra respostas da IA, passagens para pessoa e gasto do mês. Funil das conversas, perguntas mais comuns e "resolveu sozinha" não existem. Execuções pode agrupar por tipo, somando só as linhas carregadas.
5. Uso e orçamento ganhou o limite com barra, os seis números e o gasto por dia em barras. Previsão de fechamento e custo por agente não existem.
6. Em Follow-ups a entrada continua sendo a lista de fluxos, com os modelos prontos no topo. A "Fila de hoje" do desenho pede o texto da mensagem e a ação de mandar agora, que o sistema não tem. O editor segue canvas com arraste, em cartões brancos.
7. Conhecimento tem os materiais em cartões e, ao lado, o teste de busca no acervo que já existia no atendimento: mostra os trechos encontrados, não uma resposta escrita. Cada pergunta usa a chave de IA da empresa, como já era.
8. A Memória mostra o documento da casa com a versão publicada e os aprendizados em lista. A aprovação de aprendizado sugerido continua em Sugestões da IA.
9. Skills ficam em instaladas e catálogo, sem categoria nem "Por agente". O roteador ganhou um desenho só de leitura no topo do editor.
10. Casos virou quadro de três colunas (aguardando você, aguardando o cliente, concluídos), com o caso aberto ao lado. Alertas tem filtro por gravidade e mantém a ordem dos mais graves primeiro.
11. Sugestões são cartões com Aprovar e Ignorar. Editar a mensagem antes de aprovar não existe.
12. Aviso no WhatsApp continua com um destinatário por empresa, sem prévia em balão. Fluxos de atendimento segue sendo a lista de roteiros: menu numerado, árvore e prévia não existem.
13. Chaves ficam em cartões com a mesma máscara de antes, e os formulários abrem em gaveta. O botão segue "Adicionar credencial".
14. No celular a régua de passos mostra o nome só do passo atual; os outros ficam no número.

O que o desenho mostra e o sistema não tem (fica para decisão): desempenho por agente e "Quem atende o quê", novo agente por conversa, funil das conversas e perguntas mais comuns, fila de follow-ups do dia, resposta escrita no teste de conhecimento, categoria de skill, respostas prontas no caso, mensagem editável na sugestão, lista de quem recebe o aviso, menu numerado e árvore de fluxos, previsão de fechamento e custo por agente.

## 20. O que a Etapa 7 gravou (aba Agenda)

Feito em 17/11/2026, branch `base-e-etapa-7`. Três telas: Agenda, Tipos de horário e Avisos de agendamento.

Onde cada coisa mora:

| O que | Arquivo |
| --- | --- |
| Nomes das abas | grupo `agenda` em `lib/nautilus/menu-novo.ts` (`rotulos`) |
| Tela da Agenda, faixa de navegação e controles no cabeçalho | `app/app/agenda/_client.tsx` |
| Números do topo | `components/agenda/NumerosDaAgenda.tsx`, `numeros-do-periodo.ts` |
| Grade, legenda e lista do dia | `components/agenda/GradeDaAgenda.tsx`, `LegendaDaAgenda.tsx`, `ListaDoDia.tsx` |
| Selo e painel do Google Agenda | `app/app/agenda/_components/CartaoDaConexaoGoogle.tsx` |
| Tipos de horário | `app/app/settings/tenant/agenda/_client.tsx` |
| Avisos de agendamento | `app/app/agenda/avisos/_components/AvisoDeAgendamento.tsx` |

Decisões tomadas na execução:

1. As abas são Agenda, Tipos de horário e Avisos. O nome que a empresa deu à agenda continua num `<h2>`, à vista quando ela escolheu um.
2. Os modos são Dia, Semana e Mês, os que o sistema tem. "Dia por pessoa" não existe. "Hoje", o controle de modo e "Marcar horário" ficam no cabeçalho a partir de 1280px; abaixo disso o controle desce para a faixa de navegação.
3. São três números no topo, contados nos compromissos que a tela já carregou para o período da grade: horários de hoje (ou do período, quando hoje não está nele), a confirmar e faltas. Ocupação não entrou: a tela não sabe a capacidade.
4. A cor do bloco é de quem atende, pela paleta da Agenda. O compromisso carregado não traz o tipo, então não há cor por tipo, e a legenda lista as pessoas. Aguardando confirmação tem borda tracejada âmbar.
5. "Resumo da IA" com "Oferecer encaixe", "Vagou" e o selo "pela IA" não existem.
6. O Google Agenda conectado vira um selo verde que abre a conta e as ações. Sem conexão, continua a faixa inteira.
7. No celular, a visão de dia mostra a lista do dia em cartão e a grade logo abaixo, porque é nela que se toca num horário vazio.
8. Em Tipos de horário a lista fica à esquerda e o tipo aberto à direita, com os mesmos campos e o mesmo salvar. Nada abre sozinho. O ponto na linha diz só ativo (azul) ou desativado (cinza): o tipo não tem cor gravada. Regras gerais e Contas Google são seções que abrem, abaixo da lista.
9. Avisos de agendamento continua com um interruptor e um número só. Não há prévia em balão nem tabela de quem recebe o quê. O silêncio das 22h às 7h aparece como frase, porque é regra fixa.
10. O cabeçalho do dia na grade usa três letras ("seg 16").

O que o desenho mostra e o sistema não tem (fica para decisão): ocupação, encaixe pela IA em horário vago, visão por pessoa, cor por tipo, "IA pode marcar" por tipo, jornada da equipe em grade, três interruptores de aviso e quem recebe o quê.

## 21. O que a Etapa 8 gravou (aba Resultados)

Feito em 17/11/2026, branch `base-e-etapa-8`. Onze telas: Painel, Desempenho, Anúncios (Meta, Google e por campanha), Faturamento, Honorários, Evolução da IA, Atividades, Histórico e "Mais".

Onde cada coisa mora:

| O que | Arquivo |
| --- | --- |
| Abas da área e telas que moram dentro de outra | grupo `resultados` em `lib/nautilus/menu-novo.ts` (`rotulos`, `dentro`, `maximoDeAbas`) |
| "Mais" em lista de duas colunas | `app/app/analise/page.tsx` (`NavHub` com `emLista`) |
| Painel | `app/app/painel/page.tsx` |
| Desempenho | `app/app/metrics/_components/` (`MetaDoMesPanel`, `AtritoPanel`, `CsatPanel`, `PerdasPanel`) |
| Anúncios | `app/app/ads/` (`_fileira.tsx`, `_periodo.tsx`, `meta/`, `google/`, `campanhas/`) |
| Faturamento e Honorários | `app/app/faturamento/` (`_fileira.tsx`, `_lancamentos.tsx`), `app/app/honorarios/` |
| Evolução da IA | `app/app/ai/evolution/_client.tsx`, `components/ai/EvolutionTimeline.tsx`, `EvolutionGaps.tsx` |
| Atividades e Histórico | `app/app/activities/` (`_fileira.tsx`, `_components/pecas.tsx`), `app/app/audit/_client.tsx` |

Decisões tomadas na execução:

1. As abas são Painel, Desempenho, Anúncios, Faturamento, Evolução da IA e "Mais". Google e Por campanha moram em Anúncios, Honorários em Faturamento e o Histórico em Atividades, com uma fileira para alternar. A fileira só mostra o que a pessoa pode abrir (o Histórico é de gerente para cima, Honorários depende do módulo).
2. Regra desta aba: número só com base. Nada é somado, projetado ou comparado na tela. O que a rota não devolve fica de fora.
3. No Painel, o período (Hoje, Esta semana, 30 dias) vai para o cabeçalho a partir de 1024px. A meta fica no topo em barra. São oito cartões de número, os que a tela já tinha. Não há "Resumo da IA", lista "Precisa de alguém agora" (só chegam o total e a hora da mais antiga), meta pessoal nem os gráficos por dia e de 30 dias.
4. Em Desempenho a primeira meta vai num anel e as demais em barra. Os quatro pares de custo ficam em cartões de duas colunas, com as linhas de custo embaixo do número. O funil mostra os abertos por etapa, sem conversão nem tempo entre etapas. O período é o das rotas, 30 dias fixos. Não há projeção de vendas nem recuperação.
5. Em Anúncios as três rotas continuam separadas: não existe a tela com Meta e Google lado a lado. A tela da Meta não tem total, porque a rota devolve só as linhas. Por campanha mostra os quatro números do relatório e, abaixo de 1280px, cada campanha em cartão com o caminho até a venda. Não há anúncio aberto com o criativo.
6. Em Faturamento os quatro números saem por moeda, em duas colunas até 1536px (o valor com centavos não cabe em quatro). O extrato é separado por dia, sem soma por dia. O novo lançamento abre em gaveta pelo botão do cabeçalho. Não há "A receber", "Atrasadas", "Cobrar no WhatsApp", plano de contas nem repetição mensal.
7. Em Honorários o contrato aberto mostra as parcelas com a contagem das pagas. O selo segue "pago" ou "pendente".
8. A Evolução da IA fica em três colunas (aprendeu, fez, mudou), com o custo embaixo, a linha do tempo e os rankings de assuntos e skills. O período continua em duas datas. Não há mês contra mês, assunto aberto nem selo de efeito.
9. Atividades tem os três cartões de origem, as barras por dia, quem fez, o que foi feito e a linha do tempo por dia, com período de 7, 30 e 90 dias.
10. O Histórico é uma lista por dia. A rota devolve o identificador de quem fez e a ação em código: a linha mostra o tipo de autor, o começo do identificador e o código num selo. A frase legível do desenho não existe.
11. `components/nautilus/ComPergunta.tsx` foi apagado: ficou sem uso depois que as perguntas saíram de cima dos painéis de Desempenho.

O que o desenho mostra e o sistema não tem (fica para decisão): resumo escrito pela IA, pendências com ação, meta pessoal, séries por dia e de 30 dias no Painel, projeção e período variável em Desempenho, Meta e Google na mesma tela, criativo do anúncio, contas a receber, mês contra mês na Evolução e a frase legível no Histórico.

## 22. O que a Etapa 9 gravou (aba Ajustes)

Feito em 17/11/2026, branch `base-e-etapa-9`. Trinta e cinco telas: o índice e a configuração guiada; perfil, segurança, notificações e app no celular; organização, marca, financeiro, plano, metas e recuperação; tags, central de ajuda, e-mail, Instagram, chat do site, Meta Ads e conversões; equipe, convite, distribuição e automações; recursos opcionais, extensões, API, assistente externo, servidor MCP externo, dados externos, atualização e agência; ligações, LGPD, propostas e modelos de proposta.

Onde cada coisa mora:

| O que | Arquivo |
| --- | --- |
| Título de nível 1 de toda área | `AREAS_COM_TITULO_NA_CASCA` em `components/nautilus/MenuNovo.tsx`, cobrado por `tests/unit/base-e-titulo-da-casca.test.ts` |
| Índice "Todos os ajustes" | `components/nautilus/IndiceDeAjustes.tsx`, `app/app/settings/page.tsx` |
| Esqueleto das telas de ajuste | `components/nautilus/EsqueletoDeAjuste.tsx`, `lib/nautilus/esqueletos-de-ajuste.ts` |
| Fileiras de telas irmãs | `app/app/settings/profile/_irmas.tsx`, `app/app/settings/tenant/_irmas.tsx`, `app/app/team/_irmas.tsx`, `components/recursos-opcionais/FileiraDeTelas.tsx`, `app/app/settings/tenant/proposals/_moldura.tsx` |
| Equipe em cartões e modo Permissões | `app/app/team/_components/TeamMembersClient.tsx` |
| Caminho do cliente novo | `app/app/settings/atendimento/_caminho.tsx` |

O padrão das telas de ajuste: sem título próprio (a casca escreve "Ajustes" e, ao lado, a aba com o nome da tela e a volta para "Todos os ajustes"); um `<h2>` só para leitor de tela com o nome antigo; um cartão por assunto; liga e desliga em interruptor com o texto à esquerda; o botão principal no cabeçalho quando a tela tem um único salvar, e dentro de cada cartão quando tem vários.

Decisões tomadas na execução:

1. Correção das etapas anteriores: Divulgar, IA, Agenda e Resultados tinham ficado sem título de nível 1, porque as telas perderam o `<h1>` e a área não entrou na lista da casca. A lista agora tem as oito áreas e a cerca nova reprova a falta e a duplicação em toda a área logada.
2. O índice virou listas agrupadas em duas colunas, com a busca em pílula e "Configuração guiada" no cabeçalho. As abas Conta, Empresa, Canais, Equipe e Avançado do desenho não entraram: a casca mostra a tela aberta, e os grupos já estão na página. Não há "Falta configurar" no índice nem o valor atual à direita de cada linha: o índice não recebe esses dados.
3. Pares de telas ganharam fileira para alternar: Perfil e Segurança; Notificações e App no celular; Organização e Marca; Financeiro e Plano e cobrança; Metas e Recuperação; Equipe e Distribuição; Recursos opcionais e Extensões; API e Assistente externo; Propostas e Modelos de proposta. A fileira só mostra a irmã que a pessoa pode abrir.
4. Segurança, zona de perigo, art. 15, LGPD, atualização, plano e cobrança e tudo que mostra token ou senha receberam só moldura. Nenhuma regra, confirmação, texto legal ou condição de exibição de segredo mudou.
5. Equipe mostra as pessoas em cartões, com o modo Permissões em tabela (a tabela que já existia). A grade de marcas por área do desenho não entrou: o menu de cada pessoa depende de dados que não chegam à tela.
6. Distribuição ganhou o caminho do cliente novo em desenho (cliente, modo escolhido, quem pode receber). O passo da IA de recepção ficou de fora.
7. Financeiro tem uma régua de links para as seções, com visto na que já tem item. Não virou assistente em passos, e as formas de pagamento continuam de nome livre.
8. Marca ganhou a prévia clara e escura com as cores que o sistema já calcula. Recuperação mostra os passos em cartões, com a prévia montada pela função que monta a mensagem de verdade, marcada como exemplo.
9. Chat do site tem três passos (Aparência, Colar no site, Testar). E-mail e Meta Ads continuam formulário único.
10. Conversões e Atualização, as maiores, receberam só moldura.
11. Em Tipos de horário e nas telas de ajuste, o esqueleto deixou de desenhar título e respiro. A tela de etapas do funil reserva a altura da estatística de cada etapa enquanto ela carrega (antes a linha crescia e a tela pulava, CLS 0,125).

O que o desenho mostra e o sistema não tem (fica para decisão): valor atual e pendências no índice, sessões abertas com sair por sessão, QR do app, histórico e divisão das metas por pessoa, resultado da recuperação, criar tag pela tela, última mensagem do Instagram, lista de contas do Meta Ads, permissões por área, busca nos recursos, criação de token em passos, teste de ligação e os números do topo da LGPD. Ficaram sem conversão, por estarem fora de `/app`: o painel do dono da plataforma e as telas públicas.

## 23. O que a Etapa 10 gravou (telas sem desenho)

Feito em 17/11/2026, branch `base-e-etapa-10`. Dois blocos fora da casca do CRM: as telas públicas (entrar, continuar acesso, esqueci a senha, nova senha, verificação em duas etapas, recuperação por código, cadastro, descadastro e central de ajuda pública) e o painel do dono da plataforma (`/admin`, a casca e cerca de trinta telas). As seis telas de Ajustes que o plano listava nesta etapa (propostas, modelos, servidor MCP externo, dados externos e atualização) entraram na Etapa 9.

Onde cada coisa mora:

| O que | Arquivo |
| --- | --- |
| Moldura das telas de acesso | `components/auth/MolduraDeAcesso.tsx`, `app/(public)/layout.tsx` |
| Central de ajuda pública | `app/ajuda/[org]/page.tsx`, `[slug]/page.tsx` |
| Casca e menu do painel | `components/admin/AdminShell.tsx`, `AdminSidebar.tsx` |
| Caixa de entrada do painel | `app/admin/(protected)/inbox/_components/MolduraDaCaixa.tsx` |

Regras desta etapa:

1. Fora de `/app` não há casca do CRM. Cada página mantém o seu `<h1>` e o botão principal fica na própria página, sem `NoCabecalho`.
2. Não há desenho aprovado: as telas seguem as seções 1 a 11 e o jeito das telas de Ajustes.
3. Só moldura. Nenhum fluxo, redirecionamento, validação, confirmação, justificativa, texto de segurança ou legal, nome ou `autocomplete` de campo mudou.

Decisões tomadas na execução:

1. As sete telas de acesso dividem uma moldura: fundo do sistema, cartão branco central de 28rem, sombra, sem borda, também no celular. O título usa `ds-titulo-de-cartao`, porque é cabeça de um cartão estreito.
2. Descadastro usa a mesma moldura. A central de ajuda usa título de tela, artigos em lista agrupada e o artigo em coluna de leitura.
3. `MfaEnrollModal`, `RecoveryCodesPanel` e `TOTPInput` também aparecem dentro do CRM (Ajustes, Segurança): só as classes mudaram.
4. O menu do painel segue o desenho do menu do CRM (painel claro, item ativo em pílula azul), com os mesmos destinos, ordem e regras. A tarja do modo plataforma não mudou.
5. No painel, números em `CartaoDeNumero`, tabelas em cartão com rolagem interna, vazio em `EmptyState`, selos em `Badge`. O alerta do número virou selo, e a cor de estado da saúde da empresa saiu da borda e ficou no selo.
6. A caixa de entrada do painel passou de três colunas fixas a cartões; no celular aparece a lista ou a conversa.
7. As abas desativadas da empresa ("em breve") deixaram de receber clique.
8. Em Alertas (aba IA), o esqueleto ganhou uma linha e a contagem da aba guarda o lugar enquanto carrega: a tela pulava no celular (CLS 0,148).

## 24. O que a Etapa 11 gravou (qualidade)

Feito em 17/11/2026, branch `base-e-etapa-11`. Não é etapa de tela: é a passada de conferência sobre as Etapas 1 a 10.

O que foi medido:

| O quê | Como | Resultado |
| --- | --- | --- |
| Telas de `/app` | `scripts/nautilus/auditar-interface-nova.mjs --so todas`, computador e celular | 208 telas, nenhuma com problema |
| Telas que abrem sem entrar em conta | `scripts/nautilus/auditar-telas-publicas.mjs` (novo), computador e celular | 24 telas, nenhuma com problema |
| Vidro em celular fraco | processador 6 vezes mais lento, rolagem de 3 segundos em Início, Conversas, Contatos e Ajustes, com o vidro ligado e desligado | mediana de 16,7 ms por quadro com o vidro ligado, no máximo 2 quadros acima de 33 ms em 180 |
| Regras da seção 4 do plano | varredura por padrão do desenho antigo e conserto mecânico | 153 arquivos, só troca de classe |

O que a passada de regras trocou:

1. Caixa de conteúdo com borda dura: dentro de cartão, janela ou folha virou bloco suave sem borda (`bg-surface-elevated`); no nível da página virou cartão; aviso de estado perdeu a borda e usa os tokens de estado. Cerca de 220 ocorrências.
2. `transition-all` saiu do código (barras de prazo da LGPD e a busca rápida).
3. Rótulo em maiúsculas espaçadas virou texto normal (cerca de 40).
4. Títulos no tamanho antigo passaram para `ds-titulo-de-cartao` ou `ds-titulo-de-tela`.

O que ficou de propósito: contorno de campo de formulário, de caixa de código e de opção selecionável (o contorno marca a escolha); divisória de lista; borda tracejada de área de soltar; etiqueta em cartão arrastado.

O que pede decisão e não foi mexido:

- Lista reordenável de etapas do funil e os avisos em cartão dentro do cartão do funil (`app/app/settings/tenant/pipelines/_stages.tsx`).
- Nó arrastável do construtor de follow-up (`app/app/ai/followups/[id]/_components/nodes/NodeCard.tsx`): borda, faixa colorida e sombra juntas.
- Balões do chat de casos e os cartões dentro da bolha na conversa (anúncio, contato, localização).
- `PassagemCard` na conversa: sem a borda o cartão quase some sobre o fundo.
- Selo de Conversões com borda e fundo a 10% (`_historico.tsx`).
- `backdrop-blur` escrito à mão em `components/inbox/ChatThread.tsx` e `components/app/ConexaoCaidaBanner.tsx`, fora de `ds-vidro`.
- Opções da busca rápida com borda, sombra e anel no estado ativo.

O que esta etapa NÃO provou:

1. E2E. O Actions do repositório recusa rodadas por cobrança desde 14/11/2026. As specs das Etapas 1 a 10 foram ajustadas pela leitura e nenhuma rodou.
2. O painel `/admin`: nenhuma auditoria alcança, porque exige conta de dono da plataforma.
3. O vidro em aparelho de verdade: o teste desacelera o processador, e o desfoque é trabalho da placa de vídeo.
4. Regras 4 (número tabular em toda coluna), 7 (um botão principal por tela) e 8 (foco e alvo de toque) não foram varridas tela por tela; a auditoria cobre contraste e nome acessível, e a cerca `toque-nos-primitivos` cobre o alvo nos primitivos.
5. A revisão pela skill `web-design-guidelines` não foi feita.

## 25. Revisão contra os desenhos aprovados (18/11/2026), lote 1

Depois da virada o Vinicius apontou que a tela no ar estava diferente dos desenhos aprovados "em muitos aspectos". A revisão comparou o desenho aprovado e o print do código das 55 telas com par em `/telas` (mesma largura, 1672 px no computador e 941 no celular). Deu 822 diferenças, uma por linha, com severidade e arquivo provável, em `evidence/base-e-revisao-visual/` (um arquivo por grupo de abas). O print do código da conferência e a tela no ar são iguais: a diferença não veio da subida, veio da construção.

O lote 1 corrige as peças compartilhadas, as que se repetem em quase todas as telas:

| Peça | Era | Agora, como no desenho |
| --- | --- | --- |
| Controle segmentado (`segmentado-classes.ts`, `ds-trilho`) | trilho cinza, ativa em preto, inativas em cinza, 14px | trilho de vidro branco com fio de luz e `--shadow-xs` sobre o fundo da página (dentro de cartão continua cinza), ativa em `accent-700` sobre `accent-50`, inativas em preto, 15px |
| Tela que mora em "Mais" (`telaNoMais`, `abasVisiveis`) | ganhava uma aba temporária, às vezes com nome antigo | o "Mais ⌄" acende e a trilha "Mais › tela" aparece abaixo do título (no celular, ao lado dele) |
| Trilho no celular | a aba ativa podia ficar fora da vista | o trilho rola até a aba ativa ao abrir |
| "Mais" da barra do celular | nunca acendia | acende nas telas de Divulgar, IA, Resultados e Ajustes |
| Menu lateral | 12px da borda, rótulo de 15px, ícone de 22px, marca de 40px | 24px da borda, rótulo de 17px, ícone de 24px, marca de 44px e nome em 19px negrito; pílula ativa com sombra na cor do destaque (`ds-pilula-ativa`) |
| Título de cartão (`--tipo-titulo-de-cartao`) | 20px, peso 600 | 24px, peso 700. A seção 4.8 tinha medido só o desenho do Início; as outras 54 telas usam o maior |
| Botão secundário (`variant="outline"`) | contornado | sem contorno: branco com sombra curta sobre o fundo, `surface-elevated` dentro de cartão (`ds-botao-secundario`) |
| Botão | 14px, 36px de altura no computador | 15px, 40px |
| Interruptor | 36 x 20, desligado quase invisível | 44 x 26, desligado em `neutral-300` |
| Caixa de seleção da lista de contatos | círculo (o `rounded-md` da base E vale 12px numa caixa de 20) | quadrado de canto 6px |
| Telefone na tela | E.164 cru, "+5511987654321" | "(11) 98765-4321" (`telefoneParaLer`); o campo de edição segue no formato de gravação |
| Origem do contato | "instagram", "indicacao" | "Instagram", "Indicação"; valor fora da tabela ganha maiúscula e perde `_` |
| Lista do "Mais" no celular | passava da borda direita | cabe na tela |
| Porcentagem de Uso | "0.00%" | "0,0%" |

A sombra azul da pílula ativa contraria a seção 4.6 ("sombra neutra, sem tinta de cor"). Ficou porque o desenho a mostra; se o Vinicius preferir a regra, sai uma classe.

O que a revisão achou e o lote 1 NÃO mexeu (vai por aba, nos próximos lotes): Ajustes com seções do desenho (Todos, Conta, Empresa, Canais, Equipe, Avançado) no lugar de "tela | Todos os ajustes" e dois seletores empilhados; celular de Ajustes em lista do iPhone; largura das telas de ajuste; cartão do funil e coluna do quadro; linha da caixa de entrada e filtros; grade e blocos da Agenda; Radar; cartões do celular mais altos que o desenho; ações por linha que o desenho não tem; mais de um botão principal por tela; seletor "PT" no topo, que o desenho não tem.

Data de campo nativo em "mm/dd/yyyy" nos prints é do navegador do teste, que roda em inglês; no Chrome em português o mesmo campo mostra "dd/mm/aaaa". Não é defeito do produto.

## 26. Revisão contra os desenhos, lote 2 (18/11/2026)

Correções tela a tela nas seis abas, com a lista dos relatórios de `evidence/base-e-revisao-visual/`. Feitas em paralelo, uma aba por vez de trabalho, e juntadas numa branch só. O que cada aba mudou está no corpo do PR do lote 2; o que mudou de regra:

- Ajustes deixou de ter "tela | Todos os ajustes" e a fileira de irmãs: o cabeçalho mostra as seções do desenho (Todos, Conta, Empresa, Canais, Equipe, Avançado) e a trilha "Conta › Perfil". Cada seção leva ao índice filtrado. As telas de ajuste ocupam a largura toda, alinhadas ao título. No celular, Perfil e Organização abrem numa lista do iPhone (`components/settings/ResumoNoCelular.tsx`).
- Agenda: a grade vem logo abaixo da navegação e abre nas 08h; "Horários livres de" e o aviso de responsável foram para baixo da grade.
- Caixa de entrada: a caixa de seleção e o brilho saíram de toda linha e voltam no modo de seleção.
- Contatos e Tarefas: as ações da linha foram para um menu "…".
- Funil: colunas de 15rem e a faixa de aviso virou um botão compacto.
- O nome "Português (BR)" do registro de idiomas virou "Português (Brasil)".

O que ficou de fora, por peça compartilhada, recurso que o sistema não tem ou decisão anterior deste documento, está listado no PR. As maiores distâncias que restam: a faixa de filtros do funil em três linhas (o desenho tem uma), os filtros da caixa em quatro (a seção 16.6 fixa as abas da fila em duas linhas), a ficha do contato (`FichaUnica`), a régua de passos (`IndicadorDePassos`) e a tela de passos da configuração guiada.

## 27. Revisão contra os desenhos, lote 3 (18/11/2026)

Peças compartilhadas e as duas faixas de filtro que o lote 2 deixou de fora, em cinco frentes paralelas juntadas numa branch só. Regras novas:

- **Faixa de filtros do funil:** uma linha só no computador. Os filtros entram por ordem de prioridade (busca, Dona, Etiqueta, Só atrasados, Status) e o que não cabe vai para o botão "Filtros", com ícone de controles deslizantes, que abre um painel com uma linha por filtro e mostra quantos estão ligados. Nada some. No celular tudo fica no painel, e o seletor de funil leva o prefixo "Funil:". O seletor segue no começo da faixa (17.2), não no cabeçalho como no desenho.
- **Filtros da caixa:** os filtros que só existem para alguns (número, setor, etiquetas, atendente) e as visões salvas moram no painel "Filtros". A linha de chips leva só os de um toque ("Não lidas", "Grupos"). No celular, a fila é controle segmentado de vidro com a ativa em branco, rolando para o lado; no computador continuam as pílulas soltas em duas linhas (16.6).
- **Rodapé de escrever:** duas linhas. Em cima, "Sugerir resposta", os atalhos em pílulas cinzas e "Responder | Nota interna"; embaixo, o campo único em pílula com clipe, emoji e, na ponta, microfone ou enviar. O azul cheio é só do enviar.
- **Ficha do contato:** ações do topo em botões redondos com rótulo embaixo, divisória e "Editar" em pílula (no celular, redondo); o resto abre em "Mais". O selo do tempo na etapa fica âmbar quando o negócio está parado pela régua do Início (`DIAS_PARA_PARADO`, 3 dias) e neutro antes disso. No celular a ficha não tem cartões de número, segue a ordem Negócios, Linha do tempo, Dados, e os títulos de seção são selos cinza. Valor de negócio sem ",00" quando é redondo. A linha "Origem" dos Dados usa o mesmo nome do selo (`nomeDaOrigem`).
- **Régua de passos (`IndicadorDePassos`):** no computador, pílulas ligadas por fio de 1px `border-strong`; o passo atual é `bg-accent` com o número em círculo branco, o feito é pílula secundária com visto, o próximo é pílula `neutro`. A variante compacta, para régua que divide a linha com outra peça, leva o número no texto. No celular a régua é o chip "N de M · passo", feito como `<select>` para manter o pulo entre passos; a tela pode pôr o chip dentro do cartão.
- **"Mais" da área:** busca "Procurar em <área>" no topo, que filtra só as telas dele; quadrado de 64px no computador e 40px no celular, fundo claro com o ícone na cor da tela, declarada por endereço em `lib/nautilus/mais-da-area.ts` (azul por padrão); título de seção curto no token de título de cartão; no celular, lista agrupada só com o nome.
- **Cabeçalho no celular:** um único botão, o principal, como círculo azul de 44px com ícone em traço grosso, sempre pelo `BotaoDoCabecalho`. Ações secundárias saem do cabeçalho no celular e vão para um "…" ou para dentro da tela.
- **Barra do celular:** o "+" passa de 56px para 44px (7.3).
- **Um botão principal por tela:** vazio de lista e de editor não repete o botão principal do cabeçalho (central de ajuda, equipe).

Em aberto, para o dono decidir: o rótulo "Só atrasados" contra o "Só parados" do desenho (o filtro pega previsão de fechamento vencida, e "parado" já quer dizer outra coisa na tela); o seletor de funil no cabeçalho; revogar a 16.6 para a fila da caixa caber numa linha; o seletor "PT" no topo; a sombra azul do menu.

## 28. Revisão contra os desenhos, lote 4: as escolhas em aberto (18/11/2026)

O dono pediu para resolver as escolhas que o lote 3 deixou abertas. O critério foi seguir o desenho aprovado sempre que a tela não passasse a mentir sobre o que faz nem ficasse pior de usar. Isto revoga a 17.2, a 16.6 (item 6 da seção 16) e o "Em aberto" da seção 27.

- **"Só parados" no funil:** filtro novo com a régua do Início e da ficha (`estaParado`, `DIAS_PARA_PARADO` = 3 dias sem trocar de etapa nem ter atividade), na URL como `?parados=1`. Fica na linha da faixa. "Só atrasados" (previsão de fechamento vencida) continua existindo, sempre no painel "Filtros". A Lista ainda não aplica os dois e diz isso no aviso de filtros não aplicados.
- **Seletor de funil:** a partir de 1400px vai para o cabeçalho, como pílula de vidro "Funil: Pacientes" ao lado de "Novo negócio", pelo `NoCabecalho`. Abaixo disso fica no começo da faixa, para as abas de Clientes não rolarem. É um componente só, mostrado num lugar ou no outro por CSS.
- **Fila da caixa numa linha:** quatro abas, Fila, Minhas, IA e Todas, no controle segmentado de vidro com a ativa em branco, também no computador; dentro do cartão da lista o trilho é cinza (`data-trilho-no-cartao`). O texto vai a 14px no computador. A aba "Automático" passou a dizer "IA", como no desenho (o `title` diz "Conversas que a IA está atendendo"); o estado continua "Automático" no cabeçalho da conversa. A coluna da lista começa com 320px nas faixas `xl` e `2xl` (antes 272 e 300). Fechadas e Arquivadas moram em "Mostrar", no painel "Filtros", com contador; escolhidas, contam como filtro ligado, deixam a linha sem aba ativa e ganham um selo na linha de chips que volta para a última aba usada.
- **"PT" fora do topo:** o idioma pessoal se troca em Configurações › Perfil, que recarrega a página ao salvar idioma novo. As telas públicas não tinham o seletor.
- **Brilho azul, só na casca:** exceção à sombra neutra. A pílula ativa do menu, o quadrado da marca, o "+ Criar" do topo e o "+" da barra do celular levam `ds-pilula-ativa` (`0 6px 16px -6px`, destaque 500 a 70%, cor que acompanha a marca). O botão principal das telas segue com a sombra neutra. A regra soma o brilho ao anel de foco, sem apagá-lo.

## 29. Lote 5: escala com respiro e o cartão do funil pela pessoa (19/11/2026)

O dono olhou as telas no ar e disse que estava "tudo muito grande, sem respiro, parece que fica sufocada as infos na tela". A causa medida: os desenhos aprovados são quadros de 1366 px ampliados para 1672 px, e as revisões 25 a 28 copiaram o tamanho do quadro ampliado. Na tela de verdade de 1366 px o menu tinha itens de 17px com 44px de altura, o título 34px, os botões 15px com 40px e o cartão do funil 224px de largura com nome de 16px e valor de 20px. Esta seção revoga os tamanhos da 4.8 e da 25 onde discordam. O desenho continua valendo para arranjo, cor e peça; o tamanho passa a ser este.

### 29.1 A escala (computador, a partir de 1024px)

| Papel | Antes | Agora |
| --- | --- | --- |
| Título de tela (`--tipo-titulo-de-tela`) | 34px | 28px |
| Saudação | 22px | 18px |
| Título de cartão | 24px | 18px |
| Corpo (`--tipo-corpo`, e o corpo herdado do `body`) | 15px (16px herdado) | 14px |
| Número grande / médio | 44px / 28px | 36px / 24px |
| Item do menu largo | 17px, 44px de altura, ícone 24 | 14px, 36px, ícone 19 |
| Largura do menu largo (`--menu-largo`) | 228px | 212px |
| Botão padrão e campo de texto | 15px, 40px | 14px, 36px |
| Opção do controle segmentado | 15px, 36px | 14px, 32px |
| Busca do topo | 44px | 36px |

No celular o corpo fica em 15px (o token `--tipo-corpo` só desce para 14px a partir de 1024px), o alvo de toque segue com 44px e todo campo de digitar segue com 16px (o iPhone dá zoom em campo com menos que isso). Número grande no celular: 32px, e o dinheiro 26px no mesmo peso leve (era 40px e 24px em peso 400).

Regra de bolso para texto fixado à mão (`text-[Npx]`) nas telas de dentro do app: 17 vira 15, 19 e 20 viram 17, 24 vira 20, 28 vira 24, e `text-2xl` vira `text-xl`. Campo e pílula de 44px (`h-11`) ganham `lg:h-9`. Onboarding e telas públicas ficaram fora desta passada.

Como medir em vez de olhar: `evidence/base-e-moderno/inventario.mjs <caminho>` lista todo texto visível acima de 15px e todo controle acima de 36px; `medir.mjs` dá tamanho, peso e caixa das peças da casca. Os prints da conferência saem com `deviceScaleFactor` de 1,22 (para casar com os desenhos de 1672px): no print tudo parece 22% maior do que na tela.

### 29.2 O cartão do funil

- Abre pela pessoa: avatar de 40px (foto, senão iniciais) com o selo do canal da conversa mais recente, o nome do contato em 15px seminegrito e, embaixo, o título do negócio em 13px cinza. Negócio sem contato, ou com contato anonimizado, segue com o título na frente. O quadro passou a receber `contact_name` (`nomeDoContato`), `contact_has_avatar`, `contact_source` e `conversa.channel` (`lib/kanban/dados-do-contato.ts`, rota do quadro), sem consulta nova.
- Valor em 16px negrito. Coluna de 256px (`sm:w-64`), título da etapa em 15px, contagem em selo neutro e soma em 13px cinza.
- Caixa de seleção e menu "…" flutuam no canto (`absolute`), fora da linha do nome; no toque o espaço deles fica reservado (`pointer-coarse:pr-*`).
- Selos de situação: "Sem resposta há N dias" em âmbar, "Ganho" em verde e "IA atendendo" no azul suave, só quando nada que pede decisão ocupa a faixa.
- Origem do contato em selo (`SeloDaOrigem`) ao lado do responsável. O rodapé fica numa linha só: no cartão o responsável é só o disco (`OwnerBadge soDisco`, nome no `title`), neutro e não azul; o tempo na etapa diz "3 dias" e a tarefa vencida diz "1 atrasada" por extenso. Recuo do cartão de 16px e 12px entre cartões.
- **Campos do cartão:** o painel do desenho, ao lado de "Visões" (só no Quadro). Chaves para valor, responsável, etiquetas, origem, canal, telefone e e-mail, última mensagem e dias na etapa. A escolha é de quem olha, no navegador, por funil (`lib/kanban/campos-do-cartao.ts`, `hooks/kanban/useCamposDoCartao.ts`). O padrão mostra tudo o que o cartão já mostrava: o desenho desliga telefone, última mensagem e dias na etapa, mas tirar isso de quem já usa seria remover recurso distribuído.

### 29.3 Revisão tela a tela (19/11/2026)

Depois da escala, as 104 telas foram revistas no computador e no celular (auditoria `scripts/nautilus/auditar-interface-nova.mjs`, 208 medidas, e sete revisões com o roteiro de critérios medidos). O que virou regra:

- **Trilha "Mais › tela":** 13px, com espaço reservado no cabeçalho (`md:mb-7`), e nomeia a tela aberta, não a casa dela (o Histórico dizia "Atividades").
- **Abas:** um estilo só. A `Tabs` do shadcn passou a usar a opção ativa do controle segmentado (azul 50 com texto azul 700). Trilho de 36px no computador. No celular a rolagem do trilho para no começo de uma aba inteira, sem meia palavra na borda.
- **Tela vazia:** 40px de respiro em cima e embaixo (era 64), ícone de 40px, título 14px e frase 13px no computador, com recuo lateral de 20px para não encostar na borda do cartão no celular. A ação da tela vazia é secundária quando o cabeçalho já tem o botão principal.
- **Topo:** sino e avatar com 36px no computador, como a busca e o "+ Criar".
- **Botão da tela no celular:** círculo branco com o ícone azul. O azul cheio no celular fica só com o "+" da barra de baixo.
- **Selo do canal no avatar:** 16px, deslocado para fora, para não cobrir a segunda inicial.
- **Rótulos da barra de baixo:** 12px (eram 11px).

**Conferência no ar, na conta da Alfa (20/11/2026, tela de 1710px):** o invólucro da página não centraliza mais (`main > .mx-auto` sem margem à esquerda), então o conteúdo começa onde o título começa; a largura máxima das telas de operação subiu de 1400px para 1600px. Negócio cujo título é o nome do contato mostra o nome uma vez só. A proposta da IA no cartão quebra em vez de cortar.

### 29.4 Movimento

Os painéis (popover e menu suspenso) passam a nascer de 97% do tamanho além do deslocamento de 8px, com a origem no gatilho (`ds-painel-entra`). Fonte: `emilkowalski/skills` (emil-design-eng). O resto do movimento já seguia a régua.

### 29.5 De onde vieram as regras

Pesquisa no GitHub em 19/11/2026: `anthropics/skills` (frontend-design), `nextlevelbuilder/ui-ux-pro-max-skill`, `Leonxlnx/taste-skill`, `emilkowalski/skills` e `vercel-labs/web-interface-guidelines`. As skills foram lidas como referência e não instaladas. O `pbakaus/impeccable` ficou de fora por decisão do dono. Onde elas discordam deste documento (fonte do sistema, peso 700 nos títulos, sombra no lugar de borda no cartão, vidro na casca), vale este documento.
