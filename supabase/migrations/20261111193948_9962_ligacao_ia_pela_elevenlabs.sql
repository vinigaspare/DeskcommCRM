-- manifest: A ligação da IA pela ElevenLabs Agents: a chave da ElevenLabs da empresa, cifrada, e os ids do agente e do número dela ficam na linha do tronco SIP; a view segura mostra só os quatro últimos dígitos e os ids. Idempotente.
-- ---- ligação da IA pela ElevenLabs (migration 9962) ----
--
-- Decisão de 11/11/2026: a ligação feita pela IA sai pela ElevenLabs Agents,
-- discando direto pelo ramal que a empresa já guarda nesta linha (host, porta,
-- usuário e senha cifrada). A chave da ElevenLabs é segredo da empresa e mora
-- aqui, cifrada como a senha do ramal (AES-GCM do app, `lib/crypto/aes_gcm.ts`,
-- propósito `voip_trunk_settings.elevenlabs_key`). Os ids são o que o CRM
-- criou na conta da ElevenLabs da empresa ao ligar a integração.
alter table public.voip_trunk_settings
  add column if not exists elevenlabs_key_encrypted bytea,
  add column if not exists elevenlabs_key_iv bytea,
  add column if not exists elevenlabs_key_tag bytea,
  add column if not exists elevenlabs_key_last4 text,
  add column if not exists elevenlabs_agent_id text,
  add column if not exists elevenlabs_phone_number_id text,
  add column if not exists elevenlabs_synced_at timestamptz;

-- A view segura ganha o que pode ir para a tela: nunca a chave, só o fim dela.
create or replace view public.voip_trunk_settings_safe
  with (security_invoker = true) as
select
  organization_id, host, port, username, password_last4, from_domain,
  endpoint_name, is_active, updated_by, created_at, updated_at,
  elevenlabs_key_last4, elevenlabs_agent_id, elevenlabs_phone_number_id, elevenlabs_synced_at
from public.voip_trunk_settings;

-- A tabela dá leitura coluna por coluna (o cifrado nunca), e a view roda com
-- o privilégio de quem consulta: sem esta linha, a tela recebia 500 ao ler as
-- colunas novas. Medido pela prova da tela em 11/11/2026.
grant select (elevenlabs_key_last4, elevenlabs_agent_id, elevenlabs_phone_number_id, elevenlabs_synced_at)
  on public.voip_trunk_settings to authenticated;

revoke all on public.voip_trunk_settings_safe from anon;
grant select on public.voip_trunk_settings_safe to authenticated;

notify pgrst, 'reload schema';
