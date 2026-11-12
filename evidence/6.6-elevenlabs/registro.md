# Prova pela tela: ligação da IA pela ElevenLabs Agents (11/11/2026)

App local (next dev, porta 3100) apontado para o banco de teste, como a admin de teste da Beta (`beta@exemplo.test`, link gerado pelo servidor). Cron `api/v1/cron/ligacao-ia` chamado a cada 15 s pelo Mac.

1. Configurações › Trunk SIP: ramal real da API4COM salvo, chave da ElevenLabs salva (cartão mostra o fim dela), "Atualizar na ElevenLabs" atualizou o número (TCP, PCMA e PCMU) e o agente (prompt da Beta, coleta de resultado, resumo e observação). `01-trunk-sip-elevenlabs-ligada.jpg`.
2. Ficha do negócio de teste: "IA liga", motivo Qualificar, "Pôr na fila". `02-ficha-na-fila.jpg`.
3. Ligação `e3c11e67`: discada pelo cron na rodada seguinte, concluída com transcrição, resultado "outro", 44 s e 331 créditos. O filtro do iPhone e o "alô" vieram na mesma fala e a IA ficou calada; resumo em inglês. `03-ficha-com-a-ligacao-concluida.jpg`. Consertado em `2871d1b07`.
4. Ligação `47f2a8fc`: a IA respondeu ao "alô", explicou o implante, resumo em português na linha do tempo, 39 s e 294 créditos. `04-ficha-segunda-ligacao-resumo-em-portugues.jpg`.

Achados da prova, consertados: tela de Trunk SIP com 500 (grant das colunas novas), cartão dizendo "Sem chave" com a chave salva, nome da empresa errado no agente.

## Parte 2: campanha de validação de número (11/11/2026)

Público: só o contato de teste do Vinicius, marcado com uma etiqueta exclusiva (`teste-campanha-ia-apagar`).

5. Chamadas › Campanhas de ligação: campanha criada pela tela com 1 contato, motivo Validar o número, 5 ao mesmo tempo, 3 tentativas. `05-campanha-criada.jpg`.
6. Iniciar: a rodada liberou a ligação e a fila discou na mesma passada. A IA respondeu ao "alô" depois do filtro do iPhone, perguntou se o número era dele, ouviu "É sim" e desligou. Na 1ª campanha o resultado veio "confirmou" porque o agente da ElevenLabs tinha a lista antiga de resultados (consertado em `43d38dca6`: o cron reenvia o agente quando a configuração muda). Na 2ª: resultado "Número confirmado", etiqueta "telefone validado" e a data em `custom_fields.telefone_validado`, campanha Concluída. `06-campanha-concluida-numero-confirmado.jpg`.

## Parte 3: o que veio da 3C (11/11/2026)

7. Pausa por resultado: o botão "IA liga" ficou desligado na ficha, com "Numa ligação recente o contato disse que não tem interesse, ou o número estava errado. A IA espera antes de ligar de novo." (havia uma ligação de teste com "sem interesse" no mesmo dia). `07-pausa-por-resultado-na-ficha.jpg`. Para seguir a prova, as ligações de teste com esse resultado tiveram o fim empurrado 31 dias para trás.
8. Nota da conversa: ligação `ec2570af` (qualificar, 2 min 17 s, 1.023 créditos), resultado "Qualificado", nota 9/10 com ponto forte e ponto a melhorar, aberta direto pelo link `?ligacao=` em Chamadas. `08-chamadas-nota-da-ia.jpg`.

## Fase 1 do plano de paridade (11/11/2026)

9. Campanha criada pela lista colada (só o celular de teste), com horário próprio das 08:00 às 22:00 e repetição padrão (não atendeu: 120 min; falhou: 30). O contato já existente foi reaproveitado, sem duplicar, e ganhou a etiqueta da campanha. A ligação terminou em "Número confirmado", nota 9 e ponto a melhorar preenchido; o relatório da campanha mostra a nota média. `09-campanha-da-lista-colada-com-nota-media.jpg`.
   A repetição por resultado e o horário da campanha estão provados por teste de unidade; a ligação desta prova foi atendida, então a repetição não passou por ligação real.

