# Ligação da IA pela ElevenLabs Agents (6.6, parte 1)

Decisão do Vinicius em 11/11/2026, depois de treze ligações de teste: a ligação feita pela IA passa a sair pela ElevenLabs Agents, que disca direto pelo ramal da API4COM cadastrado como tronco SIP. A ponte própria (`workers/voice-agent` com Asterisk, AudioSocket e a voz em tempo real da OpenAI) continua no código para quem já usa, mas deixa de ser o caminho da ligação da IA. Medido: 0,9 a 1,5 s entre o fim da fala da pessoa e a resposta, contra 2 a 4 s na ponte própria.

O resto do 6.6 fica como está: a fila em `voice_calls`, a regra de quem pode receber ligação (`pode-ligar.ts`), o horário da empresa, a missão (`missao.ts`) e a conclusão (`concluir.ts`, que move agenda, tarefa, recusa e linha do tempo).

## O que muda

| Peça | Hoje | Depois |
|---|---|---|
| Quem roda a fila | O agente de voz, a cada 15 s (`workers/voice-agent/index.ts`) | Cron `api/v1/cron/ligacao-ia`, a cada minuto, no agendador. Não precisa de Asterisk nem do agente de voz |
| Quem disca | ARI ou `POST /calls` da API4COM | `POST /v1/convai/sip-trunk/outbound-call` da ElevenLabs, com as variáveis da missão |
| Quem conversa | A ponte própria | O agente da ElevenLabs, mantido igual ao agente de voz do CRM |
| Fim da ligação | O agente de voz fecha a linha | O mesmo cron lê `GET /v1/convai/conversations/{id}` das ligações em andamento e conclui quando o status vira `done`. Sem webhook: funciona atrás de NAT e não pede URL pública |
| Resultado | Ferramenta `registrar_resultado` | Coleta de dados da ElevenLabs (`resultado` e `observacao`) mais o resumo dela; a regra `resultadoFinal` continua decidindo |
| Custo | Tokens da OpenAI em `llm_calls` | Créditos da ElevenLabs em `llm_calls` (provider `elevenlabs`, purpose `voz_ao_vivo`), sem tradução para reais por enquanto |

## Configuração por empresa

- Chave da ElevenLabs: `ai_provider_credentials`, provider `elevenlabs`, gravada e validada por `guardarCredencial` (validação: `GET /v1/convai/agents?page_size=1`). Entra em `ProvedorComChave` e na tela de chaves de IA.
- Ramal: a tela Configurações › Trunk SIP já guarda host, porta, usuário e senha cifrada. O ramal da API4COM vai ali (host do ramal, porta 9999).
- Ids na ElevenLabs: `organizations.settings.ligacao_ia.elevenlabs = { agente_id, numero_id, sincronizado_em, voz, llm }`. Sem migration.
- Botão "Ligar a ElevenLabs" na seção "Ligação feita pela IA": cria ou atualiza o número (tronco com codecs `PCMA/8000` e `PCMU/8000`, TCP) e o agente, e grava os ids.

## O agente na ElevenLabs

Montado por `lib/voice/elevenlabs/agente.ts` a partir do agente de voz ativo da empresa:

- Prompt: o `system_prompt` do agente, o jeito de falar ao telefone (seção nova em `missao.ts`, escrita como gente, a partir do prompt que funcionou nos testes) e a missão com variáveis `{{primeiro_nome}}`, `{{empresa}}`, `{{motivo}}`, `{{negocio}}`, `{{horario_marcado}}`, `{{recado}}`.
- Sem fala de abertura: espera quem atendeu.
- Ferramentas: `end_call` sem interrupção e `voicemail_detection` sem recado.
- Coleta de dados: `resultado` (enum de `RESULTADOS_DA_IA`) e `observacao`.
- Voz, modelo de voz (`eleven_v3_conversational`) e LLM (`claude-haiku-5-5`) com padrão e escolha na tela.

## Peças novas

- `lib/voice/elevenlabs/cliente.ts`: chamadas à API (agente, número, ligar, ler conversa), com tempo esgotado e erro tipado, sem logar chave nem telefone.
- `lib/voice/elevenlabs/agente.ts`: monta a configuração do agente e as variáveis da ligação.
- `lib/voice/elevenlabs/discar.ts`: o `originar` da fila pela ElevenLabs; grava `metadata.elevenlabs.conversa_id`.
- `lib/voice/elevenlabs/acompanhar.ts`: lê as conversas em andamento e conclui (status, `answered_at`, `duration_ms`, `transcript`, custo, `concluirLigacaoDaIa`). Ligação não atendida: `call_initiation_failure` ou conversa sem fala da pessoa vira `nao_atendeu`.
- `app/api/v1/cron/ligacao-ia/route.ts`: roda a fila com o `originar` da ElevenLabs e depois o acompanhamento. Audita só quando houve efeito.
- `pode-ligar.ts`: com a ElevenLabs ligada, o tronco conta como pronto quando os ids estão gravados.

## Provas

1. Testes de unidade de cada peça, com fetch de mentira, e o teste do cron no padrão `cron-audita-so-quando-ha-efeito`.
2. Prova pela tela no app local com a Beta: ligar a ElevenLabs em Configurações, clicar "IA liga" na ficha do negócio de teste, ligação no celular de teste do Vinicius, resultado, resumo e transcrição na ficha e em Chamadas.
3. Suíte inteira, `tsc` e `lint`.

## Fora desta parte

- Campanha de ligações de 5 em 5 e validação de número (parte 2).
- Recursos da 3C: nota da conversa, relatório da rodada, bloqueio com prazo (parte 3).
- Lista de prospecção (frente separada).
- Webhook assinado da ElevenLabs no lugar da leitura periódica.
