# Bloco 6 do pós-virada: 6.1 e 6.2

Provas de 02/11/2026 na Empresa Beta, no banco de teste, com contatos de número inválido e canais que não mandam nada para fora. O relato completo está na nota do plano ("Execução do Bloco 6 (6.1 e 6.2)").

## 6.2: resposta de campanha no rodízio

O envio da campanha deixou as 3 conversas sem dono, e cada resposta caiu numa pessoa diferente. Registro passo a passo em `6.2-registro.json`, incluindo o controle: a versão anterior entregou a conversa ao Bruno no envio, antes de qualquer resposta.

| Imagem | O que mostra |
|---|---|
| `6.2-caixa-de-entrada-ana.png` | A Ana vê em "Minhas" só a conversa do contato 1, com as três mensagens dele, inclusive a que reabriu a conversa encerrada. |
| `6.2-caixa-de-entrada-bruno.png` | O Bruno vê a conversa do contato 3 e a do contato de controle, que a versão anterior entregou a ele no envio. |
| `6.2-caixa-de-entrada-carla.png` | A Carla vê só a conversa do contato 2, com a mensagem da campanha e a resposta "Tem sábado?". |

## 6.1: IA lendo áudio e imagem

| Imagem | O que mostra |
|---|---|
| `6.1-audio-longo-na-conversa.png` | Nota de voz de 6 min 10 s: o balão diz que a IA não leu o arquivo e por quê (acima do limite de 5 minutos). Registro em `6.1-audio-longo-registro.json`. |
| `6.1-agente-respondeu-foto-pdf-audio-longo.png` | No crm-teste (versão `8fda20f`), pela conta da atendente de teste: a foto e o comprovante em PDF com o selo "A IA viu o arquivo" e as respostas da IA com os dados certos; o áudio de 6 min 10 s com o motivo e o cartão "Por que a IA passou para você", com o cliente avisado. |
| `6.1-agente-respondeu-video.png` | No crm-teste (versão `2de06b9`, worker com ffmpeg): o vídeo com o selo "A IA leu pela descrição", a descrição do quadro e a resposta da IA usando o endereço da unidade. |
| `6.1-midias-na-conversa.png` | Leitura feita pelo worker do crm-teste: a descrição da foto e o texto do comprovante em PDF aparecem como "Descrição para a IA"; o áudio curto mostra o motivo de não ter sido transcrito (sem chave da OpenAI na Beta naquele momento). Registro em `6.1-midias-registro.json`. |

Os turnos do agente de teste, mídia por mídia, estão em `6.1-turnos-registro.json`. Na primeira rodada, o áudio curto e o vídeo foram gravados sem `media_url`, e o turno não esperou a leitura; na repetição, com o campo preenchido como a entrada do WhatsApp grava, a IA respondeu com a transcrição ("quinta-feira às três da tarde") e com a descrição do vídeo.

## Chave de leitura de vídeo no editor do agente

Depois do 6.1, a leitura de vídeo ganhou chave no editor do agente ("Vídeos do cliente"), e uma versão nova que não manda o campo herda o valor da anterior. Provado no CRM local com um agente temporário da Beta, já apagado.

| Imagem | O que mostra |
|---|---|
| `evidence/bloco-6/chave-de-video/01-abre-ligada-da-v1-publicada.jpg` | O editor abre com a chave "Deixar o agente assistir aos vídeos que o cliente manda" ligada, lida da v1 publicada. |
| `evidence/bloco-6/chave-de-video/02-rascunho-v2-religado-apos-recarregar.jpg` | O rascunho v2 salvo com a chave ligada continua ligado depois de recarregar a página. |

## 6.3: recuperação de negócios perdidos

| Imagem | O que mostra |
|---|---|
| `6.3-configuracao-da-recuperacao.png` | Configurações › Recuperação de negócios perdidos aberta como a Empresa Alfa no servidor local, sem salvar: a explicação da P7 (WhatsApp automático só para quem já conversou, base fria por e-mail, ligação vira tarefa, "pare" e descadastro param tudo), o interruptor desligado e os primeiros passos do padrão do plano. |

