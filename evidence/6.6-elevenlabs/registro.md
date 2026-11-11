# Prova pela tela: ligação da IA pela ElevenLabs Agents (11/11/2026)

App local (next dev, porta 3100) apontado para o banco de teste, como a admin de teste da Beta (`beta@exemplo.test`, link gerado pelo servidor). Cron `api/v1/cron/ligacao-ia` chamado a cada 15 s pelo Mac.

1. Configurações › Trunk SIP: ramal real da API4COM salvo, chave da ElevenLabs salva (cartão mostra o fim dela), "Atualizar na ElevenLabs" atualizou o número (TCP, PCMA e PCMU) e o agente (prompt da Beta, coleta de resultado, resumo e observação). `01-trunk-sip-elevenlabs-ligada.jpg`.
2. Ficha do negócio de teste: "IA liga", motivo Qualificar, "Pôr na fila". `02-ficha-na-fila.jpg`.
3. Ligação `e3c11e67`: discada pelo cron na rodada seguinte, concluída com transcrição, resultado "outro", 44 s e 331 créditos. O filtro do iPhone e o "alô" vieram na mesma fala e a IA ficou calada; resumo em inglês. `03-ficha-com-a-ligacao-concluida.jpg`. Consertado em `2871d1b07`.
4. Ligação `47f2a8fc`: a IA respondeu ao "alô", explicou o implante, resumo em português na linha do tempo, 39 s e 294 créditos. `04-ficha-segunda-ligacao-resumo-em-portugues.jpg`.

Achados da prova, consertados: tela de Trunk SIP com 500 (grant das colunas novas), cartão dizendo "Sem chave" com a chave salva, nome da empresa errado no agente.
