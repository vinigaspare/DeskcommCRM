-- manifest: Campanha de ligação da IA com os motivos cobrança e pesquisa de satisfação (NPS) e o recado da equipe para a IA (as regras da cobrança, a oferta da reativação). Idempotente.
-- ---- campanha de ligação: cobrança, NPS e recado (migration 9965) ----
--
-- Fase 5 do plano de paridade com a 3C. O CHECK do motivo só alarga; nenhuma
-- linha existente o viola. `instrucoes` vai para a IA como o recado da equipe
-- em cada ligação da campanha: é onde a empresa diz o que pode oferecer na
-- cobrança (parcelas, desconto, datas) ou na reativação.
alter table public.voice_call_campaigns drop constraint if exists voice_call_campaigns_motivo_check;
alter table public.voice_call_campaigns add constraint voice_call_campaigns_motivo_check
  check (motivo in ('validar_numero', 'qualificar', 'retomar', 'cobrar', 'pesquisa_nps'));

alter table public.voice_call_campaigns
  add column if not exists instrucoes text check (instrucoes is null or char_length(instrucoes) <= 1000);

notify pgrst, 'reload schema';