## 6.8: Painel do gestor

Tiradas em 02/11/2026 no app local apontado para o banco de teste, computador 1440×900 e celular 390×844. Estouro horizontal medido em todas: 0 px. Os números de cada tela estão no `registro.json` ao lado.

| Imagem | O que mostra |
|---|---|
| `6.8-inicio-desk.png`, `6.8-inicio-cel.png` | O Início da Alfa (admin) com a porta "Painel do gestor: a equipe hoje e na semana" |
| `6.8-painel-hoje-desk.png`, `6.8-painel-hoje-cel.png`, `6.8-painel-semana-desk.png`, `6.8-painel-semana-cel.png`, `6.8-painel-30dias-desk.png`, `6.8-painel-30dias-cel.png` | O painel da Alfa nos três períodos: 28 negócios abertos no funil, 22 conversas esperando resposta, e em 30 dias 4 agendas marcadas (1 pela equipe, 3 pela IA). A Alfa não tem agenda nesta semana |
| `6.8-beta-painel-hoje-desk.png`, `6.8-beta-painel-hoje-cel.png`, `6.8-beta-painel-semana-desk.png`, `6.8-beta-painel-semana-cel.png` | A Beta com 6 compromissos de teste sem contato, criados para a prova e apagados pelo id logo depois: 6 marcadas (3 pela equipe, 3 pela IA), 2 realizadas (67% de comparecimento), 1 falta, 1 sem registro e, na semana, 2 a acontecer. A agenda de hoje separa quem não tem responsável |
| `6.8-atendente-inicio-desk.png`, `6.8-atendente-inicio-cel.png`, `6.8-atendente-painel-semana-desk.png`, `6.8-atendente-painel-semana-cel.png` | A conta de atendente da Alfa: o Início sem a porta, e `/app/painel` cai na página de sem permissão (403) |

O círculo com "N" e o círculo colorido no canto são ferramentas do modo de desenvolvimento, não do produto.

### Meta de agendas por dia útil (migration 9923)

A 9923 foi aplicada no banco de teste em 03/11/2026 com o ok do Vinicius. A meta de prova (4 agendas por dia útil) foi salva pela tela de Metas como a Beta, e apagada pelo id no fim com os compromissos de teste.

| Imagem | O que mostra |
|---|---|
| `6.8-meta-erro-campo-vazio.png` | Salvar com o campo vazio: o erro aparece embaixo do campo e nada vai ao servidor |
| `6.8-meta-salva-desk.png` | Configurações › Metas depois de salvar: as duas metas, a de agendas com 4 |
| `6.8-beta-meta-painel-hoje-desk.png`, `6.8-beta-meta-painel-hoje-cel.png` | Terça: 6 agendas marcadas contra a meta de 4 do dia, "Meta batida" |
| `6.8-beta-meta-painel-semana-desk.png`, `6.8-beta-meta-painel-semana-cel.png` | A semana: 6 contra 8 (2 dias úteis × 4), 75%, faltam 2 |

## 6.7: dois MCPs e configuração guiada

A migration 9924 foi aplicada no banco de teste em 03/11/2026 com o ok do Vinicius (antes: 25 tokens, sem as colunas; depois: os 25 como `integracao`, sem dono). Provas no app local apontado para o banco de teste. Os tokens foram criados pela tela de cada conta, usados por um cliente MCP de verdade (o SDK oficial, por HTTP) contra `/api/mcp`, e revogados pela tela no fim. O segredo nunca foi impresso e está mascarado nos prints.

