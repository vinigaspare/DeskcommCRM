# Design system: Nautilus (base E) sobre a documentação do upstream

> **Nautilus, base E (16/11/2026).** A fonte de estilo da interface do Nautilus é o [`DESIGN.md`](../../DESIGN.md) da raiz: base visual E ("Vidro Apple"), só no tema claro, com a fonte do sistema da Apple e a Inter. Os tokens moram em `app/interface-nova.css`, a prova viva está em `/design` e o contraste é medido em `lib/nautilus/base-e.test.ts`.
>
> Esta pasta é a documentação do upstream (DeskcommCRM v1.0, paleta Sage, Atkinson Hyperlegible, ícone duotone). Ela continua aqui para o fork ficar perto do upstream. Cada documento que descreve cor, fonte, raio ou componente abre com um aviso dizendo o que mudou e em que seção do `DESIGN.md` está o valor que vale. Onde os dois discordarem, vale o `DESIGN.md`.

| O que procurar | Onde está no Nautilus |
|---|---|
| Cor de fundo, de texto, de borda e de estado | `DESIGN.md` 4.2 e 4.4 |
| Cor de destaque e o que a cor da empresa troca | `DESIGN.md` 4.3 e 5 |
| Raio, sombra e vidro | `DESIGN.md` 4.5 a 4.7 |
| Fonte, escala e números | `DESIGN.md` 4.8 |
| Tempo e curva de animação | `DESIGN.md` 4.10 |
| Menu, topo, barra do celular e cabeçalho da tela | `DESIGN.md` 7 e 8 |
| Componentes e os estados de cada um | `DESIGN.md` 9 e a página `/design` |
| O que foi recusado | `DESIGN.md` 10 |
| Voz, microcopy, jornadas e estratégia responsiva | os documentos desta pasta, que continuam valendo |

> **Versão do upstream:** v1.0 (lockada em 2026-04-28)
> **Stack visual do upstream:** Sage + Atkinson Hyperlegible + IBM Plex Mono + Aerada + Phosphor (duotone)

## Índice

| # | Documento | O que cobre |
|---|-----------|-------------|
| 00 | [Overview](./00-overview.md) | Filosofia, princípios, referências |
| 01 | [Foundation Tokens](./01-foundation-tokens.md) | Spacing, radius, shadow, motion, z-index |
| 02 | [Paleta Sage](./02-palette-sage.md) | 22 stops com hex (light + dark), estados, contraste |
| 03 | [Tipografia](./03-typography.md) | Atkinson Hyperlegible, escala, IBM Plex Mono |
| 04 | [Densidade Aerada](./04-density-aerada.md) | Row 56 / gap 24, quando overrider |
| 05 | [Iconografia Phosphor](./05-iconography-phosphor.md) | Duotone, mapeamento por feature |
| 06 | [Componentes](./06-components.md) | shadcn customizado + componentes do produto |
| 07 | [Motion Language](./07-motion-language.md) | 4 tipos canônicos, curvas, durations |
| 08 | [Voz e Tom](./08-voice-and-tone.md) | PT-BR profissional calmo, microcopy |
| 09 | [Anti-patterns](./09-anti-patterns.md) | O que não fazer, com alternativas |

## Mapa decisão → source of truth

| Decisão | Onde está canonizada | Quando consultar |
|---------|----------------------|------------------|
| Cor (hex, stop, estado) | `02-palette-sage.md` + `app/design/lib/tokens.ts` | Sempre que precisar referenciar uma cor |
| Spacing / radius / shadow | `01-foundation-tokens.md` + `app/design/lib/tokens.ts` | Toda vez que escrever CSS de layout |
| Tamanho/peso de texto | `03-typography.md` | Ao criar headers, body, dados, captions |
| Altura de linha de inbox / kanban / tabela | `04-density-aerada.md` | Ao desenhar listas e grids |
| Qual ícone usar para feature X | `05-iconography-phosphor.md` | Ao adicionar novo ícone |
| Variant/state de um componente shadcn | `06-components.md` | Antes de criar novo componente |
| Duração e curva de animação | `07-motion-language.md` | Toda vez que adicionar `transition` ou `animation` |
| Copy de erro/sucesso/empty | `08-voice-and-tone.md` | Ao escrever microcopy |
| "Posso usar X?" (Inter, gradient roxo, etc.) | `09-anti-patterns.md` | Quando em dúvida sobre uma escolha |

## Source of truth (código)

No Nautilus:

- `DESIGN.md` (raiz): a fonte de estilo
- `app/interface-nova.css`: os tokens da base E
- `app/globals.css`: tokens do upstream e a ponte `@theme inline` para os utilitários do Tailwind
- `app/layout.tsx`: as fontes (`next/font/local`, arquivos em `app/fonts/`)
- `app/design/page.tsx`: a vitrine viva, em `/design`

Os caminhos que este documento citava (`app/design/lib/tokens.ts`, `app/design/lib/fonts.ts`, `app/design/showcase.css`) não existem neste repositório.

## Versionamento

- **v1.0** (2026-04-28) — paleta Sage, tipografia Atkinson, densidade Aerada, iconografia Phosphor lockados.
- Mudanças de versão maior exigem PR + revisão do design owner. Patches (ajuste de hex em ±2 luminosidade, novos ícones, novos exemplos de microcopy) podem ir direto.
