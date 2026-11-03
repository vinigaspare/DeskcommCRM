# Bloco 5 telas (Nautilus, pós-virada): provas pela tela

Tiradas em 02/11/2026 como a Alfa (`alfa@exemplo.test`), no app local apontado para o banco de teste, depois da migration 9922 aplicada nele. Computador 1440×900 e celular 390×844. Estouro horizontal medido em todas as telas: 0 px.

| Arquivo | O que mostra |
|---|---|
| `5.4-eventos-vazio-desk.png`, `5.4-eventos-vazio-cel.png` | Aba Eventos para as plataformas: as três plataformas, as regras fixas e o vazio que ensina |
| `5.4-nova-regra-erros-desk.png` | Salvar vazio: erro embaixo do campo, nada vai ao servidor |
| `5.4-nova-regra-preenchida-desk.png` | Regra de agendamento para a Meta, com os dois avisos (sem conexão direta, e evento só de site) e a regra desligada |
| `5.4-eventos-com-regra-desk.png` | A regra salva na lista. Criada DESLIGADA pela tela e apagada pela tela logo depois (o id ficou na nota da sessão) |
| `5.7-conexao-tiktok-desk.png`, `5.7-conexao-tiktok-cel.png` | Conexão do TikTok na aba Configuração |
| `5.10-saude-do-envio-desk.png`, `5.10-saude-do-envio-cel.png` | Saúde do envio sem envios (a Alfa não tem conexão de conversões) |
| `5.9-resultado-por-campanha-desk.png`, `5.9-resultado-por-campanha-cel.png` | Resultado por campanha, 30 dias, último toque: os 28 negócios da Alfa sem origem registrada, e o aviso de custo sem conexão |
| `5.9-resultado-por-origem-90-dias-desk.png`, `5.9-resultado-por-origem-90-dias-cel.png` | Por origem, 90 dias, primeiro toque |

O círculo com "N" e o círculo colorido no canto são ferramentas do modo de desenvolvimento, não do produto.

Não provado aqui: evento chegando de verdade na Meta, no Google e no TikTok (a Alfa não tem conexão de conversões, e o teste pede o código de teste de cada plataforma).

## No ar (`no-ar/`)

Os mesmos prints no crm-teste (`15e76e6`), como a Alfa, em 02/11/2026: estouro 0 px em todas as telas, regra de prova criada desligada e apagada pela tela, banco sem sobra (0 regras, 0 envios, 0 avisos novos). Os dois crons novos (`conversoes-saude` e `conversoes-primeira-resposta`) responderam pelo agendador sem efeito. Auditoria da Alfa no ar nas telas de ajustes: 99 telas nos três modos, 0 com problema.

| Arquivo | O que mostra |
|---|---|
| `evidence/bloco-5-telas/no-ar/5.4-eventos-vazio-desk.png`, `evidence/bloco-5-telas/no-ar/5.4-eventos-vazio-cel.png` | Aba Eventos para as plataformas, vazia |
| `evidence/bloco-5-telas/no-ar/5.4-nova-regra-erros-desk.png` | Salvar vazio: erro embaixo do campo |
| `evidence/bloco-5-telas/no-ar/5.4-nova-regra-preenchida-desk.png` | Regra de prova preenchida, desligada |
| `evidence/bloco-5-telas/no-ar/5.4-eventos-com-regra-desk.png` | A regra de prova na lista, antes de ser apagada pela tela |
| `evidence/bloco-5-telas/no-ar/5.7-conexao-tiktok-desk.png`, `evidence/bloco-5-telas/no-ar/5.7-conexao-tiktok-cel.png` | Conexão do TikTok |
| `evidence/bloco-5-telas/no-ar/5.10-saude-do-envio-desk.png`, `evidence/bloco-5-telas/no-ar/5.10-saude-do-envio-cel.png` | Saúde do envio sem envios |
| `evidence/bloco-5-telas/no-ar/5.9-resultado-por-campanha-desk.png`, `evidence/bloco-5-telas/no-ar/5.9-resultado-por-campanha-cel.png` | Resultado por campanha, 30 dias |
| `evidence/bloco-5-telas/no-ar/5.9-resultado-por-origem-90-dias-desk.png`, `evidence/bloco-5-telas/no-ar/5.9-resultado-por-origem-90-dias-cel.png` | Por origem, 90 dias |