| Arquivo | O que mostra |
|---|---|
| `6.7-configuracao-guiada-desk.png`, `6.7-configuracao-guiada-cel.png` | Configurações › Configuração guiada como a Alfa: 9 de 10 prontos, falta definir as metas |
| `6.7-assistente-externo-desk.png`, `6.7-assistente-externo-cel.png` | Configurações › Assistente externo (MCP) como a Alfa: o endereço, o cartão do token pessoal e o de implantação (admin) |
| `6.7-inicio-desk.png`, `6.7-inicio-cel.png` | O Início da Alfa, com o link para a configuração completa nos Primeiros passos quando eles aparecem |
| `evidence/bloco-6/mcp/6.7-uso-atendente-alfa-token-criado.png`, `evidence/bloco-6/mcp/6.7-uso-atendente-alfa-registro.json` | Token de uso da atendente da Alfa: 15 ferramentas; relatório recusado (atendente não é gerente); 22 dos 28 negócios abertos da empresa visíveis pelo MCP, como na tela dela; tarefa criada em nome dela e apagada pelo id; histórico de ações com a pessoa e o token; ferramenta de implantação inexistente para este token; API REST com 401; revogado pela tela e recusado em seguida |
| `evidence/bloco-6/mcp/6.7-uso-admin-beta-token-criado.png`, `evidence/bloco-6/mcp/6.7-uso-admin-beta-registro.json` | Token de uso da admin da Beta: o relatório da semana; automação de modelo criada pausada e apagada pelo id; modelo que manda mensagem recusado sem o número |
| `evidence/bloco-6/mcp/6.7-implantacao-beta-token-criado.png`, `evidence/bloco-6/mcp/6.7-implantacao-beta-registro.json` | Token de implantação da Beta: 14 ferramentas; configuração guiada; funil do pacote de clínica; 2 contatos importados e 1 linha recusada com o motivo, sem abrir conversa; automação pausada; agente criado desligado (a Beta não tem número, e a resposta diz isso); convite criado; mover negócio inexistente para este token; API REST com 401; tudo apagado pelo id e conferido no banco |

## 6.8 e 6.7 no ar (`no-ar/`)

No crm-teste na `34ebf10`, em 03/11/2026, como a Alfa, computador 1440×900 e celular 390×844, estouro horizontal de 0 px em todas.

| Arquivo | O que mostra |
|---|---|
| `evidence/bloco-6/no-ar/6.8-6.7-no-ar-inicio-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-inicio-cel.png` | O Início com a porta do Painel do gestor |
| `evidence/bloco-6/no-ar/6.8-6.7-no-ar-painel-hoje-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-painel-hoje-cel.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-painel-semana-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-painel-semana-cel.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-painel-30dias-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-painel-30dias-cel.png` | O painel nos três períodos, com a faixa "sem meta de agendas" (a Alfa não tem meta) |
| `evidence/bloco-6/no-ar/6.8-6.7-no-ar-metas-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-metas-cel.png` | Configurações › Metas com as duas metas |
| `evidence/bloco-6/no-ar/6.8-6.7-no-ar-configuracao-guiada-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-configuracao-guiada-cel.png` | A configuração guiada da Alfa |
| `evidence/bloco-6/no-ar/6.8-6.7-no-ar-assistente-externo-desk.png`, `evidence/bloco-6/no-ar/6.8-6.7-no-ar-assistente-externo-cel.png` | O Assistente externo (MCP), com o endereço do crm-teste |
| `evidence/bloco-6/no-ar/mcp/6.7-uso-atendente-alfa-token-criado.png`, `evidence/bloco-6/no-ar/mcp/6.7-uso-atendente-alfa-registro.json` | O mesmo roteiro do token de uso da atendente da Alfa, no ar, com o mesmo resultado |
| `evidence/bloco-6/no-ar/mcp/6.7-implantacao-beta-token-criado.png`, `evidence/bloco-6/no-ar/mcp/6.7-implantacao-beta-registro.json` | O mesmo roteiro do token de implantação da Beta, no ar, com o mesmo resultado e o banco sem sobra |