## Fases 4 e 5 do plano de paridade (11/11/2026)

10. Painel do gestor, 30 dias: a seção "Ligações da IA" com os números lidos do banco de teste (14 ligações, 13 atendidas, 14 min falados, nota média 9), a tabela por campanha com o botão de planilha e a linha "Fora de campanha". `10-painel-ligacoes-da-ia.jpg`.
11. A mesma seção, mais abaixo: atendimento por faixa de 2 horas no fuso da empresa. `11-painel-atendimento-por-horario.jpg`.
12. Acompanhar a IA: a seção "Nota das conversas", que nasce desligada, ligada pelo botão (a primeira versão ligava e desligava no mesmo toque, porque o botão estava dentro de um `<label>`; consertado antes desta captura). `12-nota-das-conversas-ligada.jpg`.
    Para a prova foi semeada na Beta uma conversa de teste com o contato de teste, com a marca `historico_importado`, que não gera evento nem acorda a IA. O cron achou a conversa e chamou o modelo, mas a chamada não sai neste Mac: o `.env.local` não tem `SUPABASE_DB_URL`, que todo ponto de IA pelo `runModelCall` exige. A nota real pelo modelo ainda não foi provada; a seleção, a gravação e a falha estão provadas por teste de unidade e por esta rodada.
13. Campanhas de ligação: o modelo "Pesquisa de satisfação" preencheu nome e motivo, a lista colada levou só o celular de teste, e a campanha nasceu em rascunho com 1 contato. Não foi iniciada: iniciar liga para o celular. `13-campanha-de-pesquisa-em-rascunho.jpg`.
14. Campanha de pesquisa iniciada pela tela (para liberar o limite de 5 por dia, as 5 ligações de teste do dia tiveram o `created_at` empurrado um dia). Ligação `0a3e397f`: 1 min 35 s, 710 créditos, resultado "Respondeu a pesquisa", NPS 10 com o motivo gravado em `contacts.custom_fields.nps`, nota da conversa 9 e campanha concluída sozinha. Nenhuma tarefa aberta, como deve ser com nota acima de 6. `14-pesquisa-de-satisfacao-concluida.jpg`.
    Achado: antes da pesquisa, a IA explicou o implante, porque a missão trazia o negócio do CRM como "Assunto". Na pesquisa, na cobrança e na validação o negócio passou a ser só contexto, com a ordem de não puxar o assunto.
15. O relatório da campanha de pesquisa passou a mostrar o NPS (promotores menos detratores) com a média e o número de respostas: NPS 100, média 10 em 1 resposta, ao lado da nota média da conversa. `15-campanha-com-nps.jpg`.
16. A pesquisa com o conserto, pela ficha ("IA liga", motivo Pesquisa de satisfação). Ligação `693201ff`: 1 min 18 s, 583 créditos. Depois do filtro do iPhone a IA foi direto à pergunta da nota, sem falar do implante. NPS 10 e o motivo no contato, resultado "Respondeu a pesquisa", nota da conversa 9. O reconhecimento de fala entendeu a nota errado três vezes ("Alma", "Notaba", "Deve"); a IA confirmou "dez?" antes de gravar.

## No ar no crm-teste (12/11/2026)

17. PR #49 mesclado (`83ac3d8ac`), imagens `83ac3d8` puxadas do GHCR e `maestro/subir.sh` rodado: o baseline foi reaplicado sem nenhum erro (o conserto da view `voip_trunk_settings_safe` valeu na instalação de verdade), `/` 200, `/app` 307 e `/api/v1/health` 200. O scheduler ganhou `ligacao-ia` a cada minuto e `nota-da-conversa` a cada 15.
18. A nota das conversas de texto, que não saía no Mac por falta de `SUPABASE_DB_URL`, saiu no ar: a rodada das 01:30 UTC deu nota 8 à conversa de teste da Beta, pelo modelo da empresa (`claude-haiku-5-5`, registrado em `llm_calls` com o ponto `conversation_review`), com ponto forte e ponto a melhorar.
