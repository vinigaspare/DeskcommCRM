---
impacto: nada_mudou
secao: corrigido
titulo: Endereços escolhidos pelas empresas passam pela régua de destino
---
O endereço próprio que uma empresa informa para OpenRouter, DeepSeek ou Requesty no painel de provedores segue a mesma régua do provedor personalizado: não pode apontar para a rede interna do servidor, e a tela recusa na hora de salvar. A caixa de e-mail conectada só aceita servidores IMAP e SMTP públicos, nas portas usuais (IMAP 993 ou 143, SMTP 465, 587, 25 ou 2525). A leitura das caixas tem prazo por caixa e por rodada, e uma caixa lenta deixa de atrasar a leitura das outras empresas. Anexos de e-mail, mídias recebidas pelo canal intermediado e mídias enviadas por endereço externo (pela API, pelo MCP ou por automação) são baixados pelo servidor com limite de tamanho e de tempo; a mídia enviada por endereço fica guardada no Storage da empresa, segue a mesma retenção das outras mídias, e o WhatsApp recebe o link do Storage. Se o endereço não puder ser baixado, a mensagem fica como falha, com o motivo.