## 6.6: IA fazendo ligação (local, sem ligação real)

Provas de 03/11/2026 no app local apontado para o banco de teste, como a admin da Beta, computador 1440×900 e celular 390×844, estouro horizontal de 0 px em todas. A Beta ganhou por alguns minutos um agente de voz, um tronco de mentira (`sip.exemplo.test`), dois contatos de número inválido e dois negócios, tudo apagado pelo id no fim e conferido no banco. Nenhuma ligação saiu: o agente de voz não roda neste computador nem no crm-teste. A conversa da ligação foi escrita à mão e passada pelo mesmo código que o agente de voz roda no fim da ligação (conclusão simulada); a ligação de verdade fica para quando houver tronco.

| Arquivo | O que mostra |
|---|---|
| `6.6-ficha-com-ia-liga-desk.png`, `6.6-ficha-com-ia-liga-cel.png` | A ficha do negócio com o botão "IA liga" no cabeçalho |
| `6.6-pedido-de-ligacao-desk.png` | A escolha do motivo (confirmar o horário, retomar, qualificar) e o recado para a IA |
| `6.6-na-fila-desk.png`, `6.6-na-fila-cel.png` | A ligação na fila, com a hora de saída embaixo do botão. Antes do conserto, o painel da chamada pelo WhatsApp abria "Chamando…" para essa ligação, que ainda nem tinha saído |
| `6.6-recusou-ligacao-desk.png`, `6.6-recusou-ligacao-cel.png` | Contato que pediu para não receber ligação: botão desligado, com o motivo |
| `6.6-chamadas-na-fila-desk.png`, `6.6-chamadas-na-fila-cel.png`, `6.6-chamada-detalhe-desk.png`, `6.6-chamada-detalhe-cel.png` | A tela de Chamadas com o status "Na fila" e o motivo no detalhe |
| `6.6-horario-de-ligacao-desk.png`, `6.6-horario-de-ligacao-cel.png`, `6.6-horario-salvo-desk.png` | O horário de ligação da IA na tela do Trunk SIP (padrão: dias úteis, 8h30 às 17h, pausa das 11h às 14h, 1 ligação por contato por dia) e o horário salvo |
| `6.6-linha-do-tempo-desk.png`, `6.6-linha-do-tempo-cel.png` | Depois da conclusão simulada: a ligação resumida na linha do tempo, a tarefa de retorno para uma pessoa da equipe e o botão com "A IA já ligou para este contato hoje" |
| `6.6-chamadas-concluida-desk.png`, `6.6-chamadas-concluida-cel.png`, `6.6-chamada-concluida-detalhe-desk.png`, `6.6-chamada-concluida-detalhe-cel.png` | A tela de Chamadas com o nome do contato, a duração e, no detalhe, motivo, resultado, resumo e transcrição |

Registros: `6.6-registro.json` (medidas de cada tela, a linha da fila no banco e o horário salvo), `6.6-linha-do-tempo-registro.json` e `6.6-chamada-concluida-registro.json`.

## 6.6 no ar (`no-ar/`)

No crm-teste na `31cedc7`, em 03/11/2026, como a Alfa, computador 1440×900 e celular 390×844, estouro horizontal de 0 px e nenhum erro de JavaScript. A telefonia não está ligada no servidor (sem o perfil `telefonia`, sem agente de voz e sem tronco na Alfa), então o botão "IA liga" não aparece, que é o comportamento esperado.

| Arquivo | O que mostra |
|---|---|
| `evidence/bloco-6/no-ar/6.6-no-ar-ficha-sem-voz-desk.png`, `evidence/bloco-6/no-ar/6.6-no-ar-ficha-sem-voz-cel.png` | A ficha de um negócio da Alfa sem o botão, porque a empresa não tem agente de voz nem tronco |
| `evidence/bloco-6/no-ar/6.6-no-ar-chamadas-desk.png`, `evidence/bloco-6/no-ar/6.6-no-ar-chamadas-cel.png` | A tela de Chamadas da Alfa |
| `evidence/bloco-6/no-ar/6.6-no-ar-horario-de-ligacao-desk.png`, `evidence/bloco-6/no-ar/6.6-no-ar-horario-de-ligacao-cel.png` | O horário de ligação da IA com o padrão, em Configurações › Trunk SIP |

