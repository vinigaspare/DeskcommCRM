-- manifest: Campanha de ligação da IA com repetição por resultado (minutos até tentar de novo, por resultado) e horário próprio, dentro do horário da empresa. Idempotente.
-- ---- campanha de ligação: repetição por resultado e horário (migration 9964) ----
--
-- Fase 1 do plano de paridade com a 3C. `repeticao` diz, para cada resultado
-- que merece outra tentativa, quantos minutos esperar (até `tentativas_max`);
-- resultado fora do mapa encerra o contato. `janela` é o horário da campanha,
-- no mesmo formato do horário da empresa; vazia, vale o da empresa. As linhas
-- que já existem ganham o comportamento de antes: não atendeu e falhou tentam
-- de novo depois de `intervalo_minutos`.
alter table public.voice_call_campaigns
  add column if not exists repeticao jsonb not null default '{}'::jsonb,
  add column if not exists janela jsonb;

update public.voice_call_campaigns
   set repeticao = jsonb_build_object('nao_atendeu', intervalo_minutos, 'falhou', intervalo_minutos)
 where repeticao = '{}'::jsonb;

notify pgrst, 'reload schema';
