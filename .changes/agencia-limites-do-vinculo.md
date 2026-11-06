---
impacto: nada_mudou
secao: corrigido
titulo: O vínculo de agência respeita o dono da empresa e acaba quando a pessoa sai da agência
---

Quem o dono revogou não volta sozinho pelo painel da agência: a volta é por convite na Equipe da empresa, e o botão de entrar explica isso. Quem deixa de ser admin ativo da agência perde o acesso às empresas dos clientes, e o encerramento fica registrado na auditoria de cada empresa. Quem entrou pela agência não revoga, não rebaixa nem apaga admin que não veio dela, e o último admin que não veio da agência não pode ser rebaixado nem revogado. O dono continua removendo a agência como antes. Na atualização, o banco desliga os vínculos de quem já tinha saído da agência.

Enquanto a atualização reaplica o banco, as sessões ficam sem acesso a ele: ninguém usa regra antiga no meio do caminho, e o sistema pode responder com erro por alguns segundos. Se a atualização for interrompida nesse ponto, o acesso só volta quando ela for repetida até o fim. Regra de evento excluída na tela e agente com funil ou material fechado seguem como o gestor deixou depois de atualizar. Nada precisa ser feito na VPS.