Registro em `evidence/bloco-6/no-ar/6.6-no-ar-registro.json`.

## 6.9: Google Ads (local, sem conta do Google)

Provas de 03/11/2026 no app local apontado para o banco de teste, como a Alfa (admin) e a atendente da Alfa, computador 1440×900 e celular 390×844, estouro horizontal de 0 px em todas. Só leitura: nada foi gravado no banco. Nenhuma empresa do banco de teste tem conexão com o Google, e o `.env.local` não tem as três variáveis do Google Ads. A tabela com campanhas de verdade fica para quando houver uma conta autorizada.

| Arquivo | O que mostra |
|---|---|
| `6.9-google-ads-alfa-desk.png`, `6.9-google-ads-alfa-cel.png` | Análise › Google Ads aberta pelo atalho da tela de Meta Ads, na instalação sem as variáveis: a frase de que a instalação ainda não lê o Google Ads e o nome das três que faltam |
| `6.9-conecte-o-google-alfa-desk.png`, `6.9-conecte-o-google-alfa-cel.png` | O estado seguinte, "Nenhuma conta do Google Ads conectada", com o botão que leva a Configurações › Conversões e a aba Google Ads dentro de Resultados. Tirado de uma cópia do app na porta 3100 com as três variáveis preenchidas com valores de mentira só no ambiente do processo; o botão não foi clicado, então nada chegou ao Google |
| `6.9-meta-ads-alfa-desk.png`, `6.9-meta-ads-alfa-cel.png` | A tela de Meta Ads com o atalho novo "Ver as campanhas do Google" |
| `6.9-resultado-por-campanha-alfa-desk.png`, `6.9-resultado-por-campanha-alfa-cel.png` | O Resultado por campanha com os atalhos para as campanhas na Meta e no Google |
| `6.9-atendente-sem-permissao-desk.png` | A atendente da Alfa levada para a página de sem permissão |

Registros: `6.9-registro.json` (estouro de cada tela, a rota respondendo 422 `ads_sem_conexao` para a Alfa e 403 `forbidden_role` para a atendente) e `6.9-conecte-o-google-registro.json`.

A auditoria da Alfa passou a cobrir as três telas de anúncios, e na primeira rodada reprovou o Resultado por campanha no celular: o quadro da tabela rola para o lado e não recebia foco pelo teclado (axe `scrollable-region-focusable`), um defeito do 5.9. O quadro ganhou foco, e o mesmo conserto foi para as tabelas da Meta e do Google.

## 6.10: modelo para agência (local, banco de teste)

Provas de 03/11/2026 no app local apontado para o banco de teste, computador 1440×900 e celular 390×844, estouro horizontal de 0 px em todas. A Empresa Beta foi marcada como agência só durante a prova (pelo servidor, porque o único dono de plataforma do banco é a conta pessoal do Vinicius) e ganhou por alguns minutos um agente com versão, uma automação pausada que aponta para o funil e uma resposta rápida com arquivo, num grupo. A empresa do cliente, a conta de teste do dono e esses dados foram apagados pelo id no fim, e a Beta desmarcada; o banco foi conferido sem sobra (3 empresas, 6 vínculos, nenhuma agência). Só ficam as linhas do histórico de ações, que não se apagam.

