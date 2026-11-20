# Lote 5: escala com respiro e revisão tela a tela (19/11/2026)

O pedido do Vinicius foi "tudo muito grande, sem respiro, parece que fica sufocada as infos na tela" e "revise cada detalhe de cada parte de tela do crm". As regras que saíram daqui estão na seção 29 do `DESIGN.md`.

## Antes e depois

Prints feitos no app local como a Marina, da Clínica Sorriso. No computador o quadro é de 1366 px, com escala 1,22 para casar com os desenhos de 1672 px; no celular, 390 px.

- `funil-desk-antes-depois.jpg`: o cartão do funil abre pela pessoa (avatar, nome e o negócio embaixo), com a origem em selo, o tempo na etapa ao lado do valor e as tarefas atrasadas por extenso.
- `conversa-aberta-desk-antes-depois.jpg`: o cabeçalho da conversa caiu de três linhas para duas, o nome aparece inteiro, a lista ficou mais enxuta e a data vem por extenso.
- `inicio-desk-antes-depois.jpg` e `contatos-desk-antes-depois.jpg`: a casca e a escala novas.
- `funil-cel-antes-depois.jpg` e `inicio-cel-antes-depois.jpg`: o celular.

## Como a revisão foi feita

1. `scripts/nautilus/auditar-interface-nova.mjs` passou por 104 telas, no computador e no celular (208 medidas). Mediu estouro lateral, acessibilidade (axe), tela que pula ao carregar e erro de JavaScript. Resultado: 3 problemas, todos no celular e todos corrigidos neste lote. O primeiro era um atributo ARIA errado em Casos. Os outros dois eram telas que pulavam ao carregar: Alertas (CLS 0,167) e Evolução da IA (CLS 0,284).
2. Sete revisores leram os prints seguindo `revisoes/ROTEIRO-DA-REVISAO.md`. O roteiro só aceita critérios medidos: tamanho, respiro, hierarquia, alinhamento, corte, consistência, texto e estado. Os relatórios, com arquivo e linha de cada achado, estão em `revisoes/`.
3. Cinco corretores aplicaram os achados, cada um dono de um conjunto de arquivos, e eu fiz as peças compartilhadas.
4. `revisoes/SINTESE.md` resume as skills de interface pesquisadas no GitHub, usadas como referência e não instaladas.

Ferramentas de medida desta pasta:

- `inventario.mjs <caminho>`: todo texto acima de 15 px e todo controle acima de 36 px na tela.
- `medir.mjs <caminho>`: tamanho, peso e caixa das peças da casca.
- `prints.mjs <pasta> [telas]`: os prints da conferência.
- `hidratacao.mjs <caminho>`: procura erro de hidratação numa tela.

## O que não foi provado

- O E2E (Playwright) não rodou neste lote. As specs afetadas foram ajustadas pela leitura:
  - a aba "Automações" de Webhooks agora se chama "Fluxos";
  - o "Duplicar" do follow-up mora no menu "…".
- O `/admin` e as telas de módulos desligados na Clínica Sorriso (Empresas, Pessoas, Importações, Propostas e Comandas) não foram vistos.
- A conferência com a conta da Alfa não foi feita.
