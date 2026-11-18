# Salto de tela na Prospecção e na Agenda

O relato e a tabela de antes e depois estão em `docs/testing/user-journey-map.md`, na seção "Base E: salto de tela na Prospecção e na Agenda".

- `sonda.mjs`: o roteiro que mede. Para cada carga, lista o que se mexeu e que elemento novo entrou.
- `antes-no-ar.txt`: a medida no ar, antes da correção.
- `depois-local.txt`: a medida no local, depois da correção.

Os prints são do depois, na primeira carga medida:

- `evidence/base-e-salto-de-tela/prospeccao.png`: Prospecção de uma empresa sem a chave de busca. Os cartões de configuração e o formulário nascem juntos.
- `evidence/base-e-salto-de-tela/agenda-cel.png`: Agenda num celular. O filtro de pessoas e a visão de dia já vêm do servidor.
- `evidence/base-e-salto-de-tela/agenda-estreita-no-computador.png`: janela estreita com navegador de computador. O servidor manda a semana e a tela corrige para o dia.
- `evidence/base-e-salto-de-tela/agenda-computador.png`: Agenda no computador.