| Arquivo | O que mostra |
|---|---|
| `6.10-agencia-vazia-desk.png` | Configurações › Agência da Beta, sem empresas, com o formulário |
| `6.10-agencia-erro-no-campo-desk.png` | Criar sem nome: o erro aparece embaixo do campo |
| `6.10-agencia-empresa-criada-desk.png` | A empresa criada a partir da Beta e o resumo do que foi copiado: 1 funil, 7 etapas, 1 agente, 1 automação, 1 resposta rápida, 3 tipos de agenda e 8 etiquetas; a automação que aponta para uma pessoa da Beta marcada para revisão; a resposta que veio sem o arquivo; o convite ao dono que não saiu por e-mail (o local não tem envio configurado) |
| `6.10-agencia-lista-cel.png` | O painel no celular, com a empresa e os números dela |
| `6.10-entrou-primeiro-acesso-desk.png` | "Entrar na empresa": a agência cai no primeiro acesso da empresa nova, que já mostra o funil copiado ("Clientes") |
| `6.10-entrou-inicio-desk.png`, `6.10-entrou-funil-copiado-desk.png`, `6.10-entrou-agente-copiado-desk.png` | Com o primeiro acesso marcado como feito pelo banco (só para a prova), o Início, o funil copiado e o agente copiado, desligado |
| `6.10-empresa-pela-agencia-desk.png` | Configurações › Organização vista pela agência: o aviso, sem o botão de remover |
| `6.10-dono-ve-a-agencia-desk.png`, `6.10-dono-confirma-remover-desk.png`, `6.10-dono-removeu-desk.png` | O dono (conta de teste, convite aceito pelo servidor) vê o aviso com "Remover a agência", confirma e o aviso some |
| `6.10-dono-depois-de-remover-cel.png` | A mesma tela no celular, já sem a agência |
| `6.10-agencia-depois-de-removida-desk.png` | O painel da Beta sem a empresa, que não é mais dela |

Registros: `6.10-registro.json` (cada passo, a conferência da cópia no banco, os vínculos, a agência recebendo 404 ao tentar entrar depois de removida e a limpeza) e `6.10-prova-do-banco.txt` (a migration 9926 num pg15 descartável no servidor: instalação, reaplicação, banco antigo com dados e as 24 checagens de isolamento e regra).

A prova pela tela achou um defeito que a suíte não pegava: a empresa nova nasce com três tipos de agenda de fábrica, e a cópia batia no endereço repetido; a cópia falhava e a empresa era desfeita. Consertado (os tipos de fábrica saem quando o modelo traz os seus), como já era feito com o funil.

## 6.9 e 6.10 no ar (`no-ar/`)

No crm-teste na `ad21d6b`, em 03/11/2026, como a Alfa, computador 1440×900 e celular 390×844, estouro horizontal de 0 px e nenhum erro de JavaScript. Só leitura. O servidor não tem as variáveis do Google Ads, então a tela de Google Ads mostra o que falta; a Alfa não é agência, então a tela de Agência explica quem marca.

| Arquivo | O que mostra |
|---|---|
| `evidence/bloco-6/no-ar/6.9-6.10-no-ar-google-ads-alfa-desk.png`, `evidence/bloco-6/no-ar/6.9-6.10-no-ar-google-ads-alfa-cel.png` | Análise › Google Ads no ar, com o nome das variáveis que faltam no servidor |
| `evidence/bloco-6/no-ar/6.9-6.10-no-ar-agencia-alfa-desk.png`, `evidence/bloco-6/no-ar/6.9-6.10-no-ar-agencia-alfa-cel.png` | Configurações › Agência no ar, para uma empresa que não é agência |
| `evidence/bloco-6/no-ar/6.9-6.10-no-ar-resultado-por-campanha-alfa-desk.png`, `evidence/bloco-6/no-ar/6.9-6.10-no-ar-resultado-por-campanha-alfa-cel.png` | O Resultado por campanha com os atalhos para Meta e Google |

Registro em `evidence/bloco-6/no-ar/6.9-6.10-no-ar-registro.json`: as medidas, a rota do Google respondendo 422 `ads_sem_conexao` para a Alfa e a atendente levada para a página de sem permissão nas duas telas.
